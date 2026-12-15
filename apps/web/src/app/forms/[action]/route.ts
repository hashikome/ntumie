import { randomUUID } from "node:crypto";
import { webServerConfig } from "@ntumie/config/web-server";
import type {
  CaptureLink,
  CreateCommentRequest,
  CreatedShareEntry,
  InvitationAcceptance,
  OperationCommand,
  Profile,
  SendSignInCodeRequest,
  UpdateCommentRequest,
  UpdateProfileRequest,
  VerifySignInCodeRequest,
} from "@ntumie/types";
import {
  accountActions,
  interestFeatures,
  linkHostProblem,
  maxNoteLength,
  operationActions,
  operationReasons,
  signInCodePurposes,
} from "@ntumie/types";
import {
  accessAddForm,
  accessRoleForm,
  accessVisibilityForm,
  collectionInviteOpenForm,
  collectionInviteResumeForm,
  hubInviteResumeForm,
  hubTransferResumeForm,
  inviteToken,
  linkResetForm,
  openInvitation,
  waitingOpenInvite,
} from "../../../lib/access-forms";
import { auditContinuation, auditQuery } from "../../../lib/audit-query";
import type { CaptureDraft } from "../../../lib/capture-draft";
import { draftCookie, draftRoom, readDraft, saveDraft } from "../../../lib/capture-server";
import { clearCommentDraft, keepCommentDraft } from "../../../lib/comment-draft";
import { completeSignIn } from "../../../lib/complete-sign-in";
import { serverCookie } from "../../../lib/cookies";
import { resourceSameTabCookie } from "../../../lib/device-preferences";
import { collectionEditForm, collectionExportForm } from "../../../lib/edit-forms";
import { formNavigationResponse } from "../../../lib/form-navigation";
import {
  accountFlowCookie,
  flowCookie,
  formData,
  formPost,
  invitationCookie,
  readAccountFlow,
  readFlow,
  readInvitationFlow,
  redirectResponse,
  sealFlow,
  sealInvitationFlow,
} from "../../../lib/form-server";
import {
  type ApiPath,
  safeDocumentReturn,
  safeReturn,
  sessionCookie,
  withQuery,
} from "../../../lib/http";
import {
  currentHubForm,
  hubPeopleForm,
  hubProfileForm,
  hubStartForm,
  hubStateForm,
} from "../../../lib/hub-forms";
import { importForm } from "../../../lib/import-forms";
import { sealSearch } from "../../../lib/manage-search";
import {
  accountFingerprint,
  lastAccountCookie,
  type PendingAction,
  pendingActionCookie,
  readLastAccount,
  readPendingAction,
} from "../../../lib/pending-action";
import { visibilityFrom } from "../../../lib/read-settings";
import { securityForm } from "../../../lib/security-forms";
import { serverRead } from "../../../lib/server-api";
import { readOwnProfile, readSession } from "../../../lib/session";
import { resendTiming } from "../../../lib/sign-in-flow";
import { looksLikeEmail, maxSupportMessage, supportSentCookie } from "../../../lib/support";
import { appearanceCookie } from "../../../lib/theme";
import { calendarDate, dayBoundary, validZone } from "../../../lib/time";
import {
  captureUrl,
  isDraftPath,
  isUuid,
  parseTags,
  publicHref,
  withScheme,
} from "../../../lib/validation";
import type { VerificationPurpose } from "../../../lib/verification";

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  return formNavigationResponse(request, await handlePost(request, context), action);
}
async function handlePost(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  let form: URLSearchParams;
  try {
    form = await formData(request, action);
  } catch {
    return new Response("Unable to submit this form. Return to the page and try again.", {
      status: 403,
    });
  }
  const importResponse = await importForm(action, request, form);
  if (importResponse) return importResponse;
  const securityResponse = await securityForm(action, request, form);
  if (securityResponse) return securityResponse;
  const handler = formHandlers[action] ?? (action.startsWith("comment-") ? commentForm : undefined);
  return handler ? handler(request, form, action) : new Response("Not found", { status: 404 });
}

// The notice for a failed API result: the action's own words for particular
// statuses, then "limited" for rate limits and "unavailable" for the rest.
function noticeFor(result: { status?: number }, byStatus: Partial<Record<number, string>> = {}) {
  const own = result.status === undefined ? undefined : byStatus[result.status];
  return own ?? (result.status === 429 ? "limited" : "unavailable");
}

// An operations page to come back to, keeping only its own query (filters,
// search, page); anything else falls back to the action's own page.
function opsReturn(value: string | null, fallback: string) {
  const path = safeReturn(value);
  const parsed = new URL(value ?? "", "http://local.invalid");
  if (!path.startsWith("/manage") || parsed.pathname !== path) return fallback;
  const query = new URLSearchParams();
  for (const key of ["s", "cursor", "action", "from", "to"]) {
    const v = parsed.searchParams.get(key);
    if (v) query.set(key, v.slice(0, 254));
  }
  return `${path}${query.size ? `?${query}` : ""}`;
}

