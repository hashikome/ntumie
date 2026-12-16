import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { type ApiPath, type Result, sessionCookie } from "./http";
import { serverGet } from "./server-transport";

export async function serverRead<T>(path: ApiPath, linkKey?: string) {
  const incoming = await headers();
  const outgoing = new Headers({ Accept: "application/json" });
  const cookie = sessionCookie(incoming.get("cookie") ?? "");
  if (cookie) outgoing.set("cookie", cookie);
  if (linkKey) outgoing.set("x-link-key", linkKey);
  return serverGet<T>(path, { headers: outgoing, timeout: 8000 }, incoming);
}

// Page metadata, the bar and the page body run in one request; share their identical
// cookie-scoped read (with the same share token, if any) instead of asking the API twice.
const sharedRead = cache((path: ApiPath, linkKey?: string) => serverRead<unknown>(path, linkKey));
export function readShared<T>(path: ApiPath, linkKey?: string) {
  return sharedRead(path, linkKey) as Promise<Result<T>>;
}
