import { publicOrigins } from "@ntumie/config/public-origins";
import { readSecret } from "../config/secret";

/** Auth's sign-in service and the product's OIDC application at auth. */
export interface SignInConfig {
  /** The service on the product's private network to it (`http://auth_auth-signin:8080`). */
  serviceUrl: string;
  /** The product's key for the service. */
  key: string;
  /** Auth's OIDC issuer (`https://auth.hashikome.com`). */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** The callback the browser returns to with the code, registered with auth exactly. */
  redirectUri: string;
}

const NAMES = [
  "SIGNIN_URL",
  "SIGNIN_KEY",
  "SIGNIN_ISSUER",
  "SIGNIN_CLIENT_ID",
  "SIGNIN_CLIENT_SECRET",
] as const;

function url(name: string, value: string): string {
  const parsed = new URL(value);
  if (!/^https?:$/.test(parsed.protocol) || parsed.search || parsed.hash || parsed.username)
    throw new Error(`${name} must be an http(s) URL without a query`);
  return value.replace(/\/+$/, "");
}

/**
 * The sign-in settings: all of them, or none (sign-in isn't configured, and says so when called).
 * The key and the client secret come through the `_FILE` contract.
 */
export function signInConfig(
  env: Record<string, string | undefined> = process.env,
): SignInConfig | null {
  const values = Object.fromEntries(
    NAMES.map((name) => [name, (readSecret(name, env) ?? "").trim()]),
  ) as Record<(typeof NAMES)[number], string>;
  const missing = NAMES.filter((name) => values[name] === "");
  if (missing.length === NAMES.length) return null;
  if (missing.length > 0)
    throw new Error(`Sign-in needs every setting; missing ${missing.join(", ")}`);
  // Auth refuses a key under 32 characters for any product, so a shorter one is a mistake here.
  if (values.SIGNIN_KEY.length < 32) throw new Error("SIGNIN_KEY must be at least 32 characters");
  return {
    serviceUrl: url("SIGNIN_URL", values.SIGNIN_URL),
    key: values.SIGNIN_KEY,
    issuer: url("SIGNIN_ISSUER", values.SIGNIN_ISSUER),
    clientId: values.SIGNIN_CLIENT_ID,
    clientSecret: values.SIGNIN_CLIENT_SECRET,
    redirectUri: `${publicOrigins(env).authOrigin}/api/v1/auth/callback`,
  };
}
