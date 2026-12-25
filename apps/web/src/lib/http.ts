import { browserApiOrigin } from "@ntumie/config/web-browser";
import type { ApiWarning, CursorMeta } from "@ntumie/types";
import { isApiErrorCode, maxHubNameLength, SHARE_ATTRIBUTION_KEYS } from "@ntumie/types";

import { isDraftPath, isUuid } from "./validation";

export type ApiPath = `/api/v1/${string}`;
export type Failure = { ok: false; code: string; status: number; retryAfter: number };
export type Result<T> =
  | { ok: true; data: T; meta?: CursorMeta; warnings?: ApiWarning[]; status?: number }
  | Failure;

export function failure(code = "unavailable", status = 0, retryAfter = 0): Failure {
  return { ok: false, code, status, retryAfter };
}

/**
 * A page that couldn't read its session throws with this digest, which Next passes to the error
 * page as it is, so the page can say "too many requests" and how long to wait.
 */
export const unreadSessionDigest = (result: Failure) =>
  `session-unread:${result.status}:${result.retryAfter}`;
export function unreadSessionFailure(digest: string | undefined): Failure {
  const [kind, status, retryAfter] = (digest ?? "").split(":");
  return kind === "session-unread"
    ? failure("unavailable", Number(status) || 0, Number(retryAfter) || 0)
    : failure();
}

// WebAuthn needs browser credential APIs. Only sign-in's four passkey steps cross this adapter;
// ordinary product writes keep their native-form boundary.
export type PasskeyPath =
  | "/passkey/options"
  | "/passkey"
  | "/setup/passkey/options"
  | "/setup/passkey";
