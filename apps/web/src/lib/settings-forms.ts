import { errorOf } from "./sign-in-errors";
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookieName, SESSION_COOKIE } from "@ntumie/config/cookies";
import { webServerConfig } from "@ntumie/config/web-server";
import type { AuthenticatorSetup, ConfirmAnswer } from "@ntumie/types";
import { cookies } from "next/headers";
import { secureCookies, serverCookie } from "./cookies";
import { formPost, readSealed, redirectResponse } from "./form-server";
import { formReply } from "./http";
import { lastAccountCookie, pendingActionCookie } from "./pending-action";
import { sealSignInFlow } from "./sign-in-flow";

/**
 * Settings › Sign-in and security and Leave Ntumie: each dialog's step posts here, goes to the API
 * (which talks to auth on the session's change flow) and lands on the next step, or back on the page
 * with what changed. A change that needs Confirm it's you first reopens its dialog at Confirm. The
 * passkey steps, which need the device, are the page's script, answered as JSON.
 */

const page = "/settings/security";
type Change =
  | "name"
  | "email"
  | "password"
  | "authenticator"
  | "replace"
  | "passkey"
  | "passkey-remove"
  | "leave";
const changes: readonly Change[] = [
  "name",
  "email",
  "password",
  "authenticator",
  "replace",
  "passkey",
  "passkey-remove",
  "leave",
];
/** The first step of each change once Confirm it's you is done (or not due). */
const firstStep: Record<Change, string> = {
  name: "name",
  email: "email",
  password: "password",
  authenticator: "scan",
  replace: "current",
  passkey: "add",
  "passkey-remove": "remove",
  leave: "ask",
};

/** Changes that ask their question first; Confirm it's you follows, then the answer runs. */
const askFirst = new Set<string>(["leave", "passkey-remove"]);

/** A dialog's address: Sign-in and security's, or Leave Ntumie's for leaving. */
const at = ({ change, ...query }: Record<string, string>) =>
  change === "leave"
    ? `/settings/leave?${new URLSearchParams({ ask: "1", ...query })}`
    : `${page}?${new URLSearchParams({ change, ...query })}`;
const changeOf = (form: URLSearchParams): Change | null => {
  const value = form.get("change") as Change | null;
  return value && changes.includes(value) ? value : null;
};
const code = (form: URLSearchParams) => (form.get("code") ?? "").replace(/\s/g, "").slice(0, 12);

/** The authenticator being set up: its uri and key, kept sealed for its scan step only. */
const totpCookie = "settings_totp";
const totpLifetime = 10 * 60_000;
function keepTotp(setup: AuthenticatorSetup | null) {
  if (!setup) return serverCookie(totpCookie, "", 0);
  const sealed = sealSignInFlow({ ...setup, issued: Date.now() }, webServerConfig().sourceSecret);
  return serverCookie(totpCookie, sealed, totpLifetime / 1000);
}
/**
 * Clears what Settings keeps half done (an authenticator being set up, a question answered),
 * whenever the person in this browser may change.
 */
export const endSettingsFlows = async () => [keepTotp(null), await keepAsked(null)];
export async function readTotpSetup(): Promise<AuthenticatorSetup | null> {
  const opened = await readSealed(totpCookie, totpLifetime);
  return opened && typeof opened.uri === "string" && typeof opened.secret === "string"
    ? { uri: opened.uri, secret: opened.secret }
    : null;
}

/**
 * A question answered (Leave Ntumie, Remove passkey) while Confirm it's you was still due: kept
 * sealed in its own cookie and tied to the session that answered it, so the change runs by itself
 * after the confirmation only for that person, never for a link that merely says go, and never for
 * someone who signs in on this browser after them.
 */
