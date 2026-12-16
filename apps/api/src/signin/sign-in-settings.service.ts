import { Inject, Injectable } from "@nestjs/common";
import type {
  AuthenticatorSetup,
  ConfirmAnswer,
  ConfirmStep,
  ConfirmWay,
  LeaveBlockers,
  SignInSettings,
} from "@ntumie/types";
import { appError } from "../common/errors/app-exception";
import type { AuthUser } from "../common/interfaces/auth-user.interface";
import { PrismaService } from "../database/prisma.service";
import type { Prisma } from "../generated/prisma/client";
import { hubsToHandOver } from "../modules/hubs/hubs.service";
import { deleteAccountData } from "../operations/account-deletion";
import { CHANGE_FLOW, CHANGES_MS, seal, unseal } from "../sessions/sessions";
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
import { problem, refused, SIGN_IN_CLIENT, SIGN_IN_OIDC, SignInService } from "./sign-in.service";

const CONFIRM_STEPS: readonly string[] = ["choose", "totp", "email-code", "confirmed"];
const confirmFirst = () => appError("confirm_required");

/** A step of Confirm it's you, as the web shows it. */
function confirmAnswer(step: Step): ConfirmAnswer {
  if (!CONFIRM_STEPS.includes(step.next)) {
    problem("unknown_step");
    throw appError("sign_in_unavailable");
  }
  return {
    step: step.next as ConfirmStep,
    ways: (step.ways as ConfirmWay[] | null) ?? null,
    passkey: step.publicKey,
    sent:
      step.sent && step.expiresIn !== null && step.resendAfter !== null
        ? { expiresIn: step.expiresIn, resendAfter: step.resendAfter }
        : null,
  };
}

/**
 * Settings › Sign-in and security, and leaving: the person's account at auth, changed through its
 * sign-in service from Ntumie's own Settings (the workspace's contract, "Settings"). Each change
 * takes the session's change flow while it is fresh: the sign-in's own for 10 minutes after a
 * passkey, the authenticator or a new account's set-up, else a Confirm it's you, started from an ID
 * token refreshed just now. Ntumie keeps the names, the address, each passkey's name and dates and
 * when the password changed, so the page shows them without a fresh flow.
 */