export async function submitPasskey<T>(path: PasskeyPath, body: unknown = {}): Promise<Result<T>> {
  const signal = AbortSignal.timeout(10000);
  try {
    const response = await fetch(`${browserApiOrigin()}/api/v1/auth${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "include",
      cache: "no-store",
      redirect: "error",
      signal,
    });
    const data = await response.json();
    return response.ok
      ? { ok: true, data: data as T }
      : failure(
          isApiErrorCode(data?.error?.code) ? data.error.code : "unavailable",
          response.status,
        );
  } catch {
    return failure(signal.aborted ? "request_timeout" : "unavailable");
  }
}

// Progressive enhancement for native forms: same origin, bounded wait and no
// automatic redirect that could turn a sign-in document into a successful save.
/**
 * Sends a form as the page may be leaving (a link's click): the browser finishes it after unload,
 * and nothing waits for or reports its answer.
 */
export function sendFormBeacon(path: `/forms/${string}`, body: URLSearchParams) {
  if (!/^\/forms\/[a-z-]+$/.test(path)) throw new Error("Invalid form path");
  void fetch(path, {
    method: "POST",
    headers: { Accept: "application/json" },
    body,
    credentials: "same-origin",
    cache: "no-store",
    keepalive: true,
  }).catch(() => {});
}

export async function submitForm<T>(
  path: `/forms/${string}`,
  body: URLSearchParams,
  fetcher: typeof fetch = fetch,
): Promise<Result<T>> {
  if (!/^\/forms\/[a-z-]+$/.test(path)) throw new Error("Invalid form path");
  const signal = AbortSignal.timeout(10000);
  try {
    const response = await fetcher(path, {
      method: "POST",
      headers: { Accept: "application/json" },
      body,
      credentials: "same-origin",
      cache: "no-store",
      signal,
      redirect: "error",
    });
    const payload = await response.json();
    if (response.ok && payload?.ok === true && "data" in payload)
      return {
        ok: true,
        data: payload.data as T,
        ...(payload.warnings ? { warnings: payload.warnings } : {}),
      };
    return failure(isApiErrorCode(payload?.code) ? payload.code : "unavailable", response.status);
  } catch {
    return failure(signal.aborted ? "request_timeout" : "unavailable");
  }
}

// A form route's JSON answer to its page's script: whether it worked, and the data or the failure's
// code and status. Nothing else of the API's answer (its Set-Cookie headers above all) is copied in.
export function formReply(result: { ok: boolean; data?: unknown; code?: string; status?: number }) {
  const body = result.ok
    ? { ok: true, data: result.data }
    : { ok: false, code: result.code, status: result.status };
  return Response.json(body, {
    status: result.ok ? 200 : result.status || 503,
    headers: { "Cache-Control": "private, no-store" },
  });
}

// Immutable build assets only (route-code preloading): never pages, data or APIs.
export async function fetchBuildAsset(path: string, json = false): Promise<unknown> {
  if (!/^\/_next\/static\/[\w%./-]+\.(?:js|json)$/.test(path) || path.includes(".."))
    throw new Error("Invalid build asset path");
  // Same URL and credentials as webpack's script request: a later load hits the HTTP cache.
  const response = await fetch(path, {
    credentials: "same-origin",
    redirect: "error",
    priority: "low",
  } as RequestInit);
  if (!response.ok) throw new Error("Build asset unavailable");
  return json ? response.json() : response.arrayBuffer().then(() => undefined);
}

export function safePath(path: ApiPath): string {
  const parsed = new URL(path, "http://internal.invalid");
  if (
    parsed.origin !== "http://internal.invalid" ||
    !parsed.pathname.startsWith("/api/v1/") ||
    /[\\\r\n#]/.test(path) ||
    /%2f|%5c/i.test(parsed.pathname)
  )
    throw new Error("Invalid API path");
  return parsed.pathname + parsed.search;
}

export async function readJson<T>(
  url: string,
  options: {
    headers?: HeadersInit;
    credentials?: RequestCredentials;
    timeout: number;
    signal?: AbortSignal;
    fetcher?: typeof fetch;
  },
): Promise<Result<T>> {
  const timeout = AbortSignal.timeout(options.timeout);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  try {
    const response = await (options.fetcher ?? fetch)(url, {
      headers: options.headers,
      signal,
      redirect: "error",
      cache: "no-store",
      credentials: options.credentials ?? "same-origin",
    });
    const payload = await response.json();
    if (!response.ok) {
      const retry = response.headers.get("retry-after");
      const seconds =
        retry && /^\d+$/.test(retry)
          ? Number(retry)
          : Math.ceil((Date.parse(retry ?? "") - Date.now()) / 1000);
      return failure(
        isApiErrorCode(payload?.error?.code) ? payload.error.code : "unavailable",
        response.status,
        Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
      );
    }
    if (!payload || typeof payload !== "object" || !("data" in payload)) return failure();
    return { ok: true, data: payload.data as T, meta: payload.meta };
  } catch {
    return failure(signal.aborted ? "request_timeout" : "unavailable");
  }
}

/** Adds a query string to a path that may already have one. */
export function withQuery(path: string, query: string) {
  return `${path}${path.includes("?") ? "&" : "?"}${query}`;
}

export function withCursor(path: ApiPath, cursor?: string | null): ApiPath {
  const url = new URL(path, "http://internal.invalid");
  url.searchParams.set("limit", "20");
  if (cursor) url.searchParams.set("cursor", cursor);
  return safePath((url.pathname + url.search) as ApiPath) as ApiPath;
}
// Only @-prefixed route segments belong to public hubs. The API remains the
// identity and authorization authority after this URL-shape validation.
// Next's dynamic segment payload percent-encodes @. Decode exactly once;
// route validation below still rejects separators and double-encoded input.
export function routeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}
export function routeHandle(segment: string): string | undefined {
  return /^@[a-z0-9-]{3,60}$/.test(segment) ? segment.slice(1) : undefined;
}
export function hubPath(handle: string): string {
  return `/@${encodeURIComponent(handle)}`;
}
export function collectionPath(id: string): ApiPath {
  return `/api/v1/collections/${encodeURIComponent(id)}`;
}
/** A collection's address; a link-only collection's carries its key (`?k=`). */
export function permalink(id: string, linkKey?: string | null): string {
  return `/c/${encodeURIComponent(id)}${linkKey ? `?k=${encodeURIComponent(linkKey)}` : ""}`;
}
export function queryValue(value: string | string[] | undefined, max = 4096): string | undefined {
  return typeof value === "string" && value.length <= max ? value : undefined;
}
// The API's sign-in cookies (packages/config/src/cookies.ts): the session, and a sign-in under way.
const signInCookie = /^(?:__Host-)?(?:session|signin)=/;

/** The API's own cookies from a Cookie header, to pass on to it; nothing else of the browser's. */
export function authCookies(raw: string): string {
  return raw
    .split(";")
    .map((v) => v.trim())
    .filter((v) => signInCookie.test(v) && !/[\r\n]/.test(v))
    .join("; ");
}

/** The session cookie alone, when there is one with a value. */
export function sessionCookie(raw: string): string {
  return raw
    .split(";")
    .map((v) => v.trim())
    .filter((v) => /^(?:__Host-)?session=[^;\r\n]+$/.test(v))
    .join("; ");
}

// A file response (an export), bounded and no-store like every other call; null when it can't be
// reached. The caller passes its body on unread.
// A file the API makes: POSTed with a body (an export made now), or read with none (a prepared one).
export async function fetchFile(url: string, body: unknown, headers: Headers) {
  try {
    return await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30000),
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    return null;
  }
}

// Server form actions use the same bounded, no-store HTTP boundary; only the API's sign-in
// cookies cross back.
export async function postJson<T>(
  url: string,
  body: unknown,
  options: {
    headers: Headers;
    raw?: boolean;
    method?: "POST" | "PATCH" | "DELETE" | "PUT";
    timeout?: number;
    deleteBody?: boolean;
  },
): Promise<Result<T> & { setCookies?: string[] }> {
  const signal = AbortSignal.timeout(options.timeout ?? 8000);
  try {
    const response = await fetch(url, {
      method: options.method ?? "POST",
      headers: options.headers,
      ...(options.method === "DELETE" && !options.deleteBody
        ? {}
        : { body: body instanceof FormData ? body : JSON.stringify(body) }),
      signal,
      redirect: "error",
      cache: "no-store",
    });
    const payload = await response.json();
    if (!response.ok) {
      const retry = response.headers.get("retry-after");
      return {
        ...failure(
          isApiErrorCode(payload?.error?.code) ? payload.error.code : "unavailable",
          response.status,
          retry && /^\d+$/.test(retry) ? Number(retry) : 0,
        ),
        // A failed step never starts a session: only the end of a sign-in under way crosses back.
        setCookies: response.headers
          .getSetCookie()
          .filter((cookie) => /^(?:__Host-)?signin=;.*Max-Age=0(?:;|$)/.test(cookie)),
      };
    }
    if (!options.raw && (!payload || !("data" in payload))) return failure();
    return {
      ok: true,
      data: (options.raw ? payload : payload.data) as T,
      status: response.status,
      ...(Array.isArray(payload.warnings) ? { warnings: payload.warnings } : {}),
      setCookies: response.headers.getSetCookie().filter((v) => signInCookie.test(v)),
    };
  } catch {
    return failure(signal.aborted ? "request_timeout" : "unavailable");
  }
}
export function safeDocumentReturn(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 4096 ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    [...value].some((character) => character.charCodeAt(0) <= 32) ||
    /%2f|%5c/i.test(value.split("?")[0])
  )
    return "/";
  const url = new URL(value, "http://local.invalid");
  if (url.origin !== "http://local.invalid" || /^\/forms(\/|$)/.test(url.pathname)) return "/";
  return url.pathname + url.search;
}

export function safeReturn(value: unknown): string {
  const path = safeDocumentReturn(value);
  const parsed = new URL(path, "http://local.invalid");
  if (/^\/c\/[a-f0-9-]{36}$/.test(parsed.pathname)) {
    const key = parsed.searchParams.get("k");
    const query = new URLSearchParams();
    if (key && /^[A-Za-z0-9_-]{1,64}$/.test(key)) query.set("k", key);
    const shareId = parsed.searchParams.get("via");
    if (shareId && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(shareId))
      query.set("via", shareId);
    // The reader's view (lib/reader-view.ts): its mode, tags, words found, all tags and Focus.
    for (const key of ["mode", "view", "q", "find", "tags", "focus"]) {
      const value = parsed.searchParams.get(key);
      if (value && value.length <= 200) query.set(key, value);
    }
    for (const tag of parsed.searchParams.getAll("tag").slice(0, 10))
      if (tag.length <= 64) query.append("tag", tag);
    for (const key of SHARE_ATTRIBUTION_KEYS) {
      const value = parsed.searchParams.get(key);
      if (value && value.length <= 256) query.set(key, value);
    }
    const composing = parsed.searchParams.get("compose") === "comment";
    if (composing) query.set("compose", "comment");
    return `${parsed.pathname}${query.size ? `?${query}` : ""}${composing ? "#comment-composer" : ""}`;
  }
  if (isDraftPath(parsed.pathname)) return parsed.pathname;
  // A hub's public page, by its handle or its ID (a reader reporting it comes back to it).
  if (/^\/(?:@[a-z0-9-]{3,60}|h\/[a-f0-9-]{36})$/.test(parsed.pathname)) return parsed.pathname;
  // A collection's or a hub's invitation waiting through sign-in (lib/access-forms.ts).
  if (
    parsed.pathname === "/c/invite/continue" ||
    parsed.pathname === "/invitations/accept/continue"
  )
    return parsed.pathname;
  if (/^\/settings(?:\/(?:account|security|notifications|device|leave))?$/.test(parsed.pathname))
    return parsed.pathname;
  // Manage › Access (the hub, or one collection) and Manage › Comments with its filters.
  if (/^\/manage\/access(?:\/[a-f0-9-]{36})?$/.test(parsed.pathname)) return parsed.pathname;
  if (parsed.pathname === "/manage/comments") {
    const query = new URLSearchParams();
    const collection = parsed.searchParams.get("collection");
    const status = parsed.searchParams.get("status");
    const q = parsed.searchParams.get("q")?.trim();
    if (isUuid(collection)) query.set("collection", collection);
    if (status === "waiting" || status === "answered" || status === "hidden")
      query.set("status", status);
    if (q && q.length <= 200) query.set("q", q);
    return `/manage/comments${query.size ? `?${query}` : ""}`;
  }
  // Import keeps the Review tab and how many links it shows.
  if (parsed.pathname === "/manage/import") return parsed.pathname;
  if (/^\/manage\/import\/[a-f0-9-]{36}$/.test(parsed.pathname)) {
    const query = new URLSearchParams();
    const status = parsed.searchParams.get("status");
    const shown = parsed.searchParams.get("shown");
    if (status === "ready" || status === "attention") query.set("status", status);
    if (shown && /^\d{2,4}$/.test(shown)) query.set("shown", shown);
    return `${parsed.pathname}${query.size ? `?${query}` : ""}`;
  }
  // Discover keeps its view: the tab, the order of hubs, a tag and the words searched for.
  if (parsed.pathname === "/discover") {
    const query = new URLSearchParams();
    for (const key of ["tab", "order", "tag", "q"]) {
      const value = parsed.searchParams.get(key);
      if (value && value.length <= 200) query.set(key, value);
    }
    return `/discover${query.size ? `?${query}` : ""}`;
  }
  if (parsed.pathname === "/hubs/new") {
    // Start a hub keeps the name already typed.
    const name = (parsed.searchParams.get("name") ?? "").trim().slice(0, maxHubNameLength).trim();
    return `/hubs/new${name ? `?${new URLSearchParams({ name })}` : ""}`;
  }
  if (
    /^\/(?:home(?:\/(?:recent|new|shared|saved|subscriptions|communities))?|notifications|support|manage(?:\/(?:analytics(?:\/(?:service|[a-f0-9-]{36}))?|audit|people|team|content|hub|accounts|holds|hubs|import(?:\/[a-f0-9-]{36})?|export|accounts\/[a-f0-9-]{36}|hubs\/[a-f0-9-]{36}|reports(?:\/(?:collection|hub|comment)\/[a-f0-9-]{36})?))?)$/.test(
      parsed.pathname,
    )
  )
    return parsed.pathname;
  return "/";
}

// Background POST to one of the web's own native-form actions (same origin,
// URL-encoded like a form, no API path). Used where a page records something
// on view, e.g. Notifications marking items seen.
export async function postFormAction(action: string) {
  if (!/^[a-z-]+$/.test(action)) throw new Error("Invalid form action");
  try {
    const response = await fetch(`/forms/${action}`, {
      method: "POST",
      credentials: "same-origin",
      redirect: "manual",
      body: new URLSearchParams(),
    });
    return response.ok;
  } catch {
    return false;
  }
}

// Shared form transport preserves server-owned commands, flow cookies and
// continuation destinations. Never automatically retry a submitted write.
export async function submitNavigationForm(
  path: string,
  body: FormData | URLSearchParams,
  fetcher: typeof fetch = fetch,
) {
  if (!/^\/forms\/[a-z-]+$/.test(path)) throw new Error("Invalid form path");
  const response = await fetcher(path, {
    method: "POST",
    body,
    headers: { "X-Form-Navigation": "1" },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error("Form request failed");
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("redirect" in result) ||
    typeof result.redirect !== "string"
  )
    throw new Error("Invalid form continuation");
  // Refresh unless the server states the write cannot change layout data.
  return {
    redirect: result.redirect,
    refresh: !("refresh" in result) || result.refresh !== false,
  };
}