const askedCookie = "settings_asked";
const askedLifetime = 10 * 60_000;
/** The session this browser holds, hashed; null when there is none (nothing is kept then). */
async function sessionTag(): Promise<string | null> {
  const session = (await cookies()).get(cookieName(SESSION_COOKIE, secureCookies()))?.value;
  return session ? createHash("sha256").update(session).digest("base64url") : null;
}
async function keepAsked(asked: { change: string; id?: string } | null) {
  const session = asked && (await sessionTag());
  if (!asked || !session) return serverCookie(askedCookie, "", 0);
  const sealed = sealSignInFlow(
    { ...asked, session, nonce: randomBytes(16).toString("base64url"), issued: Date.now() },
    webServerConfig().sourceSecret,
  );
  return serverCookie(askedCookie, sealed, askedLifetime / 1000);
}
/**
 * The random value of the question this session answered for `change` (that passkey) in the last
 * 10 minutes, or null. Only Ntumie's own pages put it in a `go`, after Confirm it's you, so the
 * change runs by itself for that answer alone.
 */
export async function askedNonce(change: string, id?: string): Promise<string | null> {
  const opened = await readSealed(askedCookie, askedLifetime);
  const session = await sessionTag();
  return opened &&
    session &&
    opened.session === session &&
    opened.change === change &&
    (id === undefined || opened.id === id) &&
    typeof opened.nonce === "string"
    ? opened.nonce
    : null;
}
/**
 * Whether `go` carries the answered question's random value: a link can't know it, and only that
 * session can use it again, within the 10 minutes.
 */
export async function wasAsked(
  change: string,
  go: string | undefined,
  id?: string,
): Promise<boolean> {
  const nonce = await askedNonce(change, id);
  return nonce !== null && go !== undefined && go === nonce;
}