@Injectable()
export class SignInSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signIn: SignInService,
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

  /** The request's session, still valid, with what Settings reads of its person. */
  private async session(actor: AuthUser) {
    // Settings belong to a signed-in session; without its ID nothing here may run.
    if (!actor.sessionId) throw appError("unauthorized");
    const session = await this.prisma.userSession.findFirst({
      where: {
        id: actor.sessionId,
        userId: actor.userId,
        expiresAt: { gt: new Date() },
        user: { accountState: "active" },
      },
      include: {
        user: {
          select: {
            authSubject: true,
            email: true,
            givenName: true,
            familyName: true,
            passwordChangedAt: true,
          },
        },
      },
    });
    if (!session?.user.authSubject) throw appError("unauthorized");
    return { ...session, subject: session.user.authSubject };
  }

  private static fresh(session: { changeFlow: string | null; changesUntil: Date | null }) {
    return (
      session.changeFlow !== null &&
      session.changesUntil !== null &&
      session.changesUntil.getTime() > Date.now()
    );
  }

  /** Writes under the authority lock, with the session rechecked inside it. */
  private locked<T>(actor: AuthUser, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.withAuthority(() =>
      this.prisma.$transaction(async (tx) => {
        const live = await tx.userSession.count({
          where: { id: actor.sessionId, userId: actor.userId, expiresAt: { gt: new Date() } },
        });
        if (!live) throw appError("unauthorized");
        return work(tx);
      }),
    );
  }

  private audit(tx: Prisma.TransactionClient, actor: AuthUser, action: string) {
    return tx.auditLog.create({
      data: {
        category: "authentication",
        actorKind: "user",
        actorUserId: actor.userId,
        targetUserId: actor.userId,
        action,
        outcome: "success",
      },
    });
  }

  /** A change on the session's fresh flow; a flow auth has let go asks to confirm again. */
  private async change<T>(
    actor: AuthUser,
    run: (client: SignInClient, flow: string) => Promise<T>,
    refusal?: (error: SignInRefused) => void,
  ): Promise<T> {
    const session = await this.session(actor);
    const sealed = SignInSettingsService.fresh(session) ? session.changeFlow : null;
    const flow = sealed ? unseal(CHANGE_FLOW, sealed) : null;
    if (!flow) throw confirmFirst();
    try {
      return await run(this.outside().client, flow);
    } catch (error) {
      if (error instanceof SignInRefused && error.reason === "flow-expired") {
        await this.prisma.userSession.updateMany({
          where: { id: session.id },
          data: { changeFlow: null, changesUntil: null },
        });
        throw confirmFirst();
      }
      if (error instanceof SignInRefused) refusal?.(error);
      if (error instanceof SignInUnavailable) {
        problem("unavailable");
        throw appError("sign_in_unavailable");
      }
      return refused(error);
    }
  }

  /** After a change that takes a way in away or replaces one, the person's other sessions end. */
  private endOtherSessions(actor: AuthUser, v: Visitor) {
    return this.signIn.endSessionsOf({ userId: actor.userId, id: { not: actor.sessionId } }, v);
  }

  // --- the page

  async view(actor: AuthUser, v: Visitor): Promise<SignInSettings> {
    const session = await this.session(actor);
    const person = await this.call((c) => c.person(v, session.subject));
    const flow =
      SignInSettingsService.fresh(session) && session.changeFlow
        ? unseal(CHANGE_FLOW, session.changeFlow)
        : null;
    // A fresh flow may read the ways in: the passkeys' names and the password's date follow auth.
    // A flow auth has let go is expected here; the service failing is reported.
    const methods = flow
      ? await this.outside()
          .client.methods(v, flow)
          .catch((error) => {
            if (!(error instanceof SignInRefused)) problem("unavailable");
            return null;
          })
      : null;
    const email = person.email.toLowerCase();
    const changedAt = methods?.password.changedAt ? new Date(methods.password.changedAt) : null;
    // Under the authority lock, as every write is: the address check and its write are one step.
    await this.locked(actor, async (tx) => {
      const taken =
        email !== session.user.email &&
        (await tx.user.count({ where: { email, id: { not: actor.userId } } })) > 0;
      await tx.user.update({
        where: { id: actor.userId },
        data: {
          givenName: person.givenName || null,
          familyName: person.familyName || null,
          ...(taken ? {} : { email }),
          ...(changedAt && !Number.isNaN(changedAt.getTime())
            ? { passwordChangedAt: changedAt }
            : {}),
        },
      });
      if (methods) await this.reconcile(tx, actor.userId, methods.passkeys);
    });
    const [passkeys, user] = await Promise.all([
      this.prisma.signInPasskey.findMany({
        where: { userId: actor.userId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      this.prisma.user.findUniqueOrThrow({
        where: { id: actor.userId },
        select: { passwordChangedAt: true },
      }),
    ]);
    return {
      givenName: person.givenName,
      familyName: person.familyName,
      email: person.email,
      passkeys: passkeys.map((p) => ({
        id: p.passkeyId,
        name: p.name,
        addedAt: p.createdAt.toISOString(),
        lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
      })),
      password: {
        set: person.password,
        changedAt: person.password ? (user.passwordChangedAt?.toISOString() ?? null) : null,
      },
      authenticator: person.totp,
      changesUntil:
        SignInSettingsService.fresh(session) && session.changesUntil
          ? session.changesUntil.toISOString()
          : null,
    };
  }

  /** Ntumie's record of passkeys follows auth's: new ones named, gone ones dropped. */
  private async reconcile(
    tx: Prisma.TransactionClient,
    userId: string,
    held: { id: string; name: string }[],
  ) {
    await tx.signInPasskey.deleteMany({
      where: { userId, passkeyId: { notIn: held.map((p) => p.id) } },
    });
    for (const p of held)
      await tx.signInPasskey.upsert({
        where: { userId_passkeyId: { userId, passkeyId: p.id } },
        // One auth holds but Ntumie never saw made: its browser ID is learnt at its next sign-in.
        create: { userId, passkeyId: p.id, credentialId: `unknown:${p.id}`, name: p.name },
        update: { name: p.name },
      });
  }

  // --- Confirm it's you

  /** Starts Confirm it's you with an ID token refreshed now; a refused refresh signs them out. */
  async confirmStart(actor: AuthUser, v: Visitor): Promise<ConfirmAnswer> {
    const { oidc } = this.outside();
    const session = await this.session(actor);
    const token = unseal("session-refresh", session.refreshToken);
    const refreshed = token ? await oidc.refresh(token).catch(() => null) : null;
    if (!refreshed) {
      await this.signIn.endSessionsOf({ id: session.id }, v);
      throw appError("unauthorized");
    }
    // The old refresh token is used up now: the new one is kept before anything else can fail.
    await this.prisma.userSession.updateMany({
      where: { id: session.id },
      data: { refreshToken: seal("session-refresh", refreshed.refreshToken) },
    });
    let started: Step;
    try {
      started = await this.outside().client.confirmStart(v, refreshed.idToken);
    } catch (error) {
      // A token auth won't take (stale, or the person lost access there): sign in again.
      if (error instanceof SignInRefused && error.reason === "not-allowed") {
        await this.signIn.endSessionsOf({ id: session.id }, v);
        throw appError("unauthorized");
      }
      if (error instanceof SignInUnavailable) {
        problem("unavailable");
        throw appError("sign_in_unavailable");
      }
      return refused(error);
    }
    await this.prisma.userSession.updateMany({
      where: { id: session.id },
      data: { changeFlow: seal(CHANGE_FLOW, started.flow), changesUntil: null },
    });
    return confirmAnswer(started);
  }

  /** One step of Confirm it's you; at `confirmed` the session may change the sign-in for 10 minutes. */
  async confirmStep(
    actor: AuthUser,
    run: (client: SignInClient, flow: string) => Promise<Step>,
  ): Promise<ConfirmAnswer> {
    const session = await this.session(actor);
    const flow = session.changeFlow ? unseal(CHANGE_FLOW, session.changeFlow) : null;
    if (!flow) throw confirmFirst();
    let answered: Step;
    try {
      answered = await run(this.outside().client, flow);
    } catch (error) {
      if (error instanceof SignInRefused && error.reason === "flow-expired") throw confirmFirst();
      if (error instanceof SignInUnavailable) {
        problem("unavailable");
        throw appError("sign_in_unavailable");
      }
      return refused(error);
    }
    const now = new Date();
    const confirmed = answered.next === "confirmed";
    await this.locked(actor, async (tx) => {
      await tx.userSession.update({
        where: { id: session.id },
        data: {
          changeFlow: seal(CHANGE_FLOW, answered.flow),
          ...(confirmed
            ? { changesUntil: new Date(now.getTime() + CHANGES_MS), verifiedAt: now }
            : {}),
        },
      });
      if (confirmed && answered.credentialId)
        await tx.signInPasskey.updateMany({
          where: { userId: actor.userId, credentialId: answered.credentialId },
          data: { lastUsedAt: now },
        });
      if (confirmed) await this.audit(tx, actor, "security.confirmed");
    });
    return confirmAnswer(answered);
  }

  confirmPasskeyOptions(actor: AuthUser, v: Visitor) {
    return this.confirmStep(actor, (c, flow) => c.passkeyBegin(v, flow));
  }
  confirmPasskey(actor: AuthUser, v: Visitor, credential: Credential) {
    return this.confirmStep(actor, (c, flow) => c.passkeyFinish(v, flow, credential));
  }
  confirmTotp(actor: AuthUser, v: Visitor, code: string) {
    return this.confirmStep(actor, (c, flow) => c.totp(v, flow, code));
  }
  confirmPassword(actor: AuthUser, v: Visitor, password: string) {
    return this.confirmStep(actor, (c, flow) => c.password(v, flow, password));
  }
  confirmResend(actor: AuthUser, v: Visitor) {
    return this.confirmStep(actor, (c, flow) => c.sendCode(v, flow));
  }
  confirmCode(actor: AuthUser, v: Visitor, code: string) {
    return this.confirmStep(actor, (c, flow) => c.confirmEmail(v, flow, code));
  }

  // --- changes

  async setName(actor: AuthUser, v: Visitor, names: Names) {
    await this.change(actor, (c, flow) => c.setName(v, flow, names));
    await this.locked(actor, async (tx) => {
      await tx.user.update({
        where: { id: actor.userId },
        data: { givenName: names.givenName, familyName: names.familyName },
      });
      await this.audit(tx, actor, "security.name_changed");
    });
  }

  /** A code to the new address, sent by auth as for any address, so the step never says who holds it. */
  async emailChange(actor: AuthUser, v: Visitor, address: string) {
    const email = address.trim().toLowerCase();
    const session = await this.session(actor);
    if (email === session.user.email) throw appError("sign_in_same_email");
    const sent = await this.change(actor, (c, flow) => c.emailChange(v, flow, email));
    return { expiresIn: sent.expiresIn, resendAfter: sent.resendAfter };
  }

  /**
   * The new address, confirmed by its code. One another Ntumie person holds (whose account auth may
   * not know) is never taken: its code is never right, as auth answers an address it holds itself.
   */
  async emailConfirm(actor: AuthUser, v: Visitor, address: string, code: string) {
    const held = await this.prisma.user.count({
      where: { email: address.trim().toLowerCase(), id: { not: actor.userId } },
    });
    if (held) throw appError("sign_in_wrong_code");
    const changed = await this.change(actor, (c, flow) => c.emailChangeConfirm(v, flow, code));
    const email = changed.email.toLowerCase();
    await this.locked(actor, async (tx) => {
      const taken = await tx.user.count({ where: { email, id: { not: actor.userId } } });
      if (!taken) await tx.user.update({ where: { id: actor.userId }, data: { email } });
      await this.audit(tx, actor, "security.email_changed");
    });
    await this.endOtherSessions(actor, v);
    return { email };
  }

  async passkeyOptions(actor: AuthUser, v: Visitor) {
    const begun = await this.change(actor, (c, flow) => c.setupPasskeyBegin(v, flow, null));
    return { passkey: begun.publicKey };
  }

  async passkeyAdd(actor: AuthUser, v: Visitor, credential: Credential, name: string) {
    const added = await this.change(actor, (c, flow) =>
      c.setupPasskeyFinish(v, flow, credential, name),
    );
    if ("next" in added || !added.id) throw appError("sign_in_unavailable");
    const { id, credentialId } = added;
    await this.locked(actor, async (tx) => {
      await tx.signInPasskey.upsert({
        where: { userId_passkeyId: { userId: actor.userId, passkeyId: id } },
        create: { userId: actor.userId, passkeyId: id, credentialId: credentialId ?? "", name },
        update: { name, ...(credentialId ? { credentialId } : {}) },
      });
      await this.audit(tx, actor, "security.passkey_added");
    });
    await this.endOtherSessions(actor, v);
  }

  async passkeyRemove(actor: AuthUser, v: Visitor, passkeyId: string) {
    await this.change(
      actor,
      (c, flow) => c.remove(v, flow, "passkey", passkeyId),
      (error) => {
        if (error.reason === "not-allowed") throw appError("sign_in_last_way_in");
      },
    );
    await this.locked(actor, async (tx) => {
      await tx.signInPasskey.deleteMany({ where: { userId: actor.userId, passkeyId } });
      await this.audit(tx, actor, "security.passkey_removed");
    });
    await this.endOtherSessions(actor, v);
  }

  async setPassword(actor: AuthUser, v: Visitor, password: string) {
    const session = await this.session(actor);
    const had = (await this.call((c) => c.person(v, session.subject))).password;
    await this.change(actor, (c, flow) => c.setupPassword(v, flow, password, null));
    await this.locked(actor, async (tx) => {
      await tx.user.update({
        where: { id: actor.userId },
        data: { passwordChangedAt: new Date() },
      });
      await this.audit(tx, actor, had ? "security.password_changed" : "security.password_set");
    });
    await this.endOtherSessions(actor, v);
  }

  authenticatorOptions(
    actor: AuthUser,
    v: Visitor,
    currentCode: string | null,
  ): Promise<AuthenticatorSetup> {
    return this.change(actor, (c, flow) => c.setupTotpBegin(v, flow, currentCode));
  }

  async authenticatorAdd(actor: AuthUser, v: Visitor, code: string) {
    const session = await this.session(actor);
    const replacing = (await this.call((c) => c.person(v, session.subject))).totp;
    await this.change(actor, (c, flow) => c.setupTotpFinish(v, flow, code));
    await this.locked(actor, (tx) =>
      this.audit(
        tx,
        actor,
        replacing ? "security.authenticator_replaced" : "security.authenticator_on",
      ),
    );
    await this.endOtherSessions(actor, v);
  }

  async authenticatorRemove(actor: AuthUser, v: Visitor) {
    await this.change(
      actor,
      (c, flow) => c.remove(v, flow, "totp", null),
      (error) => {
        if (error.reason === "not-allowed") throw appError("sign_in_last_way_in");
      },
    );
    await this.locked(actor, (tx) => this.audit(tx, actor, "security.authenticator_off"));
    await this.endOtherSessions(actor, v);
  }

  // --- leaving

  /** What stops the person leaving: the hubs they own that have managers or editors. */
  async leaveBlockers(actor: AuthUser): Promise<LeaveBlockers> {
    return { hubs: await hubsToHandOver(this.prisma, actor.userId) };
  }

  /**
   * Leaves Ntumie: after Ntumie's checks (no hub to hand over, not the service's admin), Ntumie's
   * data is deleted, then the account at auth (`account/leave` on the fresh flow; if that fails,
   * `people/remove`, so no account stays at auth with nothing behind it here).
   */
  async leave(actor: AuthUser, v: Visitor) {
    const session = await this.session(actor);
    const flow =
      SignInSettingsService.fresh(session) && session.changeFlow
        ? unseal(CHANGE_FLOW, session.changeFlow)
        : null;
    if (!flow) throw confirmFirst();
    const subject = session.subject;
    await this.locked(actor, async (tx) => {
      if ((await hubsToHandOver(tx, actor.userId)).length) throw appError("hand_over_required");
      if (await tx.adminGrant.count({ where: { userId: actor.userId } }))
        throw appError("forbidden");
      const gone = await deleteAccountData(tx, actor.userId);
      await tx.auditLog.create({
        data: {
          category: "authentication",
          actorKind: "user",
          actorUserId: actor.userId,
          targetUserId: actor.userId,
          action: "account.left",
          outcome: "success",
          beforeState: gone.accountState,
          afterState: "deleted",
        },
      });
    });
    const { client } = this.outside();
    try {
      await client.leave(v, flow);
    } catch {
      try {
        await client.removePerson(v, subject);
      } catch {
        problem("leave_failed");
      }
    }
    // The sessions went with the person; auth's own session ends with the account.
  }
}