// Bind a sensitive action before offering any completed authentication method.
async function confirmFirst(action: PendingAction) {
  const session = await readSession();
  if (!session) return resumeAfterSignIn(action);
  return redirectResponse("/confirm", [
    await pendingActionCookie({ ...action, owner: accountFingerprint(session.email) }),
  ]);
}
// A session that ended mid-action: sign in, then the action continues — but
// only for the same person (see readLastAccount).
async function resumeAfterSignIn(action: PendingAction) {
  const owner = await readLastAccount();
  return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(action.target)}`, [
    owner ? await pendingActionCookie({ ...action, owner }) : await pendingActionCookie(null),
  ]);
}
const commentLabels: Record<string, string> = {
  "comment-post": "post your comment",
  "comment-edit": "save your comment",
  "comment-delete": "delete your comment",
  "comment-hide": "hide that comment",
  "comment-show": "show that comment",
  "comment-accept": "mark that answer",
  "comment-unaccept": "unmark that answer",
  "comment-pin": "pin that comment",
  "comment-unpin": "unpin that comment",
};
const operationLabels: Record<OperationCommand["action"], string> = {
  "account.suspend": "suspend this account",
  "account.deactivate": "deactivate this account",
  "account.delete": "schedule deletion of this account",
  "account.cancel_deletion": "cancel deletion of this account",
  "account.reactivate": "reactivate this account",
  "sessions.revoke": "sign this account out everywhere",
  "collection.hold": "hold this collection",
  "collection.release": "release this collection",
  "collection.restrict_access": "set this collection to Only people with access",
};

// Malformed optional metadata still reaches the API sanitizer and warning response.
function optionalJson(value: string | null): unknown {
  if (value === null) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

async function accountRecoverForm(
  request: Request,
  form: URLSearchParams,
  _action: string,
): Promise<Response> {
  const result = await formPost<{ action: "reactivate" | "cancel_deletion" }>(
    request,
    "/api/v1/auth/account/recovery/confirm",
    { confirm: form.get("confirm") === "yes" },
    true,
  );
  return redirectResponse(
    result.ok
      ? `/account?done=${result.data.action}`
      : `/account?notice=${result.status === 404 ? "expired" : "unavailable"}`,
    result.setCookies ?? [],
  );
}

async function accountCodeForm(
  request: Request,
  form: URLSearchParams,
  action: string,
): Promise<Response> {
  const flow = action === "account-confirm" ? await readAccountFlow() : null;
  if (
    action === "account-confirm" &&
    (!flow || form.get("accountFlowId") !== flow.id || form.get("accountAction") !== flow.action)
  )
    return redirectResponse("/account?notice=expired");
  const selected =
    flow?.action ?? accountActions.find((value) => value === form.get("accountAction"));
  if (!selected || (action === "account-confirm" && !flow))
    return redirectResponse("/account?notice=expired");
  const email = flow?.email ?? form.get("email")?.trim().toLowerCase() ?? "";
  const result = await formPost(
    request,
    action === "account-send" ? "/api/v1/auth/account/send" : "/api/v1/auth/account/confirm",
    {
      action: selected,
      email,
      ...(action === "account-confirm"
        ? { code: (form.get("code") ?? "").replace(/[\s-]/g, "") }
        : {}),
    },
    true,
  );
  if (!result.ok)
    return redirectResponse(
      `/account?action=${selected}${flow ? "&step=verify" : ""}&notice=${result.code === "hub_has_people" ? "hub-has-people" : noticeFor(result, { 401: "signin-required", 400: "invalid" })}`,
    );
  if (action === "account-send")
    return redirectResponse(`/account?action=${selected}&step=verify`, [
      accountFlowCookie(selected, email),
    ]);
  const expiredSessions = sessionCookie(request.headers.get("cookie") ?? "")
    .split(";")
    .filter(Boolean)
    .map((cookie) => serverCookie(cookie.trim().split("=")[0], "", 0));
  return redirectResponse(`/account?done=${selected}`, [
    serverCookie("account_flow", "", 0),
    lastAccountCookie(null),
    await pendingActionCookie(null),
    ...expiredSessions,
  ]);
}

async function shareForm(
  request: Request,
  form: URLSearchParams,
  action: string,
): Promise<Response> {
  // This is untrusted form input, not a validated ShareRequest/ShareOpenRequest.
  // Preserve optional metadata for the API's forgiving parser and warnings.
  const shareId = form.get("shareId") ?? "";
  if (action === "share-open" && !isUuid(shareId))
    return Response.json({ ok: false, code: "validation_failed" }, { status: 400 });
  const token = form.get("token");
  const query = token ? `?${new URLSearchParams({ k: token })}` : "";
  const target = { kind: form.get("kind"), ...(form.get("id") ? { id: form.get("id") } : {}) };
  const result =
    action === "share-create"
      ? await formPost<CreatedShareEntry>(request, `/api/v1/share${query}`, {
          ...target,
          context: { destination: "copy_link" },
          operationId: form.get("operationId"),
        })
      : await formPost(request, `/api/v1/share/${shareId}/opens${query}`, {
          ...target,
          eventId: form.get("eventId"),
          occurredAt: form.get("occurredAt"),
          attribution: optionalJson(form.get("attribution")),
          context: optionalJson(form.get("context")),
        });
  return Response.json(result, {
    status: result.ok ? (result.status ?? 200) : result.status || 503,
    headers: { "Cache-Control": "private, no-store" },
  });
}

// Remove a saved collection (the owner's Saved tab).
async function collectionUnsaveForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("id");
  const back = new URL(safeDocumentReturn(form.get("returnTo")), "http://local.invalid");
  if (!isUuid(id)) return redirectResponse(back.pathname + back.search);
  const result = await formPost(request, `/api/v1/collections/${id}/save`, {}, false, "DELETE");
  if (result.ok || result.status === 404) back.searchParams.set("notice", "save-removed");
  else back.searchParams.set("notice", noticeFor(result));
  return redirectResponse(back.pathname + back.search);
}

// Save or unsave a collection from its reader (the bookmark in its toolbar).
async function collectionSaveForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("id");
  const back = new URL(safeReturn(form.get("returnTo")), "http://local.invalid");
  if (!isUuid(id)) return redirectResponse(back.pathname + back.search);
  const remove = form.get("saved") === "true";
  // A link reader saves with the collection's key, carried in the reader's own address.
  const key = back.searchParams.get("k");
  const result = await formPost(
    request,
    `/api/v1/collections/${id}/save${key && !remove ? `?${new URLSearchParams({ k: key })}` : ""}`,
    {},
    false,
    remove ? "DELETE" : "POST",
  );
  if (!result.ok && result.status === 401)
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(back.pathname + back.search)}`);
  if (!result.ok) back.searchParams.set("notice", noticeFor(result));
  return redirectResponse(back.pathname + back.search);
}

