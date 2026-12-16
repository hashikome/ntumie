import { z } from "zod";
import type { SignInConfig } from "./config";

/**
 * Auth's sign-in service, as the API calls it: `POST /v1/<endpoint>` on the product's private
 * network to it, with the product's key and the visitor the edge saw. Every answer is a step or one
 * of a closed set of refusals; this is the one place that reads them, so the rest of the API sees
 * typed answers only. The service's code (auth `deploy/signin/`) is the contract; the workspace's
 * `plans/shared-identity/tasks/sign-in-service.md` explains it.
 */

/** The steps a sign-in, a sign-up, a set-up or a Confirm it's you goes through. */
const SIGN_IN_STEPS = [
  "email",
  "choose",
  "totp",
  "email-code",
  "confirm-email",
  "change-password",
  "set-up",
  "done",
  "confirmed",
] as const;

/** The service's refusals, each the person's to read (worded on the product's screens). */
const SIGN_IN_REFUSALS = [
  "not-recognised",
  "wrong-code",
  "expired",
  "too-many",
  "no-access",
  "weak-password",
  "too-many-passkeys",
  "needs-passkey",
  "not-allowed",
  "not-yours",
  "flow-expired",
  "invalid",
  "used",
  "name-required",
] as const;
export type SignInRefusal = (typeof SIGN_IN_REFUSALS)[number];

/** Who is signing in, as the product's edge saw them. */
export interface Visitor {
  ip: string;
  agent: string;
}

/** The service refused the step, with one of its closed reasons. */
export class SignInRefused extends Error {
  constructor(
    readonly reason: SignInRefusal,
    readonly retryAfter: number | null,
  ) {
    super(`The sign-in service refused: ${reason}`);
  }
}

/** The service, or Zitadel or the mailer behind it, couldn't be reached, failed, or isn't set up. */
export class SignInUnavailable extends Error {}

const step = z.object({
  flow: z.string().min(1),
  next: z.enum(SIGN_IN_STEPS),
  email: z.string().nullable().default(null),
  app: z.string().nullable().default(null),
  publicKey: z.record(z.string(), z.unknown()).nullable().default(null),
  sent: z.boolean().nullable().default(null),
  expiresIn: z.number().nullable().default(null),
  resendAfter: z.number().nullable().default(null),
  callbackUrl: z.string().nullable().default(null),
  session: z.string().nullable().default(null),
  credentialId: z.string().nullable().default(null),
  id: z.string().nullable().default(null),
  ways: z
    .array(z.enum(["passkey", "totp", "password"]))
    .nullable()
    .default(null),
});

export type Step = z.infer<typeof step>;
/** A reset's step names the account at auth whose password changed. */
const resetStep = step.extend({ sub: z.string().regex(/^\d{1,32}$/) });

const empty = z.object({});
/** Exactly `{}`, read as null: told apart from a step in the answers that may be either. */
const nothing = z.strictObject({}).transform(() => null);
const sentEmail = z.object({
  sent: z.literal(true),
  expiresIn: z.number(),
  resendAfter: z.number(),
});
const resetAsked = z.object({ expiresIn: z.number() });
const resetChecked = z.object({ email: z.string().min(1) });
const authenticatorSetup = z.object({ uri: z.string().min(1), secret: z.string().min(1) });
const passkeyAdded = z.object({ id: z.string().min(1), credentialId: z.string() });
const methods = z.object({
  passkeys: z.array(z.object({ id: z.string(), name: z.string() })),
  password: z.object({ set: z.boolean(), changedAt: z.string() }),
  totp: z.object({ set: z.boolean() }),
  person: z.object({ givenName: z.string(), familyName: z.string(), email: z.string() }),
});
const person = z.object({
  givenName: z.string(),
  familyName: z.string(),
  // Every account has one; an answer without it is refused, never stored or worked around.
  email: z.string().min(1),
  passkeys: z.number().int(),
  password: z.boolean(),
  totp: z.boolean(),
});
const emailChanged = z.object({ email: z.string().min(1) });

/** The product's OIDC authorize request, which the service sends to Zitadel as the login client. */
export interface Authorize {
  client_id: string;
  redirect_uri: string;
  scope: string;
  code_challenge: string;
  state: string;
}

/** The person's own first and last name, which every new account is made with. */
export interface Names {
  givenName: string;
  familyName: string;
}

/** A passkey ceremony's answer from the browser, passed through as it came. */
export type Credential = Record<string, unknown>;

const refusal = z.object({
  error: z.enum(SIGN_IN_REFUSALS),
  retryAfter: z.number().int().positive().nullable().default(null),
});

