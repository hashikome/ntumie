import { Inject, Injectable } from "@nestjs/common";
import type { SignInAnswer, SignInStep } from "@ntumie/types";
import { AppException, appError } from "../common/errors/app-exception";
import type { SignInProblem } from "../common/observability/privacy";
import { emitEvent } from "../common/observability/telemetry";
import { PrismaService } from "../database/prisma.service";
import type { Prisma } from "../generated/prisma/client";
import { type SessionMethod, seal, startSession, unseal } from "../sessions/sessions";
import { lostRace, personFor } from "./accounts";
import {
  type Credential,
  type Names,
  SignInClient,
  SignInRefused,
  SignInUnavailable,
  type Step,
  type Visitor,
} from "./client";
import { Oidc } from "./oidc";

export const SIGN_IN_CLIENT = Symbol("SIGN_IN_CLIENT");
export const SIGN_IN_OIDC = Symbol("SIGN_IN_OIDC");

/**
 * A sign-in under way, sealed into the `signin` cookie: auth's flow, the PKCE verifier and state
 * this API made for it, the step it is at, and how the person proved themselves so far.
 */
export interface FlowState {
  flow: string;
  verifier: string;
  state: string;
  next: SignInStep;
  email: string | null;
  method: SessionMethod | null;
  /** The sign-in began with a password reset: finishing it ends the person's other sessions. */
  reset?: boolean;
  /** Names given before the code (an invitation's card), for the set-up step. */
  names?: Names;
  /** The name a new account's passkey was given, kept with it at `done`. */
  passkeyName?: string;
}
export const FLOW_SECONDS = 15 * 60;
const FLOW_PURPOSE = "sign-in-flow";

export function sealFlow(flow: FlowState): string {
  return seal(FLOW_PURPOSE, JSON.stringify(flow));
}
export function openFlow(raw: string | null): FlowState | null {
  if (!raw || raw.length > 4096) return null;
  const opened = unseal(FLOW_PURPOSE, raw);
  if (!opened) return null;
  try {
    const flow = JSON.parse(opened) as FlowState;
    return typeof flow.flow === "string" && typeof flow.verifier === "string" ? flow : null;
  } catch {
    return null;
  }
}

/** What a step leaves behind: the answer, the flow to keep (null to end it), a session started. */
export interface Outcome {
  answer: SignInAnswer;
  flow: FlowState | null;
  session: { token: string } | null;
}

const refusedProblem: Record<string, SignInProblem> = {
  used: "refused_used",
  "no-access": "refused_no_access",
  "not-allowed": "refused_not_allowed",
  "not-yours": "refused_not_yours",
};

/** Auth's refusals as Ntumie's error codes; anything the person can't act on is unavailable. */
export function refused(error: unknown): never {
  if (error instanceof SignInRefused) {
    switch (error.reason) {
      case "not-recognised":
        throw appError("sign_in_not_recognised");
      case "wrong-code":
        throw appError("sign_in_wrong_code");
      case "expired":
        throw appError("sign_in_expired");
      case "too-many":
        throw new AppException("sign_in_too_many", {}, error.retryAfter);
      case "weak-password":
        throw appError("sign_in_weak_password");
      case "name-required":
        throw appError("sign_in_name_required");
      case "flow-expired":
        throw appError("sign_in_flow_expired");
      case "too-many-passkeys":
        throw appError("sign_in_too_many_passkeys");
      case "needs-passkey":
        throw appError("sign_in_needs_passkey");
      case "invalid":
        throw appError("bad_request");
      default:
        // Nothing the person can do about it (a used flow, a product not set up at auth): told
        // as unavailable, reported by name so it is seen.
        problem(refusedProblem[error.reason] ?? "refused_other");
        throw appError("sign_in_unavailable");
    }
  }
  throw error;
}

const SHOWN: readonly string[] = ["choose", "totp", "confirm-email", "set-up"];

