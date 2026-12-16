import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, customFetch, type JWTVerifyGetKey, jwtVerify } from "jose";
import { z } from "zod";
import { type Authorize, type Names, SignInUnavailable } from "./client";
import type { SignInConfig } from "./config";

/** What the product asks auth's token for: the person, and a refresh token for Confirm it's you. */
const SCOPE = "openid profile email offline_access";

/** Who signed in: the account from a verified ID token, its address and names from auth's userinfo. */
export interface SignedIn {
  sub: string;
  /** Proved: auth confirms every address before a sign-in ends. */
  email: string;
  /** Null for an older account without names. */
  names: Names | null;
  refreshToken: string;
}

const tokens = z.object({
  access_token: z.string().min(1),
  id_token: z.string().min(1),
  refresh_token: z.string().optional(),
});

/** Zitadel's user IDs are numeric. */
const claims = z.object({ sub: z.string().regex(/^\d{1,32}$/) });

const userinfo = z.object({
  sub: z.string(),
  email: z.string().min(1),
  email_verified: z.literal(true),
  given_name: z.string().nullish(),
  family_name: z.string().nullish(),
});

/** Zitadel requires a name, so auth keeps this in each half of an account without one. */
const NO_NAME = "-";

/**
 * The product's OIDC application at auth: the authorize request the sign-in service sends for it,
 * the code exchanged for tokens at `done`, and a refresh right before Confirm it's you. The ID token
 * says who signed in; the address and names come only from userinfo, for the same `sub`, with no
 * fallback (the contract, "Who signed in").
 */
export class Oidc {
  private readonly keys: JWTVerifyGetKey;

  constructor(
    private readonly config: Pick<
      SignInConfig,
      "issuer" | "clientId" | "clientSecret" | "redirectUri"
    >,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.keys = createRemoteJWKSet(new URL(`${config.issuer}/oauth/v2/keys`), {
      [customFetch]: fetchFn,
    });
  }

  /** A new authorize request with its PKCE verifier; `state` ties the callback to the attempt. */
  authorize(): { authorize: Authorize; verifier: string } {
    const verifier = randomBytes(32).toString("base64url");
    return {
      verifier,
      authorize: {
        client_id: this.config.clientId,
        redirect_uri: this.config.redirectUri,
        scope: SCOPE,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        state: randomBytes(24).toString("base64url"),
      },
    };
  }

  /** Whether `done`'s address is the product's own callback, before the browser is sent there. */
  isOwnCallback(callbackUrl: string): boolean {
    try {
      const url = new URL(callbackUrl);
      return `${url.origin}${url.pathname}` === this.config.redirectUri;
    } catch {
      return false;
    }
  }

  private async token(form: Record<string, string>): Promise<z.infer<typeof tokens> | null> {
    const basic = Buffer.from(
      `${encodeURIComponent(this.config.clientId)}:${encodeURIComponent(this.config.clientSecret)}`,
    ).toString("base64");
    let response: Response;
    try {
      response = await this.fetchFn(`${this.config.issuer}/oauth/v2/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(form),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new SignInUnavailable(`Auth's token endpoint can't be reached: ${String(error)}`);
    }
    if (response.status === 400 || response.status === 401) return null;
    if (!response.ok)
      throw new SignInUnavailable(`Auth's token endpoint answered ${response.status}`);
    const parsed = tokens.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new SignInUnavailable("Auth's token answer wasn't understood");
    return parsed.data;
  }

  /** The ID token's subject, once its signature, issuer, audience and expiry hold. */
  private async subject(idToken: string): Promise<string> {
    try {
      const { payload } = await jwtVerify(idToken, this.keys, {
        issuer: this.config.issuer,
        audience: this.config.clientId,
        algorithms: ["RS256"],
      });
      return claims.parse(payload).sub;
    } catch (error) {
      throw new SignInUnavailable(`Auth's ID token was refused: ${String(error)}`);
    }
  }

  /** The account's address and names, read with its access token; another account's are refused. */
  private async userinfo(
    accessToken: string,
    sub: string,
  ): Promise<{ email: string; names: Names | null }> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.config.issuer}/oidc/v1/userinfo`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new SignInUnavailable(`Auth's userinfo can't be reached: ${String(error)}`);
    }
    if (!response.ok) throw new SignInUnavailable(`Auth's userinfo answered ${response.status}`);
    const parsed = userinfo.safeParse(await response.json().catch(() => null));
    if (!parsed.success)
      throw new SignInUnavailable("Auth's userinfo has no verified address, or wasn't understood");
    if (parsed.data.sub !== sub)
      throw new SignInUnavailable("Auth's userinfo is another account's");
    const given = parsed.data.given_name?.trim() ?? "";
    const family = parsed.data.family_name?.trim() ?? "";
    const named = given !== "" && given !== NO_NAME && family !== "" && family !== NO_NAME;
    return {
      email: parsed.data.email,
      names: named ? { givenName: given, familyName: family } : null,
    };
  }

  /** The code from the callback, exchanged with the attempt's verifier: who signed in. */
  async exchange(code: string, verifier: string): Promise<SignedIn> {
    const answer = await this.token({
      grant_type: "authorization_code",
      code,
      redirect_uri: this.config.redirectUri,
      code_verifier: verifier,
    });
    if (answer === null) throw new SignInUnavailable("Auth refused the product's code");
    if (answer.refresh_token === undefined)
      throw new SignInUnavailable("Auth gave no refresh token for the product's code");
    const sub = await this.subject(answer.id_token);
    const person = await this.userinfo(answer.access_token, sub);
    return { sub, ...person, refreshToken: answer.refresh_token };
  }

  /**
   * A fresh ID token for Confirm it's you, and the refresh token to keep (rotated or the same);
   * null once auth refuses it, as it does after the person is signed out everywhere or removed.
   */
  async refresh(refreshToken: string): Promise<{ idToken: string; refreshToken: string } | null> {
    const answer = await this.token({ grant_type: "refresh_token", refresh_token: refreshToken });
    if (answer === null) return null;
    return { idToken: answer.id_token, refreshToken: answer.refresh_token ?? refreshToken };
  }
}
