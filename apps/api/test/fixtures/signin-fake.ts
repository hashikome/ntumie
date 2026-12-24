import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { exportJWK, generateKeyPair, importJWK, type JWK, jwtVerify, SignJWT } from "jose";

/**
 * A stand-in for auth over HTTP, for tests: the sign-in service's `/v1/*` (auth
 * `signin/service.go` and `signin/settings.go` are the contract) and the OIDC issuer's discovery,
 * keys, token and userinfo, on one local address. The product's own client and token checks run
 * against it unchanged. It follows the service's steps, refusals and freshness rule closely enough
 * for the product's routes, but checks no passkey's signature and keeps no limits: it is never a
 * sign-in for real, and nothing in `src/` reaches it.
 *
 * What auth would email is kept in `mail` (and served at `GET /_fake/mail?to=`) for tests to read.
 */

export interface SignInFakeOptions {
  key: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** 0 picks a free port. */
  port?: number;
  passkeyDomain?: string;
}

interface Account {
  sub: string;
  email: string;
  givenName: string;
  familyName: string;
  password: string | null;
  passwordChangedAt: string;
  totpSecret: string | null;
  passkeys: { id: string; credentialId: string; name: string }[];
}

interface Flow {
  purpose: "sign-in" | "sign-up" | "set-up" | "confirm";
  next: string;
  email: string;
  sub: string | null;
  factors: Set<string>;
  authorize: Record<string, string> | null;
  started: number;
  finished: number | null;
  code: string | null;
  codeMade: number;
  names: [string, string] | null;
  pendingPasskey: string | null;
  pendingTotp: string | null;
  credentialId: string | null;
  newEmail: string | null;
  newEmailCode: string | null;
}

/** An email auth would have sent: the code, or the link's token, as `value`. */
export interface FakeEmail {
  to: string;
  kind: "code" | "reset" | "changed" | "email-taken";
  value: string;
}

const ERRORS: Record<string, number> = {
  "not-recognised": 401,
  "wrong-code": 401,
  expired: 410,
  "too-many": 429,
  "no-access": 403,
  "weak-password": 400,
  "too-many-passkeys": 409,
  "needs-passkey": 403,
  "not-allowed": 403,
  "not-yours": 403,
  "flow-expired": 410,
  invalid: 400,
  used: 409,
  "name-required": 400,
};

const FLOW_MS = 15 * 60_000;
const FRESH_MS = 10 * 60_000;
const CODE_SECONDS = 600;
const RESET_SECONDS = 3600;
const AUTHORIZE = ["client_id", "redirect_uri", "scope", "code_challenge", "state"];

class Refusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** The authenticator's code for a secret now (RFC 6238: SHA-1, 30 seconds, 6 digits). */
export function totpCode(secret: string, at = Date.now()): string {
  const key = base32Decode(secret);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1] & 0xf;
  const value = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return value.toString().padStart(6, "0");
}