// Fake doors: record the use of a designed feature that is on the way, then
// return; `notice` asks the page to say so (a tab says it in its panel).
async function interestForm(request: Request, form: URLSearchParams): Promise<Response> {
  const feature = interestFeatures.find((key) => key === form.get("feature"));
  const target = new URL(safeDocumentReturn(form.get("returnTo")), "http://local.invalid");
  if (feature) {
    await formPost(request, "/api/v1/interest", { feature });
    if (form.get("notice") === "1") target.searchParams.set("notice", `soon-${feature}`);
  }
  return redirectResponse(target.pathname + target.search);
}

// Contact support: the message goes to the support inbox; signed in, the account's address is the
// one to reply to. Sent, the page says where the reply goes (from a short-lived cookie, never the address).
async function supportContactForm(request: Request, form: URLSearchParams): Promise<Response> {
  const session = Boolean(await readSession());
  const email = (form.get("email") ?? "").trim().slice(0, 254);
  const message = (form.get("message") ?? "").trim().slice(0, maxSupportMessage);
  const back = (error: string) => redirectResponse(`/help/contact?error=${error}`);
  if (!session && !email) return back("email-missing");
  if (!session && !looksLikeEmail(email)) return back("email-invalid");
  if (!message) return back("message");
  const result = await formPost(request, "/api/v1/support", {
    ...(session ? {} : { email }),
    message,
  });
  if (!result.ok)
    return back(
      result.code === "support_limit"
        ? "busy"
        : result.status === 429
          ? "limited"
          : result.status === 400 && !session
            ? "email-invalid"
            : "unavailable",
    );
  return redirectResponse(
    "/help/contact?sent=1",
    session ? [] : [serverCookie(supportSentCookie, encodeURIComponent(email.toLowerCase()), 600)],
  );
}

// Signed out, Post's popup "Sign in" keeps the comment on the server (15 minutes) and goes to sign-in;
// back on the collection, it's in the box again for them to post. Never posted for them.
async function commentDraftForm(_request: Request, form: URLSearchParams): Promise<Response> {
  const returnTo = safeReturn(form.get("returnTo"));
  const id = form.get("id") ?? "";
  const body = (form.get("body") ?? "").trim().slice(0, 2000);
  const back = `${withQuery(returnTo, "compose=comment")}#comment-composer`;
  const signIn = `/sign-in?${new URLSearchParams({ returnTo: back })}`;
  if (!isUuid(id) || !body) return redirectResponse(signIn);
  try {
    const cookie = await keepCommentDraft({
      collectionId: id,
      body,
      refs: form
        .getAll("ref")
        .filter((ref) => /^(section|item):/.test(ref) && isUuid(ref.split(":")[1])),
    });
    return redirectResponse(signIn, [cookie]);
  } catch {
    return redirectResponse(signIn);
  }
}

// Send feedback, from the public footer: the words and, signed out, an address if they'd like a reply.
// Back on the page it was sent from, a toast says thanks (or that it couldn't go).
async function feedbackForm(request: Request, form: URLSearchParams): Promise<Response> {
  const back = new URL(safeDocumentReturn(form.get("returnTo")), "http://local.invalid");
  const message = (form.get("message") ?? "").trim().slice(0, maxSupportMessage);
  const email = (form.get("email") ?? "").trim().slice(0, 254);
  const sent =
    Boolean(message) &&
    (!email || looksLikeEmail(email)) &&
    (
      await formPost(request, "/api/v1/support", {
        kind: "feedback",
        message,
        ...(email ? { email } : {}),
      })
    ).ok;
  back.searchParams.set("notice", sent ? "feedback-sent" : "feedback-failed");
  return redirectResponse(back.pathname + back.search);
}