/** Reports a problem with the sign-in service by name only: no address, token or message. */
export function problem(name: SignInProblem, level: "warn" | "error" = "error") {
  emitEvent("auth.diagnostic", { "signin.problem": name }, level);
}

/**
 * Signing in, creating an account and resetting a password through auth's sign-in service (the
 * workspace's contract). Auth proves who the person is; at `done` this API exchanges the code
 * itself, links or makes the person (accounts.ts) and starts Ntumie's own session. The code never
 * passes through the browser.
 */
@Injectable()
export class SignInService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SIGN_IN_CLIENT) private readonly client: SignInClient | null,
    @Inject(SIGN_IN_OIDC) private readonly oidc: Oidc | null,
  ) {}

  private outside(): { client: SignInClient; oidc: Oidc } {
    if (!this.client || !this.oidc) throw appError("sign_in_unavailable");
    return { client: this.client, oidc: this.oidc };
  }

  /** Runs one call to auth, turning its refusals into Ntumie's codes. */
  private async call<T>(run: (client: SignInClient) => Promise<T>): Promise<T> {
    const { client } = this.outside();
    try {
      return await run(client);
    } catch (error) {
      if (error instanceof SignInUnavailable) {
        problem("unavailable");
        throw appError("sign_in_unavailable");
      }
      return refused(error);
    }
  }

  private started(): { verifier: string; authorize: ReturnType<Oidc["authorize"]>["authorize"] } {
    return this.outside().oidc.authorize();
  }

  /** The step auth answered, shown as Ntumie's: a code is sent when auth asks to confirm the address. */
  private async next(v: Visitor, flow: FlowState, step: Step): Promise<Outcome> {
    let shown = step;
    if (shown.next === "done") return this.finish(v, flow, shown);
    if (shown.next === "confirm-email" && !shown.sent)
      shown = await this.call((c) => c.sendCode(v, step.flow));
    if (!SHOWN.includes(shown.next)) {
      problem("unknown_step");
      throw appError("sign_in_unavailable");
    }
    const kept = { ...flow, flow: shown.flow, next: shown.next as SignInStep };
    if (shown.email) kept.email = shown.email;
    // Only once the code proved the address may the answer say an account waits there.
    const waiting =
      flow.next === "confirm-email" && kept.next === "set-up" && (await this.waitsFor(kept.email));
    return {
      answer: {
        step: kept.next,
        email: kept.email,
        passkey: shown.publicKey,
        sent:
          shown.sent && shown.expiresIn !== null && shown.resendAfter !== null
            ? { expiresIn: shown.expiresIn, resendAfter: shown.resendAfter }
            : null,
        waiting,
        done: null,
      },
      flow: kept,
      session: null,
    };
  }

  /** `done`: the code exchanged here, the person linked or made, and Ntumie's session started. */
  private async finish(v: Visitor, flow: FlowState, step: Step): Promise<Outcome> {
    const { oidc } = this.outside();
    const method = flow.method;
    if (!method || !step.callbackUrl || !step.session || !oidc.isOwnCallback(step.callbackUrl)) {
      problem("no_callback");
      throw appError("sign_in_unavailable");
    }
    const query = new URL(step.callbackUrl).searchParams;
    if (query.get("state") !== flow.state || !query.get("code")) {
      problem("state_mismatch");
      throw appError("sign_in_unavailable");
    }
    let signedIn: Awaited<ReturnType<Oidc["exchange"]>>;
    try {
      signedIn = await oidc.exchange(query.get("code") ?? "", flow.verifier);
    } catch (error) {
      if (error instanceof SignInUnavailable) problem("unavailable");
      throw appError("sign_in_unavailable");
    }
    const authSession = step.session;
    const run = () =>
      this.prisma.$transaction(async (tx) => {
        // An account deleted here whose account at auth is still being removed: no new person.
        if (await tx.pendingRemoval.findUnique({ where: { authSubject: signedIn.sub } }))
          return {
            person: { userId: null, created: false, accountState: "deleted" },
            session: null,
          };
        const person = await personFor(tx, signedIn);
        if (!["active", "leaving"].includes(person.accountState)) return { person, session: null };
        const now = new Date();
        if (step.credentialId) {
          if (step.id)
            await tx.signInPasskey.upsert({
              where: { userId_passkeyId: { userId: person.userId, passkeyId: step.id } },
              create: {
                userId: person.userId,
                passkeyId: step.id,
                credentialId: step.credentialId,
                name: flow.passkeyName ?? "Passkey",
                lastUsedAt: now,
              },
              update: { credentialId: step.credentialId, lastUsedAt: now },
            });
          else
            await tx.signInPasskey.updateMany({
              where: { userId: person.userId, credentialId: step.credentialId },
              data: { lastUsedAt: now },
            });
        }
        const session = await startSession(tx, {
          userId: person.userId,
          method,
          authSession,
          refreshToken: signedIn.refreshToken,
          flow: step.flow,
        });
        await tx.user.update({ where: { id: person.userId }, data: { lastLoginAt: now } });
        await tx.auditLog.create({
          data: {
            category: "authentication",
            actorKind: "user",
            actorUserId: person.userId,
            targetUserId: person.userId,
            action: person.created ? "security.sign_up" : signInAction[method],
            outcome: "success",
          },
        });
        return { person, session };
      });
    let result: Awaited<ReturnType<typeof run>>;
    try {
      result = await run();
    } catch (error) {
      // The same person finishing twice at once: the second finds the first's link.
      if (!lostRace(error)) throw error;
      result = await run();
    }
    if (!result.session) {
      // A suspended or deactivated person gets no session; auth's ends too.
      await this.endAuthSession(authSession, v);
      const { accountState } = result.person;
      throw appError(
        accountState === "suspended"
          ? "sign_in_suspended"
          : accountState === "deleted"
            ? "sign_in_deleted"
            : "sign_in_deactivated",
      );
    }
    // After a reset, again by the person's own ID: a session may have started while it waited for
    // its second step.
    if (flow.reset)
      await this.endSessionsOf({ userId: result.person.userId, id: { not: result.session.id } }, v);
    return {
      answer: {
        step: "done",
        email: signedIn.email,
        passkey: null,
        sent: null,
        waiting: false,
        done: {
          userId: result.person.userId,
          created: result.person.created,
          leaving: result.person.accountState === "leaving",
        },
      },
      flow: null,
      session: { token: result.session.token },
    };
  }

  /** Whether an account not linked to a sign-in yet, owning a hub, waits at this address. */
  private async waitsFor(email: string | null | undefined) {
    if (!email) return false;
    const hubs = await this.prisma.hub.count({
      where: { owner: { email: email.toLowerCase(), authSubject: null, accountState: "active" } },
    });
    return hubs > 0;
  }

  /** Ends the sessions that match, here and at auth. */
  async endSessionsOf(where: Prisma.UserSessionWhereInput, v: Visitor) {
    const ended = await this.prisma.$transaction(async (tx) => {
      const sessions = await tx.userSession.findMany({ where, select: { authSession: true } });
      await tx.userSession.deleteMany({ where });
      return sessions;
    });
    for (const { authSession } of ended) if (authSession) await this.endAuthSession(authSession, v);
  }

  async endAuthSession(authSession: string, v: Visitor) {
    if (!this.client) return;
    try {
      await this.client.signOut(v, authSession);
    } catch {
      problem("sign_out_failed", "warn");
    }
  }

  // --- sign in
  async signIn(v: Visitor, email: string): Promise<Outcome> {
    const { authorize, verifier } = this.started();
    const started = await this.call((c) => c.start(v, authorize));
    const step = await this.call((c) => c.identify(v, started.flow, email));
    const flow: FlowState = {
      flow: step.flow,
      verifier,
      state: authorize.state,
      next: "choose",
      email: step.email,
      method: null,
    };
    return this.next(v, flow, step);
  }

  async password(v: Visitor, flow: FlowState, password: string) {
    const step = await this.call((c) => c.password(v, flow.flow, password));
    return this.next(v, { ...flow, method: "password" }, step);
  }

  async totp(v: Visitor, flow: FlowState, code: string) {
    const step = await this.call((c) => c.totp(v, flow.flow, code));
    return this.next(v, { ...flow, method: "authenticator" }, step);
  }

  async passkeyOptions(v: Visitor, flow: FlowState) {
    const step = await this.call((c) => c.passkeyBegin(v, flow.flow));
    return this.next(v, flow, step);
  }

  async passkey(v: Visitor, flow: FlowState, credential: Credential) {
    const step = await this.call((c) => c.passkeyFinish(v, flow.flow, credential));
    return this.next(v, { ...flow, method: "passkey" }, step);
  }

  // --- create an account: every address gets a code first, so no step says whether one exists
  async signUp(v: Visitor, email: string, names: Names | null): Promise<Outcome> {
    const { authorize, verifier } = this.started();
    const step = await this.call((c) => c.signUpStart(v, authorize, email, names));
    const flow: FlowState = {
      flow: step.flow,
      verifier,
      state: authorize.state,
      next: "confirm-email",
      email: step.email,
      method: null,
      ...(names ? { names } : {}),
    };
    return this.next(v, flow, step);
  }

  async resendCode(v: Visitor, flow: FlowState) {
    const step = await this.call((c) => c.sendCode(v, flow.flow));
    return this.next(v, flow, step);
  }

  async code(v: Visitor, flow: FlowState, code: string) {
    const step = await this.call((c) => c.confirmEmail(v, flow.flow, code));
    return this.next(v, flow, step);
  }

  async setupPassword(v: Visitor, flow: FlowState, names: Names, password: string) {
    const step = await this.call((c) => c.setupPassword(v, flow.flow, password, names));
    if (!step) throw appError("sign_in_unavailable");
    return this.next(v, { ...flow, method: "new-account" }, step);
  }

  async setupPasskeyOptions(v: Visitor, flow: FlowState, names: Names) {
    const step = await this.call((c) => c.setupPasskeyBegin(v, flow.flow, names));
    return this.next(v, flow, step);
  }

  async setupPasskey(v: Visitor, flow: FlowState, credential: Credential, name = "Passkey") {
    const answer = await this.call((c) => c.setupPasskeyFinish(v, flow.flow, credential, name));
    if (!("next" in answer)) throw appError("sign_in_unavailable");
    return this.next(v, { ...flow, method: "new-account", passkeyName: name }, answer);
  }

  // --- reset a password: auth emails the link to the product's own people only
  async resetRequest(v: Visitor, email: string) {
    return this.call((c) => c.resetRequest(v, email));
  }

  async resetCheck(v: Visitor, token: string) {
    return this.call((c) => c.resetCheck(v, token));
  }

  async resetComplete(v: Visitor, token: string, password: string): Promise<Outcome> {
    const { authorize, verifier } = this.started();
    const step = await this.call((c) => c.resetComplete(v, authorize, token, password));
    // The password has changed at auth: end the person's sessions now, here and at auth, before any
    // further step they may never finish. A reset is often made because the old password was taken.
    await this.endSessionsOf(
      {
        user: {
          OR: [
            { authSubject: step.sub },
            // A person not linked yet is found by the address they'll be linked by.
            ...(step.email ? [{ authSubject: null, email: step.email.toLowerCase() }] : []),
          ],
        },
      },
      v,
    );
    const flow: FlowState = {
      flow: step.flow,
      verifier,
      state: authorize.state,
      next: "choose",
      email: step.email,
      method: "password",
      reset: true,
    };
    return this.next(v, flow, step);
  }
}

const signInAction: Record<SessionMethod, string> = {
  passkey: "security.sign_in.passkey",
  password: "security.sign_in.password",
  authenticator: "security.sign_in.totp",
  "new-account": "security.sign_up",
};