/** The service over HTTP: one method per endpoint the product uses. */
export class SignInClient {
  constructor(
    private readonly config: Pick<SignInConfig, "serviceUrl" | "key">,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async call<T extends z.ZodType>(
    endpoint: string,
    v: Visitor,
    body: Record<string, unknown>,
    answer: T,
  ): Promise<z.infer<T>> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.config.serviceUrl}/v1/${endpoint}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.key}`,
          "Content-Type": "application/json",
          "X-Visitor-IP": v.ip,
          "X-Visitor-Agent": v.agent.slice(0, 512),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new SignInUnavailable(`The sign-in service can't be reached: ${String(error)}`);
    }
    const json: unknown = await response.json().catch(() => null);
    if (response.status >= 400 && response.status < 500) {
      const refused = refusal.safeParse(json);
      // A refusal outside the closed set, or the product's own key refused (401 `not-allowed`), is
      // the product's fault, never the person's: it is reported, not worded.
      if (!refused.success || (response.status === 401 && refused.data.error === "not-allowed"))
        throw new SignInUnavailable(
          `The sign-in service answered ${response.status} to ${endpoint}`,
        );
      throw new SignInRefused(refused.data.error, refused.data.retryAfter);
    }
    if (!response.ok)
      throw new SignInUnavailable(`The sign-in service answered ${response.status} to ${endpoint}`);
    const parsed = answer.safeParse(json);
    if (!parsed.success)
      throw new SignInUnavailable(`The sign-in service's answer to ${endpoint} wasn't understood`);
    return parsed.data;
  }

  // Sign in
  start(v: Visitor, authorize: Authorize) {
    return this.call("start", v, { authorize }, step);
  }
  identify(v: Visitor, flow: string, email: string) {
    return this.call("identify", v, { flow, email }, step);
  }
  passkeyBegin(v: Visitor, flow: string) {
    return this.call("passkey/begin", v, { flow }, step);
  }
  passkeyFinish(v: Visitor, flow: string, credential: Credential) {
    return this.call("passkey/finish", v, { flow, credential }, step);
  }
  password(v: Visitor, flow: string, password: string) {
    return this.call("password", v, { flow, password }, step);
  }
  totp(v: Visitor, flow: string, code: string) {
    return this.call("totp", v, { flow, code }, step);
  }
  sendCode(v: Visitor, flow: string) {
    return this.call("email/send-code", v, { flow }, step);
  }
  confirmEmail(v: Visitor, flow: string, code: string) {
    return this.call("email/confirm", v, { flow, code }, step);
  }
  changePassword(v: Visitor, flow: string, password: string) {
    return this.call("password/change", v, { flow, password }, step);
  }
  async signOut(v: Visitor, session: string) {
    await this.call("sign-out", v, { session }, empty);
  }

  // Create an account: the code first, for every address, so the step never says whether one exists.
  signUpStart(v: Visitor, authorize: Authorize, email: string, names: Names | null) {
    return this.call("sign-up/start", v, { authorize, email, ...names }, step);
  }

  // Reset a password
  resetRequest(v: Visitor, email: string) {
    return this.call("reset/request", v, { email }, resetAsked);
  }
  /** The address a reset link is for, without using the link up; a wrong one counts as a wrong code. */
  resetCheck(v: Visitor, token: string) {
    return this.call("reset/check", v, { token }, resetChecked);
  }
  resetComplete(v: Visitor, authorize: Authorize, token: string, password: string) {
    return this.call("reset/complete", v, { authorize, token, password }, resetStep);
  }

  // Settings
  confirmStart(v: Visitor, idToken: string) {
    return this.call("confirm/start", v, { idToken }, step);
  }
  methods(v: Visitor, flow: string) {
    return this.call("methods", v, { flow }, methods);
  }
  person(v: Visitor, sub: string) {
    return this.call("person", v, { sub }, person);
  }
  async setName(v: Visitor, flow: string, names: Names) {
    await this.call("name", v, { flow, ...names }, empty);
  }
  emailChange(v: Visitor, flow: string, newEmail: string) {
    return this.call("email/change", v, { flow, newEmail }, sentEmail);
  }
  emailChangeConfirm(v: Visitor, flow: string, code: string) {
    return this.call("email/change/confirm", v, { flow, code }, emailChanged);
  }
  /**
   * A new account's first way in answers the next step, and makes the account with `names` (none
   * when `sign-up/start` had them); a Settings flow's answers nothing.
   */
  setupPassword(v: Visitor, flow: string, password: string, names: Names | null) {
    return this.call("setup/password", v, { flow, password, ...names }, step.or(nothing));
  }
  setupPasskeyBegin(v: Visitor, flow: string, names: Names | null) {
    return this.call("setup/passkey/begin", v, { flow, ...names }, step);
  }
  setupPasskeyFinish(v: Visitor, flow: string, credential: Credential, name: string) {
    return this.call("setup/passkey/finish", v, { flow, credential, name }, step.or(passkeyAdded));
  }
  setupTotpBegin(v: Visitor, flow: string, currentCode: string | null) {
    return this.call(
      "setup/totp/begin",
      v,
      { flow, ...(currentCode ? { currentCode } : {}) },
      authenticatorSetup,
    );
  }
  async setupTotpFinish(v: Visitor, flow: string, code: string) {
    await this.call("setup/totp/finish", v, { flow, code }, empty);
  }
  async remove(v: Visitor, flow: string, method: "passkey" | "totp", id: string | null) {
    await this.call("remove", v, { flow, method, ...(id ? { id } : {}) }, empty);
  }
  /** Deletes the account, after the product ran its own checks and deleted its own data. */
  async leave(v: Visitor, flow: string) {
    await this.call("account/leave", v, { flow }, empty);
  }
  /** An operator deleting one of the product's people, after the product deleted its own data. */
  async removePerson(v: Visitor, sub: string) {
    await this.call("people/remove", v, { sub }, empty);
  }
}