// Start a collection: a name, one first link (with an optional note) and who
// can see it. Signed in, it is created straight away; otherwise the draft
// waits at /start/<id> while the person confirms their email.
async function startCollectionForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("draftId") ?? "";
  if (!isUuid(id)) return redirectResponse("/start?notice=invalid");
  const previous = await readDraft(id);
  const back = (notice: string) =>
    redirectResponse(`${previous ? `/start/${id}` : "/start"}?notice=${notice}`);
  const url = captureUrl((form.get("url") ?? "").trim());
  if (!url) return back("link-invalid");
  if (!publicHref(url, webServerConfig().publicOrigin)) return back("link-not-public");
  const note = (form.get("note") ?? "").trim().slice(0, maxNoteLength);
  const collectionTitle = form.get("collectionTitle")?.trim().slice(0, 255) || undefined;
  const visibility = visibilityFrom(form.get("visibility"));
  const link: CaptureLink = { url, ...(note ? { note } : {}) };
  const same =
    previous &&
    JSON.stringify([previous.link, previous.collectionTitle, previous.visibility ?? "public"]) ===
      JSON.stringify([link, collectionTitle, visibility]);
  const draft: CaptureDraft = {
    id,
    link,
    destination: "new",
    ...(collectionTitle ? { collectionTitle } : {}),
    visibility,
    start: true,
    issued: previous?.issued ?? Date.now(),
    operationId: same ? previous.operationId : previous ? randomUUID() : id,
  };
  const room = previous ? [] : await draftRoom();
  if (!sessionCookie(request.headers.get("cookie") ?? "")) {
    const kept = await draftCookie(draft).catch(() => null);
    if (!kept) return back("unavailable");
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(`/start/${id}`)}`, [
      ...room,
      kept,
    ]);
  }
  return saveDraft(request, draft, room);
}

async function captureSaveForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("draftId") ?? "";
  if (!isUuid(id)) return redirectResponse("/capture?notice=invalid");
  const previous = await readDraft(id);
  // Before a draft exists, a refused save keeps the collection the person is
  // on. Addresses never enter navigation strings, so the field checks the
  // address before it is sent.
  const here = form.get("here") ?? "";
  const back = (notice: string) =>
    redirectResponse(
      previous
        ? `/capture/${id}?notice=${notice}`
        : `/capture?${new URLSearchParams({
            notice,
            ...(isUuid(here) ? { collection: here } : {}),
          })}`,
    );
  // One link, its optional comma-separated tags and note (titles are
  // resolved from the page, never typed).
  const url = captureUrl(withScheme((form.get("url") ?? "").trim()));
  if (!url) return back("link-invalid");
  if (!publicHref(url, webServerConfig().publicOrigin))
    return back(
      linkHostProblem(new URL(url).hostname) === "example" ? "link-example" : "link-not-public",
    );
  const destination = form.get("destination") ?? "";
  if (!["first", "new"].includes(destination) && !isUuid(destination))
    return back("choose-destination");
  const fresh = !isUuid(destination);
  const tags = parseTags(form.get("tags") ?? "");
  const note = (form.get("note") ?? "").trim().slice(0, maxNoteLength);
  const link: CaptureLink = {
    url,
    ...(tags.length ? { tags } : {}),
    ...(note ? { note } : {}),
  };
  // Sections belong to the collection they were listed for; a collection
  // changed without JavaScript keeps the old list, so its choice is dropped.
  const listed = !fresh && form.get("sectionsFor") === destination;
  const sectionId = form.get("sectionId") ?? "";
  // A new section, named in the panel, goes after the last one; else a listed section, or above them.
  const newSectionTitle = listed
    ? (form.get("newSectionTitle") ?? "").trim().slice(0, 255) || undefined
    : undefined;
  // A new section chosen in the panel needs its name (without a script the field is optional).
  if (listed && form.get("newSection") === "1" && !newSectionTitle) return back("name-section");
  const section = listed && !newSectionTitle && isUuid(sectionId) ? sectionId : undefined;
  const visibility = visibilityFrom(form.get("visibility"));
  const same =
    previous &&
    JSON.stringify([
      previous.link,
      previous.destination,
      previous.sectionId,
      previous.newSectionTitle,
      previous.visibility ?? "public",
    ]) === JSON.stringify([link, destination, section, newSectionTitle, visibility]);
  const draft: CaptureDraft = {
    id,
    link,
    destination,
    ...(section ? { sectionId: section } : {}),
    ...(newSectionTitle ? { newSectionTitle } : {}),
    visibility,
    issued: previous?.issued ?? Date.now(),
    operationId: same ? previous.operationId : previous ? randomUUID() : id,
  };
  const room = previous ? [] : await draftRoom();
  // No session cookie: sign in first. An expired session is caught by the
  // save's 401, which keeps the draft the same way.
  if (!sessionCookie(request.headers.get("cookie") ?? "")) {
    const kept = await draftCookie(draft).catch(() => null);
    if (!kept) return back("unavailable");
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(`/capture/${id}`)}`, [
      ...room,
      kept,
    ]);
  }
  return saveDraft(request, draft, room);
}