type Failed = { ok: false; code: string; status: number };
/** A refusal: sign in again, Confirm it's you first, or the step again with its error. */
async function refused(
  result: Failed,
  change: string,
  step: string,
  extra: Record<string, string> = {},
) {
  if (result.code === "unauthorized")
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(page)}`);
  if (result.code === "confirm_required")
    // The question itself answered (Remove passkey's) is recorded; a refusal on the way through
    // Confirm it's you keeps whatever answer there already is.
    return askFirst.has(change)
      ? redirectResponse(
          at({ change, step: "confirm", ...extra }),
          step === "remove"
            ? [await keepAsked({ change, ...(extra.id ? { id: extra.id } : {}) })]
            : [],
        )
      : redirectResponse(at({ change, ...extra }));
  if (step === "ask") return redirectResponse(at({ change, error: errorOf(result.code) }));
  return redirectResponse(at({ change, step, ...extra, error: errorOf(result.code) }));
}

/** The confirm steps already walked in a change's dialog, carried so it keeps counting them. */
const walked = (form: URLSearchParams): Record<string, string> => {
  const done = form.get("done");
  return done === "1" || done === "2" ? { done } : {};
};

/** A passkey's ID, carried through Confirm it's you to its Remove. */
const kept = (form: URLSearchParams): Record<string, string> => {
  const id = form.get("id");
  return id && /^[\w-]{1,64}$/.test(id) ? { id } : {};
};

/** Confirm it's you, one form per way: it starts the confirmation, then answers its step. */
async function confirm(request: Request, form: URLSearchParams) {
  const change = changeOf(form) ?? "name";
  const way = form.get("way");
  const back = { ...kept(form), ...(way === "password" ? { how: "pw" } : {}) };
  const started = await formPost<ConfirmAnswer>(request, "/api/v1/me/sign-in/confirm/start", {});
  if (!started.ok) return refused(started, change, "confirm", back);
  const answered =
    way === "password"
      ? await formPost<ConfirmAnswer>(request, "/api/v1/me/sign-in/confirm/password", {
          password: (form.get("password") ?? "").slice(0, 1024),
        })
      : await formPost<ConfirmAnswer>(request, "/api/v1/me/sign-in/confirm/totp", {
          code: code(form),
        });
  if (!answered.ok) return refused(answered, change, "confirm", back);
  return afterConfirm(request, change, answered.data, form);
}

/** Where an answer of Confirm it's you leads: its emailed code, or the change itself. */
async function afterConfirm(
  request: Request,
  change: Change,
  answer: ConfirmAnswer,
  form: URLSearchParams,
  walked: "1" | "2" = "1",
) {
  if (answer.step === "email-code")
    return redirectResponse(at({ change, step: "confirm-code", ...kept(form) }));
  if (answer.step !== "confirmed") return redirectResponse(at({ change, error: "unavailable" }));
  // Replacing the authenticator confirms with the current app: the same code opens the new one.
  if (change === "replace") return replaceBegin(request, form);
  if (change === "authenticator") return authenticatorBegin(request);
  if (askFirst.has(change)) {
    const go = await askedNonce(change, kept(form).id);
    return redirectResponse(at({ change, ...(go ? { go } : {}), ...kept(form) }));
  }
  // The steps walked (the password and its code, or one), so the dialog keeps counting them.
  return redirectResponse(at({ change, step: firstStep[change], done: walked, ...kept(form) }));
}

async function confirmCode(request: Request, form: URLSearchParams) {
  const change = changeOf(form) ?? "name";
  if (form.get("resend") === "1") {
    const sent = await formPost(request, "/api/v1/me/sign-in/confirm/resend", {});
    return sent.ok
      ? redirectResponse(at({ change, step: "confirm-code", notice: "code-sent", ...kept(form) }))
      : refused(sent, change, "confirm-code", kept(form));
  }
  const answered = await formPost<ConfirmAnswer>(request, "/api/v1/me/sign-in/confirm/code", {
    code: code(form),
  });
  if (!answered.ok) return refused(answered, change, "confirm-code", kept(form));
  return afterConfirm(request, change, answered.data, form, "2");
}

async function name(request: Request, form: URLSearchParams) {
  const givenName = (form.get("givenName") ?? "").trim().slice(0, 200);
  const familyName = (form.get("familyName") ?? "").trim().slice(0, 200);
  if (!givenName || !familyName)
    return redirectResponse(at({ change: "name", step: "name", error: "names", ...walked(form) }));
  const result = await formPost(request, "/api/v1/me/sign-in/name", { givenName, familyName });
  return result.ok
    ? redirectResponse(`${page}?notice=name-changed`)
    : refused(result, "name", "name", walked(form));
}

async function email(request: Request, form: URLSearchParams) {
  const to = (form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))
    return redirectResponse(
      at({ change: "email", step: "email", error: "email", ...walked(form) }),
    );
  const result = await formPost(request, "/api/v1/me/sign-in/email", { email: to });
  return result.ok
    ? redirectResponse(at({ change: "email", step: "email-code", to, ...walked(form) }))
    : refused(result, "email", "email", { to, ...walked(form) });
}

async function emailConfirm(request: Request, form: URLSearchParams) {
  const to = (form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  if (form.get("resend") === "1") return email(request, form);
  const result = await formPost(request, "/api/v1/me/sign-in/email/confirm", {
    email: to,
    code: code(form),
  });
  return result.ok
    ? redirectResponse(`${page}?notice=email-changed`)
    : refused(result, "email", "email-code", { to, ...walked(form) });
}

async function password(request: Request, form: URLSearchParams) {
  const value = form.get("password") ?? "";
  if (value.length < 12)
    return redirectResponse(
      at({ change: "password", step: "password", error: "weak-password", ...walked(form) }),
    );
  const result = await formPost(request, "/api/v1/me/sign-in/password", {
    password: value.slice(0, 1024),
  });
  return result.ok
    ? redirectResponse(
        `${page}?notice=${form.get("had") === "1" ? "password-changed" : "password-set"}`,
      )
    : refused(result, "password", "password", walked(form));
}

async function authenticatorBegin(request: Request, currentCode?: string) {
  const change = currentCode ? "replace" : "authenticator";
  const result = await formPost<AuthenticatorSetup>(
    request,
    "/api/v1/me/sign-in/authenticator/options",
    currentCode ? { currentCode } : {},
  );
  if (!result.ok) return refused(result, change, currentCode ? "current" : "scan");
  return redirectResponse(at({ change, step: "scan" }), [keepTotp(result.data)]);
}
const replaceBegin = (request: Request, form: URLSearchParams) =>
  authenticatorBegin(request, code(form));

/** Replacing: the current app's code; with an old sign-in it confirms it's you first, too. */
async function replace(request: Request, form: URLSearchParams) {
  if (form.get("confirm") === "1") return confirm(request, form);
  return replaceBegin(request, form);
}

async function authenticator(request: Request, form: URLSearchParams) {
  const change = form.get("change") === "replace" ? "replace" : "authenticator";
  const result = await formPost(request, "/api/v1/me/sign-in/authenticator", { code: code(form) });
  if (!result.ok) return refused(result, change, "scan");
  return redirectResponse(
    `${page}?notice=${change === "replace" ? "authenticator-replaced" : "authenticator-on"}`,
    [keepTotp(null)],
  );
}

async function passkeyRemove(request: Request, form: URLSearchParams) {
  const result = await formPost(request, "/api/v1/me/sign-in/passkeys/remove", {
    id: kept(form).id ?? "",
  });
  if (result.ok) return redirectResponse(`${page}?notice=passkey-removed`, [await keepAsked(null)]);
  return refused(result, "passkey-remove", "remove", kept(form));
}

/** Why leaving was refused, by the card's error names: owned hubs to hand over, the admin's grant. */
const leaveError: Record<string, string> = {
  hand_over_required: "hand-over",
  forbidden: "forbidden",
};

/**
 * Leave Ntumie: signed out at once, the deletion in 30 days; the page after says when, and that
 * signing in before then cancels it.
 */
async function leave(request: Request) {
  const result = await formPost<{ deletionOn: string }>(request, "/api/v1/me/leave", {}, true);
  if (result.ok)
    return redirectResponse(`/left?${new URLSearchParams({ on: result.data.deletionOn })}`, [
      ...(result.setCookies ?? []),
      ...(await endSettingsFlows()),
      lastAccountCookie(null),
      await pendingActionCookie(null),
    ]);
  if (result.code === "unauthorized")
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent("/settings/leave")}`);
  if (result.code === "confirm_required")
    return redirectResponse(at({ change: "leave", step: "confirm" }), [
      await keepAsked({ change: "leave" }),
    ]);
  return redirectResponse(
    `/settings/leave?error=${leaveError[result.code] ?? errorOf(result.code)}`,
  );
}

