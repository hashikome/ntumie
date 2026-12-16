import "server-only";
import { webServerConfig } from "@ntumie/config/web-server";
import { cookies } from "next/headers";
import { serverCookie } from "./cookies";
import { readFormData } from "./form-body";
import { type ApiPath, authCookies } from "./http";
import { serverSend } from "./server-transport";
import { openSealed, openSignInFlow, type SignInFlow, sealSignInFlow } from "./sign-in-flow";

export function sealFlow(flow: object & { issued: number }) {
  return sealSignInFlow(flow, webServerConfig().sourceSecret);
}
/** The sign-in under way, from its cookie. */
export async function readFlow(): Promise<SignInFlow | null> {
  return openSignInFlow(
    (await cookies()).get("sign_in_flow")?.value,
    webServerConfig().sourceSecret,
  );
}
/** Another sealed value kept in its own cookie (an invitation waiting), no older than `lifetime` ms. */
export async function readSealed(cookieName: string, lifetime: number) {
  return openSealed(
    (await cookies()).get(cookieName)?.value,
    webServerConfig().sourceSecret,
    lifetime,
  );
}
export async function formData(request: Request, action = ""): Promise<URLSearchParams> {
  return readFormData(request, webServerConfig().publicOrigin, action);
}

export function formPost<T>(
  request: Request,
  path: ApiPath,
  body: unknown,
  raw = false,
  method: "POST" | "PATCH" | "DELETE" | "PUT" = "POST",
) {
  const config = webServerConfig();
  const headers = new Headers({
    Accept: "application/json",
    "Content-Type": "application/json",
    Origin: config.publicOrigin,
  });
  const cookie = authCookies(request.headers.get("cookie") ?? "");
  if (cookie) headers.set("cookie", cookie);
  return serverSend<T>(
    path,
    body,
    {
      headers,
      raw,
      method,
      deleteBody:
        method === "DELETE" &&
        (/^\/api\/v1\/(collections|hubs)\/[a-f0-9-]{36}$/.test(path) ||
          /^\/api\/v1\/imports\//.test(path)),
    },
    request.headers,
  );
}
export function redirectResponse(path: string, setCookies: string[] = []) {
  const headers = new Headers({ Location: path, "Cache-Control": "private, no-store, max-age=0" });
  for (const cookie of setCookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}
export function flowCookie(value: string, maxAge = 900) {
  return serverCookie("sign_in_flow", value, maxAge);
}