async function commentForm(
  request: Request,
  form: URLSearchParams,
  action: string,
): Promise<Response> {
  // Every comment write returns to its collection ID address at the discussion,
  // keeping a link-only collection's key.
  const returnTo = safeReturn(form.get("returnTo"));
  const token = new URL(returnTo, "http://local.invalid").searchParams.get("k");
  const scoped = token ? `?k=${encodeURIComponent(token)}` : "";
  const back = (notice: string, anchor = "comments", setCookies: string[] = []) =>
    redirectResponse(`${withQuery(returnTo, `notice=${notice}`)}#${anchor}`, setCookies);
  const id = form.get("id") ?? "";
  if (!isUuid(id)) return back("comment-unavailable");
  const body = (form.get("body") ?? "").trim().slice(0, 2000);
  const parentId = form.get("parentId") ?? "";
  const verbs: Record<string, [string, "POST" | "PATCH" | "DELETE", unknown, string]> = {
    "comment-post": [
      `/api/v1/collections/${id}/comments${scoped}`,
      "POST",
      {
        body,
        ...(isUuid(parentId)
          ? { parentId }
          : // A question may point to a section and to a link ("section:<id>", "item:<id>").
            Object.fromEntries(
              form
                .getAll("ref")
                .map((ref) => ref.split(":"))
                .filter(([kind, ref]) => (kind === "section" || kind === "item") && isUuid(ref))
                .map(([kind, ref]) => [kind === "section" ? "sectionId" : "itemId", ref]),
            )),
      } satisfies CreateCommentRequest,
      "comment-posted",
    ],
    "comment-edit": [
      `/api/v1/comments/${id}`,
      "PATCH",
      { body, version: Number(form.get("version")) } satisfies UpdateCommentRequest,
      "comment-saved",
    ],
    "comment-delete": [`/api/v1/comments/${id}`, "DELETE", {}, "comment-deleted"],
    "comment-hide": [`/api/v1/comments/${id}/hide`, "POST", {}, "comment-hidden"],
    "comment-show": [`/api/v1/comments/${id}/show`, "POST", {}, "comment-shown"],
    "comment-accept": [`/api/v1/comments/${id}/accept`, "POST", {}, "comment-answer"],
    "comment-unaccept": [`/api/v1/comments/${id}/unaccept`, "POST", {}, "done"],
    "comment-pin": [`/api/v1/comments/${id}/pin`, "POST", {}, "comment-pinned"],
    "comment-unpin": [`/api/v1/comments/${id}/unpin`, "POST", {}, "done"],
  };
  const verb = verbs[action];
  if (!verb) return back("comment-unavailable");
  if (["comment-post", "comment-edit"].includes(action) && !body) return back("comment-empty");
  const [path, method, payload, success] = verb;
  const result = await formPost<{ id?: string }>(request, path as ApiPath, payload, false, method);
  if (result.ok)
    return back(
      success,
      result.data?.id && action !== "comment-delete" ? `comment-${result.data.id}` : "comments",
      // A comment kept while its writer signed in is posted now: forget it.
      action === "comment-post" ? [await clearCommentDraft()] : [],
    );
  if (result.status === 401)
    return resumeAfterSignIn({
      path: path as ApiPath,
      method,
      body: payload as Record<string, unknown>,
      target: returnTo,
      anchor: "comments",
      success,
      label: commentLabels[action] ?? "update the discussion",
      issued: Date.now(),
    });
  return back(
    result.status === 409
      ? "conflict"
      : result.status === 429
        ? "limited"
        : result.status === 400
          ? "comment-empty"
          : "comment-unavailable",
  );
}

async function notificationsForm(
  request: Request,
  _form: URLSearchParams,
  action: string,
): Promise<Response> {
  const seen = action === "notifications-seen";
  const result = await formPost(request, `/api/v1/notifications/${seen ? "seen" : "clear"}`, {});
  // "Seen" is a background request from the open Notifications page.
  if (seen) return new Response(null, { status: result.ok ? 204 : result.status || 503 });
  return redirectResponse(
    result.ok
      ? "/notifications?notice=cleared"
      : result.status === 401
        ? "/sign-in?returnTo=%2Fnotifications"
        : "/notifications?notice=unavailable",
  );
}

async function devicePreferencesForm(request: Request, form: URLSearchParams): Promise<Response> {
  const values = form.getAll("resourceSameTab");
  if (values.length > 1 || (values.length === 1 && values[0] !== "on"))
    return new Response("Invalid resource preference", { status: 400 });
  const enabled = values[0] === "on";
  const cookie = resourceSameTabCookie(enabled);
  if (request.headers.get("accept")?.includes("application/json"))
    return Response.json(
      { ok: true, data: { resourceSameTab: enabled } },
      { headers: { "Set-Cookie": cookie, "Cache-Control": "private, no-store, max-age=0" } },
    );
  return redirectResponse("/settings?section=device&notice=device-saved", [cookie]);
}

async function themeForm(request: Request, form: URLSearchParams): Promise<Response> {
  if (!(await readSession()))
    return redirectResponse("/sign-in?returnTo=%2Fsettings%3Fsection%3Ddevice");
  const theme = form.get("theme");
  if (theme !== "light" && theme !== "dark" && theme !== "system")
    return new Response("Invalid appearance", { status: 400 });
  const cookie = appearanceCookie(theme);
  if (request.headers.get("accept")?.includes("application/json"))
    return Response.json(
      { ok: true, data: { theme } },
      {
        headers: { "Set-Cookie": cookie, "Cache-Control": "private, no-store, max-age=0" },
      },
    );
  return redirectResponse("/settings?section=device&notice=appearance-saved", [cookie]);
}