/**
 * The steps the page's script sends for a passkey (JSON in, JSON out): the device's part sits
 * between each pair. A credential travels as its JSON text in the form's `credential`.
 */
const passkeyPaths: Record<string, `/api/v1/me/${string}`> = {
  "settings-passkey-options": "/api/v1/me/sign-in/passkeys/options",
  "settings-passkey-add": "/api/v1/me/sign-in/passkeys",
  "settings-authenticator-off": "/api/v1/me/sign-in/authenticator/remove",
};
async function passkeyStep(action: string, request: Request, form: URLSearchParams) {
  let credential: unknown;
  try {
    credential = form.has("credential") ? JSON.parse(form.get("credential") ?? "") : undefined;
  } catch {
    return formReply({ ok: false, code: "bad_request", status: 400 });
  }
  const body = {
    ...(credential && typeof credential === "object" ? { credential } : {}),
    ...(form.has("name") ? { name: (form.get("name") ?? "").slice(0, 100) } : {}),
  };
  return formReply(await formPost(request, passkeyPaths[action], body));
}

const handlers: Record<string, (request: Request, form: URLSearchParams) => Promise<Response>> = {
  "settings-confirm": confirm,
  "settings-confirm-code": confirmCode,
  "settings-name": name,
  "settings-email": email,
  "settings-email-confirm": emailConfirm,
  "settings-password": password,
  "settings-authenticator-begin": (request) => authenticatorBegin(request),
  "settings-authenticator-replace": replace,
  "settings-authenticator": authenticator,
  "settings-passkey-remove": passkeyRemove,
  "settings-leave": (request) => leave(request),
  "settings-cancel-deletion": (request) => cancelDeletion(request),
};

/** Cancel deletion: someone who chose to leave keeps their account, back as it was. */
async function cancelDeletion(request: Request) {
  const result = await formPost(request, "/api/v1/auth/deletion/cancel", {});
  if (result.ok) return redirectResponse("/home?notice=deletion-cancelled");
  return redirectResponse(`/sign-in?returnTo=${encodeURIComponent("/settings/leave")}`);
}

export async function settingsForm(action: string, request: Request, form: URLSearchParams) {
  if (Object.hasOwn(passkeyPaths, action)) return passkeyStep(action, request, form);
  const handler = handlers[action];
  return handler ? handler(request, form) : null;
}