/** A code from this 30-second window or the one before, as a real check allows for drift. */
function totpMatches(secret: string, code: unknown): boolean {
  return code === totpCode(secret) || code === totpCode(secret, Date.now() - 30_000);
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(text: string): Buffer {
  let bits = "";
  for (const c of text.replace(/=+$/, "").toUpperCase()) {
    const index = BASE32.indexOf(c);
    if (index < 0) throw new Error("Not base32");
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function base32Secret(): string {
  return Array.from(randomBytes(20), (b) => BASE32[b % 32]).join("");
}

const digits = () => `3${randomInt(10 ** 9, 10 ** 10 - 1)}${randomInt(10 ** 7, 10 ** 8 - 1)}`;
const sixDigits = () => randomInt(0, 1_000_000).toString().padStart(6, "0");
const token = () => randomBytes(24).toString("base64url");

function email(value: unknown): string {
  if (typeof value !== "string") throw new Refusal("invalid");
  const address = value.trim().toLowerCase();
  if (!address.includes("@") || address.length > 254 || /\s/.test(address))
    throw new Refusal("invalid");
  return address;
}

function text(body: Record<string, unknown>, name: string, most = 4096): string {
  const value = body[name];
  if (typeof value !== "string" || value === "" || value.length > most)
    throw new Refusal("invalid");
  return value;
}

/** An optional first and last name, both or neither (auth's `_names`). */
function names(body: Record<string, unknown>): [string, string] | null {
  const given = body.givenName;
  const family = body.familyName;
  if ((given === undefined || given === null || given === "") && !family) return null;
  if (typeof given !== "string" || typeof family !== "string") throw new Refusal("invalid");
  const g = given.split(/\s+/).filter(Boolean).join(" ");
  const f = family.split(/\s+/).filter(Boolean).join(" ");
  if (!g || !f || g.length > 200 || f.length > 200) throw new Refusal("invalid");
  return [g, f];
}

export class SignInFake {
  readonly mail: FakeEmail[] = [];
  private readonly accounts = new Map<string, Account>();
  private readonly flows = new Map<string, Flow>();
  private readonly codes = new Map<string, { sub: string; challenge: string; until: number }>();
  private readonly access = new Map<string, string>();
  private readonly refresh = new Map<string, string>();
  private readonly resets = new Map<string, { sub: string; until: number }>();
  /** Zitadel sessions the service ended (`sign-out`). */
  readonly signedOut = new Set<string>();
  /** Refusals queued by a test for the next call to a path (`/_fake/refuse`). */
  private readonly refusals = new Map<string, { error: string; retryAfter: number | null }>();
  private server: ReturnType<typeof Bun.serve> | undefined;
  private privateKey!: CryptoKey;
  private publicJwk!: JWK;

  constructor(private readonly options: SignInFakeOptions) {}

  /** The service's address, which is also the issuer's. */
  get url(): string {
    if (!this.server) throw new Error("The sign-in fake isn't started");
    return `http://127.0.0.1:${this.server.port}`;
  }

  async start(): Promise<this> {
    const pair = await generateKeyPair("RS256", { extractable: true });
    this.privateKey = pair.privateKey;
    this.publicJwk = {
      ...(await exportJWK(pair.publicKey)),
      kid: "fake",
      alg: "RS256",
      use: "sig",
    };
    this.server = Bun.serve({
      hostname: "127.0.0.1",
      port: this.options.port ?? 0,
      fetch: (request) => this.route(request),
    });
    return this;
  }

  stop(): void {
    this.server?.stop(true);
  }

  /** An account that exists before the test, as auth would hold it. */
  addAccount(input: {
    email: string;
    givenName?: string;
    familyName?: string;
    password?: string | null;
    totp?: boolean;
  }): Account {
    const account: Account = {
      sub: digits(),
      email: input.email.toLowerCase(),
      givenName: input.givenName ?? "-",
      familyName: input.familyName ?? "-",
      password: input.password ?? null,
      passwordChangedAt: new Date().toISOString(),
      totpSecret: input.totp ? base32Secret() : null,
      passkeys: [],
    };
    this.accounts.set(account.sub, account);
    return account;
  }

  account(address: string): Account | undefined {
    const wanted = address.toLowerCase();
    return [...this.accounts.values()].find((a) => a.email === wanted);
  }

  /** The latest email of a kind to an address: its code or link token. */
  last(to: string, kind: FakeEmail["kind"] = "code"): string {
    const found = this.mail.findLast((m) => m.to === to.toLowerCase() && m.kind === kind);
    if (!found) throw new Error(`No ${kind} email to ${to}`);
    return found.value;
  }

  private send(to: string, kind: FakeEmail["kind"], value = ""): void {
    this.mail.push({ to, kind, value });
  }

  private async route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const json = (status: number, body: unknown) =>
      Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
    if (request.method === "GET" && url.pathname === "/_fake/mail")
      return json(
        200,
        this.mail.filter((m) => m.to === url.searchParams.get("to")),
      );
    if (request.method === "POST" && url.pathname === "/_fake/accounts") {
      // The same address again is the same account, with the password given now.
      const body = (await request.json()) as Parameters<SignInFake["addAccount"]>[0];
      const known = this.account(body.email);
      if (known && body.password !== undefined) known.password = body.password;
      const account = known ?? this.addAccount(body);
      return json(200, { sub: account.sub, totpSecret: account.totpSecret });
    }
    if (request.method === "POST" && url.pathname === "/_fake/refuse") {
      // The next call to `path` is refused with `error` (and `retryAfter`), once.
      const body = (await request.json()) as { path: string; error: string; retryAfter?: number };
      this.refusals.set(body.path, { error: body.error, retryAfter: body.retryAfter ?? null });
      return json(200, {});
    }
    if (request.method === "GET" && url.pathname === "/.well-known/openid-configuration")
      return json(200, {
        issuer: this.url,
        token_endpoint: `${this.url}/oauth/v2/token`,
        userinfo_endpoint: `${this.url}/oidc/v1/userinfo`,
        jwks_uri: `${this.url}/oauth/v2/keys`,
      });
    if (request.method === "GET" && url.pathname === "/oauth/v2/keys")
      return json(200, { keys: [this.publicJwk] });
    if (request.method === "POST" && url.pathname === "/oauth/v2/token")
      return this.tokenAnswer(request);
    if (request.method === "GET" && url.pathname === "/oidc/v1/userinfo") {
      const sub = this.access.get(
        request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "",
      );
      const account = sub ? this.accounts.get(sub) : undefined;
      if (!account) return json(401, { error: "invalid_token" });
      return json(200, {
        sub: account.sub,
        email: account.email,
        email_verified: true,
        given_name: account.givenName,
        family_name: account.familyName,
      });
    }
    if (request.method === "GET" && url.pathname === "/healthz") return json(200, {});
    if (request.method !== "POST" || !url.pathname.startsWith("/v1/")) return json(404, {});
    if (request.headers.get("authorization") !== `Bearer ${this.options.key}`)
      return json(401, { error: "not-allowed" });
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const visitor = request.headers.get("x-visitor-ip")?.trim();
    const queued = this.refusals.get(url.pathname.slice(4));
    if (queued) {
      this.refusals.delete(url.pathname.slice(4));
      return json(ERRORS[queued.error] ?? 400, queued);
    }
    const run = this.endpoints[url.pathname.slice(4)];
    if (!run || !body || typeof body !== "object" || Array.isArray(body) || !visitor)
      return json(400, { error: "invalid" });
    try {
      return json(200, await run(body));
    } catch (error) {
      if (error instanceof Refusal) return json(ERRORS[error.code], { error: error.code });
      throw error;
    }
  }

  // --- the issuer
  private async tokenAnswer(request: Request): Promise<Response> {
    const basic = Buffer.from(
      `${encodeURIComponent(this.options.clientId)}:${encodeURIComponent(this.options.clientSecret)}`,
    ).toString("base64");
    if (request.headers.get("authorization") !== `Basic ${basic}`)
      return Response.json({ error: "invalid_client" }, { status: 401 });
    const form = new URLSearchParams(await request.text());
    let sub: string | undefined;
    if (form.get("grant_type") === "authorization_code") {
      const code = this.codes.get(form.get("code") ?? "");
      this.codes.delete(form.get("code") ?? "");
      const challenge = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      if (
        code &&
        code.until > Date.now() &&
        code.challenge === challenge &&
        form.get("redirect_uri") === this.options.redirectUri
      )
        sub = code.sub;
    } else if (form.get("grant_type") === "refresh_token") {
      sub = this.refresh.get(form.get("refresh_token") ?? "");
    }
    if (!sub || !this.accounts.has(sub))
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    const access = token();
    const refresh = token();
    this.access.set(access, sub);
    this.refresh.set(refresh, sub);
    return Response.json({
      access_token: access,
      refresh_token: refresh,
      token_type: "Bearer",
      id_token: await this.idToken(sub),
    });
  }

  /** An ID token for the product's client, as Zitadel signs it. */
  async idToken(sub: string, issuedAt = Math.floor(Date.now() / 1000)): Promise<string> {
    return new SignJWT({ azp: this.options.clientId })
      .setProtectedHeader({ alg: "RS256", kid: "fake" })
      .setIssuer(this.url)
      .setAudience(this.options.clientId)
      .setSubject(sub)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 3600)
      .sign(this.privateKey);
  }

  // --- the service
  private newFlow(values: Partial<Flow>): [string, Flow] {
    const handle = token();
    const flow: Flow = {
      purpose: "sign-in",
      next: "email",
      email: "",
      sub: null,
      factors: new Set(),
      authorize: null,
      started: Date.now(),
      finished: null,
      code: null,
      codeMade: 0,
      names: null,
      pendingPasskey: null,
      pendingTotp: null,
      credentialId: null,
      newEmail: null,
      newEmailCode: null,
      ...values,
    };
    this.flows.set(handle, flow);
    return [handle, flow];
  }

  private flow(handle: unknown): Flow {
    if (typeof handle !== "string") throw new Refusal("invalid");
    const flow = this.flows.get(handle);
    const now = Date.now();
    if (!flow || (flow.finished ? now - flow.finished > FRESH_MS : now - flow.started > FLOW_MS))
      throw new Refusal("flow-expired");
    return flow;
  }

  /** A flow that may change an account (auth's `Flows.fresh`). */
  private fresh(handle: unknown): Flow {
    const flow = this.flow(handle);
    if (flow.purpose === "set-up" && flow.sub) return flow;
    const f = flow.factors;
    const two = f.has("passkey") || f.has("totp") || (f.has("password") && f.has("email"));
    if (!flow.finished || Date.now() - flow.finished > FRESH_MS || !two)
      throw new Refusal("flow-expired");
    return flow;
  }

  private settingUp(handle: unknown): Flow {
    const flow = this.flow(handle);
    if (flow.purpose === "set-up" && flow.next === "set-up" && flow.factors.has("email")) {
      if (flow.sub && this.waysIn(this.mustAccount(flow.sub)) > 0) throw new Refusal("used");
      return flow;
    }
    return this.fresh(handle);
  }

  private mustAccount(sub: string | null): Account {
    const account = sub ? this.accounts.get(sub) : undefined;
    if (!account) throw new Refusal("not-recognised");
    return account;
  }

  private waysIn(a: Account): number {
    return a.passkeys.length + (a.password ? 1 : 0);
  }

  private answer(handle: string, flow: Flow, extra: Record<string, unknown> = {}) {
    return {
      flow: handle,
      next: flow.next,
      ...(flow.email ? { email: flow.email } : {}),
      ...extra,
    };
  }

  private authorize(body: Record<string, unknown>): Record<string, string> {
    const a = body.authorize as Record<string, unknown> | undefined;
    if (!a || typeof a !== "object" || AUTHORIZE.some((k) => typeof a[k] !== "string" || !a[k]))
      throw new Refusal("invalid");
    if (a.client_id !== this.options.clientId) throw new Refusal("not-yours");
    if (a.redirect_uri !== this.options.redirectUri) throw new Refusal("invalid");
    return a as Record<string, string>;
  }

  private sentCode(flow: Flow) {
    flow.code = sixDigits();
    flow.codeMade = Date.now();
    this.send(flow.email, "code", flow.code);
    return { sent: true, expiresIn: CODE_SECONDS, resendAfter: 30 };
  }

  private rightCode(flow: Flow, code: unknown): void {
    if (!flow.code || Date.now() - flow.codeMade > CODE_SECONDS * 1000)
      throw new Refusal("expired");
    if (typeof code !== "string" || code.trim() !== flow.code) throw new Refusal("wrong-code");
    flow.code = null;
  }

  private passkeyOptions(account: Account | null, create: boolean) {
    const challenge = randomBytes(32).toString("base64url");
    const rpId = this.options.passkeyDomain ?? "localhost";
    if (!create) return { challenge, timeout: 60_000, rpId, userVerification: "required" };
    return {
      challenge,
      timeout: 60_000,
      rp: { id: rpId, name: "Ntumie" },
      user: {
        id: Buffer.from(account?.sub ?? "").toString("base64url"),
        name: account?.email ?? "",
        displayName: account?.email ?? "",
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
    };
  }

  /** What comes after a factor (auth's `_advance`), without the checks the fake has no state for. */
  private advance(handle: string, flow: Flow, extra: Record<string, unknown> = {}) {
    const account = this.mustAccount(flow.sub);
    const second = new Set(["passkey", "totp", "new-credential"]);
    if (flow.purpose === "confirm") second.add("email");
    if (![...flow.factors].some((f) => second.has(f)) && account.totpSecret) {
      flow.next = "totp";
      return this.answer(handle, flow);
    }
    if (
      flow.purpose === "confirm" &&
      !["passkey", "totp", "email"].some((f) => flow.factors.has(f))
    ) {
      flow.next = "email-code";
      return this.answer(handle, flow, this.sentCode(flow));
    }
    flow.finished = Date.now();
    if (flow.purpose === "confirm") {
      flow.next = "confirmed";
      return this.answer(
        handle,
        flow,
        flow.credentialId ? { credentialId: flow.credentialId } : {},
      );
    }
    const authorize = flow.authorize;
    if (!authorize) throw new Error("A sign-in finished without an authorize request");
    const code = token();
    this.codes.set(code, {
      sub: account.sub,
      challenge: authorize.code_challenge,
      until: Date.now() + 60_000,
    });
    flow.next = "done";
    const callback = new URL(authorize.redirect_uri);
    callback.searchParams.set("code", code);
    callback.searchParams.set("state", authorize.state);
    return this.answer(handle, flow, {
      callbackUrl: callback.toString(),
      session: `session:${token()}`,
      ...(flow.credentialId ? { credentialId: flow.credentialId } : {}),
      ...extra,
    });
  }

  /** The new account a set-up makes, once the address is proved and a way in is chosen. */
  private person(flow: Flow, body: Record<string, unknown>): Account {
    if (flow.purpose === "set-up" && flow.next === "set-up") {
      flow.names = names(body) ?? flow.names;
      if (!flow.names) throw new Refusal("name-required");
    }
    if (flow.sub) {
      const account = this.mustAccount(flow.sub);
      if (flow.purpose === "set-up" && flow.names)
        [account.givenName, account.familyName] = flow.names;
      return account;
    }
    const [givenName, familyName] = flow.names ?? ["-", "-"];
    const account = this.addAccount({ email: flow.email, givenName, familyName });
    flow.sub = account.sub;
    return account;
  }

  private readonly endpoints: Record<string, (body: Record<string, unknown>) => unknown> = {
    start: (body) => {
      const [handle, flow] = this.newFlow({ authorize: this.authorize(body) });
      return this.answer(handle, flow, { app: "Ntumie" });
    },
    identify: (body) => {
      const flow = this.flow(body.flow);
      if (flow.next !== "email") throw new Refusal("invalid");
      flow.email = email(body.email);
      flow.sub = this.account(flow.email)?.sub ?? null;
      flow.next = "choose";
      return this.answer(body.flow as string, flow);
    },
    "passkey/begin": (body) => {
      const flow = this.flow(body.flow);
      if (flow.next !== "choose") throw new Refusal("invalid");
      return this.answer(body.flow as string, flow, {
        publicKey: this.passkeyOptions(null, false),
      });
    },
    "passkey/finish": (body) => {
      const flow = this.flow(body.flow);
      const credential = body.credential as Record<string, unknown> | undefined;
      if (flow.next !== "choose" || !credential || typeof credential !== "object")
        throw new Refusal("invalid");
      const account = flow.sub ? this.accounts.get(flow.sub) : undefined;
      if (!account?.passkeys.some((p) => p.credentialId === credential.id))
        throw new Refusal("not-recognised");
      flow.factors.add("passkey");
      flow.credentialId = String(credential.id);
      return this.advance(body.flow as string, flow);
    },
    password: (body) => {
      const flow = this.flow(body.flow);
      const password = text(body, "password", 1024);
      if (flow.next !== "choose") throw new Refusal("invalid");
      const account = flow.sub ? this.accounts.get(flow.sub) : undefined;
      if (!account?.password || account.password !== password) throw new Refusal("not-recognised");
      flow.factors.add("password");
      return this.advance(body.flow as string, flow);
    },
    totp: (body) => {
      const flow = this.flow(body.flow);
      const account = this.mustAccount(flow.sub);
      if (!["totp", "choose"].includes(flow.next) || !account.totpSecret)
        throw new Refusal("invalid");
      if (!totpMatches(account.totpSecret, text(body, "code", 12))) throw new Refusal("wrong-code");
      flow.factors.add("totp");
      return this.advance(body.flow as string, flow);
    },
    "email/send-code": (body) => {
      const flow = this.flow(body.flow);
      if (!["confirm-email", "email-code"].includes(flow.next)) throw new Refusal("invalid");
      return this.answer(body.flow as string, flow, this.sentCode(flow));
    },
    "email/confirm": (body) => {
      const handle = body.flow as string;
      const flow = this.flow(handle);
      if (!["confirm-email", "email-code"].includes(flow.next)) throw new Refusal("invalid");
      this.rightCode(flow, body.code);
      flow.factors.add("email");
      if (flow.purpose === "sign-up") {
        const found = this.account(flow.email);
        flow.sub = found?.sub ?? null;
        if (found && this.waysIn(found) > 0) {
          flow.purpose = "sign-in";
          flow.next = "choose";
        } else {
          flow.purpose = "set-up";
          flow.next = "set-up";
        }
        return this.answer(handle, flow);
      }
      return this.advance(handle, flow);
    },
    "password/change": (body) => {
      const flow = this.flow(body.flow);
      if (flow.next !== "change-password") throw new Refusal("invalid");
      this.mustAccount(flow.sub).password = text(body, "password", 1024);
      return this.advance(body.flow as string, flow);
    },
    "sign-out": (body) => {
      const session = text(body, "session");
      if (!session.startsWith("session:")) throw new Refusal("invalid");
      this.signedOut.add(session);
      return {};
    },
    "sign-up/start": (body) => {
      const address = email(body.email);
      const [handle, flow] = this.newFlow({
        authorize: this.authorize(body),
        email: address,
        purpose: "sign-up",
        next: "confirm-email",
        names: names(body),
      });
      return this.answer(handle, flow, this.sentCode(flow));
    },
    "setup/password": (body) => {
      const handle = body.flow as string;
      const password = text(body, "password", 1024);
      const flow = this.settingUp(handle);
      if (password.length < 12) throw new Refusal("weak-password");
      const account = this.person(flow, body);
      account.password = password;
      account.passwordChangedAt = new Date().toISOString();
      if (flow.next === "done" || flow.next === "confirmed") return {};
      flow.factors.add("new-credential").add("password");
      return this.advance(handle, flow);
    },
    "setup/passkey/begin": (body) => {
      const handle = body.flow as string;
      const flow = this.settingUp(handle);
      const account = this.person(flow, body);
      if (account.passkeys.length >= 10) throw new Refusal("too-many-passkeys");
      flow.pendingPasskey = digits();
      return this.answer(handle, flow, { publicKey: this.passkeyOptions(account, true) });
    },
    "setup/passkey/finish": (body) => {
      const handle = body.flow as string;
      const flow = this.settingUp(handle);
      const credential = body.credential as Record<string, unknown> | undefined;
      if (!credential || typeof credential !== "object" || typeof credential.id !== "string")
        throw new Refusal("invalid");
      if (!flow.pendingPasskey) throw new Refusal("invalid");
      const account = this.mustAccount(flow.sub);
      const name = typeof body.name === "string" && body.name ? body.name.slice(0, 200) : "Passkey";
      const added = { id: flow.pendingPasskey, credentialId: credential.id, name };
      account.passkeys.push(added);
      flow.pendingPasskey = null;
      if (flow.next === "done" || flow.next === "confirmed")
        return { id: added.id, credentialId: added.credentialId };
      flow.factors.add("new-credential");
      flow.credentialId = added.credentialId;
      return this.advance(handle, flow, { id: added.id });
    },
    "setup/totp/begin": (body) => {
      const flow = this.settingUp(body.flow);
      const account = this.mustAccount(flow.sub);
      if (account.totpSecret && !totpMatches(account.totpSecret, body.currentCode))
        throw new Refusal("wrong-code");
      flow.pendingTotp = base32Secret();
      return {
        uri: `otpauth://totp/Ntumie:${account.email}?secret=${flow.pendingTotp}&issuer=Ntumie`,
        secret: flow.pendingTotp,
      };
    },
    "setup/totp/finish": (body) => {
      const flow = this.settingUp(body.flow);
      if (!flow.pendingTotp || !totpMatches(flow.pendingTotp, text(body, "code", 12)))
        throw new Refusal("wrong-code");
      this.mustAccount(flow.sub).totpSecret = flow.pendingTotp;
      flow.pendingTotp = null;
      return {};
    },
    "reset/request": (body) => {
      const account = this.account(email(body.email));
      if (account) {
        const t = token();
        this.resets.set(t, { sub: account.sub, until: Date.now() + RESET_SECONDS * 1000 });
        this.send(account.email, "reset", t);
      }
      return { expiresIn: RESET_SECONDS };
    },
    "reset/check": (body) => {
      const reset = this.resets.get(text(body, "token"));
      if (!reset || reset.until < Date.now()) throw new Refusal("wrong-code");
      return { email: this.mustAccount(reset.sub).email };
    },
    "reset/complete": (body) => {
      const authorize = this.authorize(body);
      const t = text(body, "token");
      const password = text(body, "password", 1024);
      const reset = this.resets.get(t);
      if (!reset) throw new Refusal("wrong-code");
      if (reset.until < Date.now()) throw new Refusal("expired");
      if (password.length < 12) throw new Refusal("weak-password");
      this.resets.delete(t);
      const account = this.mustAccount(reset.sub);
      account.password = password;
      account.passwordChangedAt = new Date().toISOString();
      const [handle, flow] = this.newFlow({ authorize, email: account.email, sub: account.sub });
      flow.factors.add("password");
      return { ...this.advance(handle, flow), sub: account.sub };
    },
    "confirm/start": async (body) => {
      let sub: string;
      try {
        const key = await importJWK(this.publicJwk, "RS256");
        const { payload } = await jwtVerify(String(body.idToken ?? ""), key, {
          issuer: this.url,
          audience: this.options.clientId,
          algorithms: ["RS256"],
        });
        if (payload.azp !== this.options.clientId) throw new Error("azp");
        if (!payload.iat || Date.now() / 1000 - payload.iat > 300) throw new Error("stale");
        sub = String(payload.sub);
      } catch {
        throw new Refusal("not-allowed");
      }
      const account = this.accounts.get(sub);
      if (!account) throw new Refusal("not-allowed");
      const [handle, flow] = this.newFlow({
        purpose: "confirm",
        next: "choose",
        email: account.email,
        sub,
      });
      const ways = [
        ...(account.passkeys.length ? ["passkey"] : []),
        ...(account.totpSecret ? ["totp"] : []),
      ];
      return this.answer(handle, flow, { ways: ways.length ? ways : ["password"] });
    },
    methods: (body) => {
      const account = this.mustAccount(this.fresh(body.flow).sub);
      return {
        passkeys: account.passkeys.map(({ id, name }) => ({ id, name })),
        password: { set: account.password !== null, changedAt: account.passwordChangedAt },
        totp: { set: account.totpSecret !== null },
        person: {
          givenName: account.givenName === "-" ? "" : account.givenName,
          familyName: account.familyName === "-" ? "" : account.familyName,
          email: account.email,
        },
      };
    },
    person: (body) => {
      const account = this.accounts.get(text(body, "sub", 32));
      if (!account) throw new Refusal("not-recognised");
      return {
        givenName: account.givenName === "-" ? "" : account.givenName,
        familyName: account.familyName === "-" ? "" : account.familyName,
        email: account.email,
        passkeys: account.passkeys.length,
        password: account.password !== null,
        totp: account.totpSecret !== null,
      };
    },
    name: (body) => {
      const account = this.mustAccount(this.fresh(body.flow).sub);
      const given = names(body);
      if (!given) throw new Refusal("invalid");
      [account.givenName, account.familyName] = given;
      return {};
    },
    "email/change": (body) => {
      const flow = this.fresh(body.flow);
      const address = email(body.newEmail);
      flow.newEmail = address;
      if (this.account(address)) {
        flow.newEmailCode = null;
        this.send(address, "email-taken");
      } else {
        flow.newEmailCode = sixDigits();
        this.send(address, "code", flow.newEmailCode);
      }
      flow.codeMade = Date.now();
      return { sent: true, expiresIn: CODE_SECONDS, resendAfter: 30 };
    },
    "email/change/confirm": (body) => {
      const flow = this.fresh(body.flow);
      if (!flow.newEmail) throw new Refusal("invalid");
      if (Date.now() - flow.codeMade > CODE_SECONDS * 1000) throw new Refusal("expired");
      if (!flow.newEmailCode || text(body, "code", 12) !== flow.newEmailCode)
        throw new Refusal("wrong-code");
      const account = this.mustAccount(flow.sub);
      this.send(account.email, "changed", "email");
      account.email = flow.newEmail;
      flow.email = flow.newEmail;
      flow.newEmail = null;
      flow.newEmailCode = null;
      return { email: account.email };
    },
    remove: (body) => {
      const flow = this.fresh(body.flow);
      const account = this.mustAccount(flow.sub);
      if (body.method === "totp") {
        if (!account.totpSecret) throw new Refusal("invalid");
        if (!flow.factors.has("passkey")) throw new Refusal("needs-passkey");
        account.totpSecret = null;
        return {};
      }
      if (body.method !== "passkey") throw new Refusal("invalid");
      const index = account.passkeys.findIndex((p) => p.id === body.id);
      if (index < 0) throw new Refusal("invalid");
      if (this.waysIn(account) <= 1) throw new Refusal("not-allowed");
      account.passkeys.splice(index, 1);
      return {};
    },
    "account/leave": (body) => {
      const flow = this.fresh(body.flow);
      const account = this.mustAccount(flow.sub);
      this.accounts.delete(account.sub);
      this.send(account.email, "changed", "left");
      return {};
    },
    "people/remove": (body) => {
      const sub = body.sub;
      if (typeof sub !== "string" || !/^\d+$/.test(sub)) throw new Refusal("invalid");
      const account = this.accounts.get(sub);
      if (account) {
        this.accounts.delete(sub);
        this.send(account.email, "changed", "removed");
      }
      return {};
    },
  };
}

/** Starts a stand-in on a free local port (or `options.port`). */
export async function startSignInFake(options: SignInFakeOptions): Promise<SignInFake> {
  return new SignInFake(options).start();
}