async function profileSaveForm(request: Request, form: URLSearchParams): Promise<Response> {
  const json = request.headers.get("accept")?.includes("application/json");
  const settingsPath = "/settings?section=profile";
  const displayName = form.get("displayName")?.trim() ?? "",
    username = form.get("username")?.trim().toLowerCase() ?? "";
  const body = {
    displayName,
    username,
    ...(form.has("timeZone") ? { timeZone: form.get("timeZone") || null } : {}),
  } satisfies UpdateProfileRequest;
  if (
    displayName.length > 255 ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(username) ||
    username.length < 3 ||
    username.length > 20
  )
    return json
      ? Response.json({ ok: false, code: "validation_failed", status: 400 }, { status: 400 })
      : redirectResponse(`${settingsPath}&notice=profile-invalid`);
  const result = await formPost<Profile>(request, "/api/v1/profile", body, false, "PATCH");
  if (json)
    return Response.json(result, {
      status: result.ok ? 200 : result.status || 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (!result.ok && result.status === 401)
    return resumeAfterSignIn({
      path: "/api/v1/profile",
      method: "PATCH",
      body,
      target: settingsPath,
      success: "profile-saved",
      label: "save your profile",
      issued: Date.now(),
    });
  return redirectResponse(
    `${settingsPath}&notice=${result.ok ? "profile-saved" : result.code === "username_unavailable" ? "username-unavailable" : result.code === "username_reserved" || result.code === "username_invalid" ? "username-invalid" : noticeFor(result)}`,
  );
}

// `/invitations/accept`: an invitation into a hub, or a hub's transfer, is accepted at once (signed
// out, after sign-in); the service's own is reviewed first. Try again sends no token: it waits in its
// cookie.
async function invitationOpenForm(request: Request, form: URLSearchParams): Promise<Response> {
  const token = form.has("token") ? inviteToken(form.get("token")) : await waitingOpenInvite();
  if (!token) return redirectResponse("/invitations/accept?notice=invalid");
  return openInvitation(request, token, () =>
    redirectResponse("/invitations/review", [
      invitationCookie(sealInvitationFlow({ token, issued: Date.now() })),
    ]),
  );
}

async function invitationSignOutForm(request: Request, _form: URLSearchParams): Promise<Response> {
  const result = await formPost(request, "/api/v1/auth/sign-out", {}, true);
  return redirectResponse(
    `/invitations/review${result.ok ? "" : "?notice=signout-failed"}`,
    result.ok ? result.setCookies : [],
  );
}

async function invitationResumeForm(request: Request, _form: URLSearchParams): Promise<Response> {
  const flow = await readInvitationFlow();
  if (!flow) return redirectResponse("/invitations/accept");
  const result = await formPost<InvitationAcceptance>(
    request,
    "/api/v1/auth/invitations/resend",
    { token: flow.token },
    true,
  );
  if (!result.ok)
    return redirectResponse(
      `/invitations/review?notice=${noticeFor(result)}`,
      result.setCookies ?? [],
    );
  return redirectResponse("/sign-in/code?notice=sent", [
    ...(result.setCookies ?? []),
    flowCookie(
      sealFlow({
        email: result.data.email,
        returnTo: "/manage",
        invitationToken: flow.token,
        issued: Date.now(),
      }),
    ),
  ]);
}

async function invitationRespondForm(
  request: Request,
  form: URLSearchParams,
  _action: string,
): Promise<Response> {
  const flow = await readInvitationFlow();
  if (!flow) return redirectResponse("/invitations/accept?notice=expired");
  if (!["accept", "decline"].includes(form.get("action") ?? ""))
    return redirectResponse("/invitations/review?notice=invalid");
  const result = await formPost<InvitationAcceptance>(
    request,
    "/api/v1/auth/invitations/accept",
    {
      token: flow.token,
      action: form.get("action"),
      operationId: form.get("operationId"),
      version: Number(form.get("version")),
      ...(form.has("name") ? { name: form.get("name") } : {}),
    },
    true,
  );
  if (!result.ok)
    return redirectResponse(
      `/invitations/review?notice=${result.code === "invitation_session_mismatch" ? "wrong-account" : noticeFor(result, { 400: "invalid", 409: "conflict" })}`,
      result.setCookies ?? [],
    );
  if (result.data.state === "declined")
    return redirectResponse("/invitations/review?notice=declined");
  return redirectResponse("/sign-in/code?notice=invitation-accepted", [
    ...(result.setCookies ?? []),
    flowCookie(
      sealFlow({
        email: result.data.email,
        returnTo: "/manage",
        invitationToken: flow.token,
        issued: Date.now(),
      }),
    ),
  ]);
}

async function confirmCancelForm(
  _request: Request,
  _form: URLSearchParams,
  _action: string,
): Promise<Response> {
  // Drop the waiting action and go back to where it was started.
  const pending = await readPendingAction();
  return redirectResponse(pending?.target ?? "/manage", [
    await pendingActionCookie(null),
    flowCookie("", 0),
  ]);
}

async function confirmSendForm(request: Request, _form: URLSearchParams): Promise<Response> {
  // A signed-in person confirms it's them: the code goes to their own email.
  const [session, pending] = await Promise.all([readSession(), readPendingAction()]);
  if (!session) return redirectResponse("/sign-in?notice=signin");
  if (!pending) return redirectResponse("/manage?notice=expired");
  const result = await formPost(
    request,
    "/api/v1/auth/code/send",
    { email: session.email, purpose: "confirm" } satisfies SendSignInCodeRequest,
    true,
  );
  const flow = {
    email: session.email,
    returnTo: pending.target,
    purpose: "confirm" as const,
    ...resendTiming(null, result, webServerConfig().codeResendSeconds),
  };
  return redirectResponse(
    `/sign-in/code?notice=${result.ok ? "sent" : noticeFor(result)}${!result.ok && result.retryAfter ? `&wait=${Math.min(result.retryAfter, 600)}` : ""}`,
    [flowCookie(sealFlow(flow)), ...(result.setCookies ?? [])],
  );
}

async function codeIssueForm(
  request: Request,
  form: URLSearchParams,
  action: string,
): Promise<Response> {
  const stored = await readFlow();
  const previous =
    action === "code-resend" ||
    (stored &&
      !stored.invitationToken &&
      !stored.googleConnection &&
      stored.email === form.get("email")?.trim().toLowerCase() &&
      stored.returnTo === safeReturn(form.get("returnTo")))
      ? stored
      : null;
  const email = previous?.email ?? form.get("email")?.trim().toLowerCase();
  const returnTo = previous?.returnTo ?? safeReturn(form.get("returnTo"));
  if (!email || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))
    return redirectResponse("/sign-in?notice=invalid");
  // The purpose comes from the situation, not the form: a waiting first link,
  // an interrupted action, or plain sign-in (worded by where it leads).
  const purpose: VerificationPurpose =
    previous?.purpose ??
    (previous?.invitationToken
      ? "invitation"
      : isDraftPath(returnTo)
        ? "first-link"
        : (await readPendingAction())?.target === returnTo
          ? "resume"
          : form.get("purpose") === "continue"
            ? "continue"
            : "sign-in");
  const result = await formPost(
    request,
    previous?.invitationToken ? "/api/v1/auth/invitations/resend" : "/api/v1/auth/code/send",
    previous?.invitationToken
      ? { token: previous.invitationToken }
      : ({
          email,
          ...(previous?.googleConnection ? { googleConnection: true } : {}),
          purpose: signInCodePurposes.find((value) => value === purpose),
        } satisfies SendSignInCodeRequest),
    true,
  );
  // Cooldowns do not change the flow's actual issuance or extend its lifetime.
  const flow = {
    email,
    returnTo,
    purpose,
    intent: previous?.intent,
    ...(previous?.googleConnection ? { googleConnection: true } : {}),
    ...resendTiming(previous, result, webServerConfig().codeResendSeconds),
    ...(previous?.invitationToken ? { invitationToken: previous.invitationToken } : {}),
  };
  return redirectResponse(
    `/sign-in/code?notice=${result.ok ? (previous ? "resent" : "sent") : noticeFor(result)}${!result.ok && result.retryAfter ? `&wait=${Math.min(result.retryAfter, 600)}` : ""}`,
    [flowCookie(sealFlow(flow), isDraftPath(returnTo) ? 1800 : 600), ...(result.setCookies ?? [])],
  );
}

async function codeVerifyForm(request: Request, form: URLSearchParams): Promise<Response> {
  const flow = await readFlow();
  if (!flow) return redirectResponse("/sign-in?notice=expired");
  // Pasted codes often carry spaces, dashes or invisible characters; only
  // digits count.
  const code = (form.get("code") ?? "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(code)) return redirectResponse("/sign-in/code?notice=code-invalid");
  const result = await formPost(
    request,
    flow.invitationToken ? "/api/v1/auth/invitations/verify" : "/api/v1/auth/code/verify",
    flow.invitationToken
      ? { token: flow.invitationToken, code }
      : ({
          email: flow.email,
          code,
          createAccount: flow.purpose === "first-link",
        } satisfies VerifySignInCodeRequest),
    true,
  );
  if (!result.ok)
    return redirectResponse(
      `/sign-in/code?notice=${result.status === 429 ? "limited" : result.status >= 500 || !result.status ? "unavailable" : "code-invalid"}${result.retryAfter ? `&wait=${Math.min(result.retryAfter, 600)}` : ""}`,
    );
  if ((result.data as { registrationRequired?: boolean })?.registrationRequired)
    return redirectResponse("/sign-up/confirm?method=email", result.setCookies ?? []);
  if ((result.data as { accountRecovery?: boolean })?.accountRecovery)
    return redirectResponse("/account", result.setCookies ?? []);
  if ((result.data as { twoFactorRedirect?: boolean })?.twoFactorRedirect)
    return redirectResponse("/sign-in/factor", result.setCookies ?? []);
  return completeSignIn(request, flow, result);
}

async function signOutForm(request: Request, _form: URLSearchParams): Promise<Response> {
  const result = await formPost(request, "/api/v1/auth/sign-out", {}, true);
  return result.ok
    ? redirectResponse("/?notice=signed-out", [
        ...(result.setCookies ?? []),
        lastAccountCookie(null),
        await pendingActionCookie(null),
      ])
    : redirectResponse("/sign-in?notice=signout-failed");
}

async function manageSearchForm(_request: Request, form: URLSearchParams): Promise<Response> {
  if (form.get("page") === "audit") {
    const query = Object.fromEntries(form);
    // Days are the reader's: their saved time zone, else the browser's, else UTC.
    const zone = (await readOwnProfile())?.timeZone ?? validZone(form.get("zone")) ?? "UTC";
    const range = ["today", "7", "30", "custom"].find((value) => value === form.get("range"));
    for (const key of ["from", "to", "fromInstant", "toInstant"]) delete query[key];
    if (range === "custom") {
      // Native forms cannot recompute hidden instants as dates are edited.
      for (const key of ["from", "to"]) {
        const day = form.get(key);
        if (!day) continue;
        const instant = dayBoundary(day, key === "to", zone);
        if (!instant) return redirectResponse("/manage/audit?notice=filters-unavailable");
        query[key] = instant;
      }
    } else if (range) {
      // Today, or the last 7 or 30 days counting today.
      const days = range === "today" ? 1 : Number(range);
      const today = Date.parse(`${calendarDate(new Date().toISOString(), zone)}T12:00:00Z`);
      const first = new Date(today - (days - 1) * 86_400_000).toISOString().slice(0, 10);
      query.from = dayBoundary(first, false, zone);
    }
    const { filters } = auditQuery(query);
    filters.delete("cursor");
    const result = await serverRead<unknown[]>(`/api/v1/manage/audit?${filters}`);
    if (!result.ok) {
      if (result.status === 401) return redirectResponse("/sign-in?returnTo=%2Fmanage%2Faudit");
      return redirectResponse("/manage/audit?notice=filters-unavailable");
    }
    const next = auditContinuation(result.meta);
    if (range) next.set("range", range);
    return redirectResponse(`/manage/audit?${next}`);
  }
  // Account searches may include email; keep them sealed in the page URL.
  const query = new URLSearchParams();
  const text = (form.get("q") ?? "").trim().slice(0, 254);
  if (text) query.set("s", sealSearch(text));
  return redirectResponse(`/manage/accounts${query.size ? `?${query}` : ""}`);
}

async function operatorInvitationForm(
  request: Request,
  form: URLSearchParams,
  action: string,
): Promise<Response> {
  const id = form.get("id"),
    verb = form.get("action"),
    operationId = form.get("operationId");
  if (
    !isUuid(operationId ?? "") ||
    (action === "invitation-action" &&
      (!isUuid(id ?? "") || !["resend", "cancel", "revoke"].includes(verb ?? "")))
  )
    return redirectResponse(`/manage/${verb === "revoke" ? "team" : "invitations"}?notice=invalid`);
  // Actions return to the page they were taken from (a table row or detail).
  const target = opsReturn(
    form.get("returnTo"),
    verb === "revoke" ? "/manage/team" : "/manage/invitations",
  );
  const path =
    action === "invitation-create"
      ? "/api/v1/operations/operator-invitations"
      : verb === "revoke"
        ? (`/api/v1/operations/operators/${id}/revoke` as const)
        : (`/api/v1/operations/operator-invitations/${id}` as const);
  const body =
    action === "invitation-create"
      ? { email: form.get("email"), operationId }
      : {
          operationId,
          version: Number(form.get("version")),
          ...(verb === "revoke" ? {} : { action: verb }),
        };
  const teamLabel =
    action === "invitation-create"
      ? "invite this operator"
      : verb === "resend"
        ? "resend this invitation"
        : verb === "cancel"
          ? "revoke this invitation"
          : "remove this operator";
  const result = await formPost(request, path, body);
  if (!result.ok && result.code === "recent_auth_required")
    return confirmFirst({ path, body, target, label: teamLabel, issued: Date.now() });
  if (!result.ok && result.status === 401)
    return resumeAfterSignIn({ path, body, target, label: teamLabel, issued: Date.now() });
  return redirectResponse(
    withQuery(
      target,
      `notice=${result.ok ? "done" : noticeFor(result, { 409: "conflict", 403: "forbidden", 400: "invalid" })}`,
    ),
  );
}

async function operationForm(
  request: Request,
  form: URLSearchParams,
  _action: string,
): Promise<Response> {
  const selectedAction = operationActions.find((value) => value === form.get("action"));
  const reason = operationReasons.find((value) => value === form.get("reason"));
  const targetId = form.get("targetId") ?? "";
  const operationId = form.get("operationId") ?? "";
  if (!selectedAction || !reason || !isUuid(targetId) || !isUuid(operationId))
    return redirectResponse("/manage?notice=invalid");
  const command = {
    action: selectedAction,
    targetId,
    reason,
    version: Number(form.get("version")),
    operationId,
  } satisfies OperationCommand;
  const target = opsReturn(
    form.get("returnTo"),
    `/manage/${command.action.startsWith("collection.") ? "collections" : "accounts"}/${command.targetId}`,
  );
  const result = await formPost(request, "/api/v1/operations/commands", command);
  if (!result.ok && result.code === "recent_auth_required")
    return confirmFirst({
      path: "/api/v1/operations/commands",
      body: command,
      target,
      label: operationLabels[command.action],
      issued: Date.now(),
    });
  if (!result.ok && result.status === 401)
    return resumeAfterSignIn({
      path: "/api/v1/operations/commands",
      body: command,
      target,
      label: operationLabels[command.action],
      issued: Date.now(),
    });
  return redirectResponse(
    withQuery(
      target,
      `notice=${result.ok ? "done" : noticeFor(result, { 409: "conflict", 403: "forbidden" })}`,
    ),
  );
}

// One handler per form action. Comment actions share one handler by prefix.
type FormHandler = (request: Request, form: URLSearchParams, action: string) => Promise<Response>;
const formHandlers: Record<string, FormHandler> = {
  "account-recover": accountRecoverForm,
  "account-send": accountCodeForm,
  "account-confirm": accountCodeForm,
  "share-create": shareForm,
  "share-open": shareForm,
  "collection-save": collectionSaveForm,
  "collection-unsave": collectionUnsaveForm,
  interest: interestForm,
  "support-contact": supportContactForm,
  feedback: feedbackForm,
  "comment-draft": commentDraftForm,
  "start-collection": startCollectionForm,
  "capture-save": captureSaveForm,
  "notifications-seen": notificationsForm,
  "notifications-clear": notificationsForm,
  "device-preferences": devicePreferencesForm,
  theme: themeForm,
  "profile-save": profileSaveForm,
  "invitation-open": invitationOpenForm,
  "invitation-sign-out": invitationSignOutForm,
  "invitation-resume": invitationResumeForm,
  "invitation-respond": invitationRespondForm,
  "confirm-cancel": confirmCancelForm,
  "confirm-send": confirmSendForm,
  "code-send": codeIssueForm,
  "code-resend": codeIssueForm,
  "code-verify": codeVerifyForm,
  "sign-out": signOutForm,
  "manage-search": manageSearchForm,
  "invitation-create": operatorInvitationForm,
  "invitation-action": operatorInvitationForm,
  operation: operationForm,
  "access-add": accessAddForm,
  "access-role": accessRoleForm,
  "access-visibility": accessVisibilityForm,
  "link-reset": linkResetForm,
  "collection-invite-open": collectionInviteOpenForm,
  "collection-invite-resume": collectionInviteResumeForm,
  "collection-edit": collectionEditForm,
  "collection-export": collectionExportForm,
  "current-hub": currentHubForm,
  "hub-start": hubStartForm,
  "hub-profile": hubProfileForm,
  "hub-people": hubPeopleForm,
  "hub-state": hubStateForm,
  "hub-invite-resume": hubInviteResumeForm,
  "hub-transfer-resume": hubTransferResumeForm,
};
