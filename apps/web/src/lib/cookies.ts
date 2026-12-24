import "server-only";
import { webServerConfig } from "@ntumie/config/web-server";

/** Cookies are Secure when the site is served over https. */
export const secureCookies = () => webServerConfig().publicOrigin.startsWith("https:");

// Every cookie the web sets: HTTP-only, same-site, whole-site, Secure on https.
export function serverCookie(name: string, value: string, maxAge?: number) {
  const secure = secureCookies() ? "; Secure" : "";
  return `${name}=${value}; HttpOnly; SameSite=Lax; Path=/${maxAge === undefined ? "" : `; Max-Age=${maxAge}`}${secure}`;
}
