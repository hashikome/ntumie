// The cookies the API sets for signing in, read by the API, the web and the edge cache. Over HTTPS
// each takes the `__Host-` prefix (Secure, Path=/, no Domain); local HTTP development drops it.

/** Ntumie's session: a random token whose hash the API keeps. */
export const SESSION_COOKIE = "session";
/** A sign-in under way: the service's flow, the PKCE verifier and state, sealed by the API. */
export const SIGN_IN_COOKIE = "signin";

export function cookieName(name: string, secure: boolean): string {
  return secure ? `__Host-${name}` : name;
}

/**
 * A cookie's value in a Cookie header, under the one name the API sets (`__Host-` over HTTPS), or
 * null. The other name is never read: over HTTPS an unprefixed cookie may have been set by another
 * subdomain or over plain HTTP, which `__Host-` exists to refuse.
 */
export function cookieValue(
  header: string | undefined | null,
  name: string,
  secure: boolean,
): string | null {
  const wanted = cookieName(name, secure);
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === wanted && rest.length > 0) {
      const value = rest.join("=");
      return value === "" ? null : value;
    }
  }
  return null;
}
