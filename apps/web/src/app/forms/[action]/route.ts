import { randomUUID } from "node:crypto";
import { webServerConfig } from "@ntumie/config/web-server";
import type {
  CaptureLink,
  CreateCommentRequest,
  CreatedShareEntry,
  IdentityCheckRequest,
  IdentityCheckResult,
  OperationCommand,
  Profile,
  ProfilePictureRequest,
  UpdateCommentRequest,
  UpdateProfileRequest,
} from "@ntumie/types";
import {
  type CreateReportRequest,
  interestFeatures,
  linkHostProblem,
  maxNoteLength,
  maxReasonLength,
  maxReportDetails,
  type NotificationSettingsUpdate,
  notificationSwitches,
  operationActions,
  type ReportResult,
  reportReasons,
} from "@ntumie/types";
import {
  accessAddForm,
  accessRoleForm,
  accessVisibilityForm,
  collectionInviteOpenForm,
  collectionInviteResumeForm,
  inviteToken,
  linkResetForm,
} from "../../../lib/access-forms";
import { auditContinuation, auditQuery } from "../../../lib/audit-query";
import type { CaptureDraft } from "../../../lib/capture-draft";
import { draftCookie, draftRoom, readDraft, saveDraft } from "../../../lib/capture-server";
import { clearCommentDraft, keepCommentDraft } from "../../../lib/comment-draft";
import { confirmForm } from "../../../lib/confirm-forms";
import { serverCookie } from "../../../lib/cookies";
import { resourceSameTabCookie } from "../../../lib/device-preferences";
import { collectionEditForm } from "../../../lib/edit-forms";
import { collectionExportForm, dataExportForm, hubExportForm } from "../../../lib/export-forms";
import { formNavigationResponse } from "../../../lib/form-navigation";
import { formData, formPost, redirectResponse } from "../../../lib/form-server";
import {
  type ApiPath,
  formReply,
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
import { acceptInvitation, openInvitation, waitingInvitation } from "../../../lib/invitation-forms";
import { invitationCard } from "../../../lib/invitation-path";
import { sealSearch } from "../../../lib/manage-search";
import {
  lastAccountCookie,
  type PendingAction,
  pendingActionCookie,
  readLastAccount,
} from "../../../lib/pending-action";
import { visibilityFrom } from "../../../lib/read-settings";
import { serverRead } from "../../../lib/server-api";
import { readOwnProfile, readSession } from "../../../lib/session";
import { endSettingsFlows, settingsForm } from "../../../lib/settings-forms";
import { signInForm } from "../../../lib/sign-in-forms";
import { looksLikeEmail, maxSupportMessage, supportSentCookie } from "../../../lib/support";
import { appearanceCookie } from "../../../lib/theme";
import { calendarDate, dayBoundary, validZone } from "../../../lib/time";
import { captureUrl, isUuid, parseTags, publicHref, withScheme } from "../../../lib/validation";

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
  const signInResponse = await signInForm(action, request, form);
  if (signInResponse) return signInResponse;
  const settingsResponse = await settingsForm(action, request, form);
  if (settingsResponse) return settingsResponse;
  const confirmResponse = await confirmForm(action, request, form);
  if (confirmResponse) return confirmResponse;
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
  "sessions.revoke": "sign this account out of Ntumie",
  "account.suspend": "suspend this account",
  "account.unsuspend": "lift this account's suspension",
  "account.deactivate": "deactivate this account",
  "account.reactivate": "reactivate this account",
  "collection.hold": "hold this collection",
  "collection.release": "release this collection",
  "hub.hold": "hold this hub",
  "hub.release": "release this hub",
  "hub.hand_over": "hand this hub over",
  "hub.close": "close this hub",
  "hub.reopen": "reopen this hub",
  "report.dismiss": "dismiss these reports",
  "report.pass_manager": "pass these reports to a manager",
  "report.pass_admin": "pass these reports to an admin",
  "comment.hide": "hide that comment",
};

// What each action says once done.
const operationNotices: Record<OperationCommand["action"], string> = {
  "sessions.revoke": "account-signed-out",
  "account.suspend": "account-suspended",
  "account.unsuspend": "account-unsuspended",
  "account.deactivate": "account-deactivated",
  "account.reactivate": "account-reactivated",
  "collection.hold": "hold-placed",
  "collection.release": "hold-released",
  "hub.hold": "hub-held",
  "hub.release": "hub-released",
  "hub.hand_over": "hub-handed",
  "hub.close": "hub-closed",
  "hub.reopen": "hub-reopened",
  "report.dismiss": "reports-dismissed",
  "report.pass_manager": "reports-passed-manager",
  "report.pass_admin": "reports-passed-admin",
  "comment.hide": "comment-hidden-team",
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
          context: { destination: form.get("destination") },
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

// A reader's view of a collection, or click on one of its links, for its hub's Analytics. The
// link key goes to the API as `k` and is never kept.
async function readingForm(
  request: Request,
  form: URLSearchParams,
  action: string,
): Promise<Response> {
  const id = form.get("id");
  if (!isUuid(id)) return Response.json({ ok: false, code: "validation_failed" }, { status: 400 });
  const token = form.get("token");
  const query = token ? `?${new URLSearchParams({ k: token })}` : "";
  const result =
    action === "collection-view"
      ? await formPost(request, `/api/v1/collections/${id}/views${query}`, {
          eventId: form.get("eventId"),
          source: form.get("source"),
        })
      : await formPost(request, `/api/v1/resources/${id}/clicks${query}`, {
          eventId: form.get("eventId"),
        });
  return Response.json(result, {
    status: result.ok ? 200 : result.status || 503,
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
  const path =
    `/api/v1/collections/${id}/save${key && !remove ? `?${new URLSearchParams({ k: key })}` : ""}` as const;
  const result = await formPost(request, path, {}, false, remove ? "DELETE" : "POST");
  const target = back.pathname + back.search;
  // Signed out, Save signs in first and then saves (Discover's cards, the reader).
  if (!result.ok && result.status === 401)
    return redirectResponse(
      `/sign-in?returnTo=${encodeURIComponent(target)}`,
      remove
        ? []
        : [
            await pendingActionCookie({
              path,
              method: "POST",
              body: {},
              target,
              // "Sign in to save Starting a kitchen garden." (prototype); the title is the reader's own.
              label: `save ${form.get("title")?.trim().slice(0, 200) || "this collection"}`,
              success: "saved",
              anyone: true,
              issued: Date.now(),
            }),
          ],
    );
  back.searchParams.set(
    "notice",
    result.ok ? (remove ? "save-removed" : "saved") : noticeFor(result),
  );
  return redirectResponse(back.pathname + back.search);
}

// Subscribe and Unsubscribe (a hub's page, Discover's cards) and the bell (Your home ›
// Subscriptions). Signed out, Subscribe signs in first and then subscribes.
async function hubSubscribeForm(request: Request, form: URLSearchParams): Promise<Response> {
  const hubId = form.get("hubId");
  const back = new URL(safeReturn(form.get("returnTo")), "http://local.invalid");
  const target = back.pathname + back.search;
  if (!isUuid(hubId)) return redirectResponse(target);
  const op = form.get("op");
  const path = `/api/v1/hubs/${hubId}/subscription` as const;
  const [method, body, notice] =
    op === "unsubscribe"
      ? (["DELETE", {}, "unsubscribed"] as const)
      : op === "mute" || op === "unmute"
        ? (["PATCH", { muted: op === "mute" }, op === "mute" ? "muted" : "unmuted"] as const)
        : (["PUT", {}, "subscribed"] as const);
  const result = await formPost(request, path, body, false, method);
  if (!result.ok && result.status === 401)
    return redirectResponse(
      `/sign-in?returnTo=${encodeURIComponent(target)}`,
      method === "PUT"
        ? [
            await pendingActionCookie({
              path,
              method,
              body: {},
              target,
              label: "subscribe to this hub",
              success: "subscribed",
              anyone: true,
              issued: Date.now(),
            }),
          ]
        : [],
    );
  back.searchParams.set(
    "notice",
    result.ok
      ? notice
      : result.code === "subscribe_limit"
        ? "subscribe-limit"
        : noticeFor(result, { 403: "forbidden" }),
  );
  return redirectResponse(back.pathname + back.search);
}

// Access' Subscribers and Blocked (the hub's owner and managers): Remove and Block on a
// subscriber's row, Unblock on a blocked one.
async function hubSubscriberForm(request: Request, form: URLSearchParams): Promise<Response> {
  const hubId = form.get("hubId");
  const userId = form.get("userId");
  const back = new URL(safeReturn(form.get("returnTo")), "http://local.invalid");
  if (!isUuid(hubId) || !isUuid(userId)) return redirectResponse(back.pathname);
  const op = form.get("op");
  const [path, method, notice] =
    op === "block"
      ? ([`/api/v1/hubs/${hubId}/blocks/${userId}`, "PUT", "subscriber-blocked"] as const)
      : op === "unblock"
        ? ([`/api/v1/hubs/${hubId}/blocks/${userId}`, "DELETE", "unblocked"] as const)
        : ([
            `/api/v1/hubs/${hubId}/subscribers/${userId}`,
            "DELETE",
            "subscriber-removed",
          ] as const);
  const result = await formPost(request, path, {}, false, method);
  back.searchParams.set("notice", result.ok ? notice : noticeFor(result));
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

// "Seen" is a background request from the open Notifications page: it resets the badge.
async function notificationsSeenForm(request: Request): Promise<Response> {
  const result = await formPost(request, "/api/v1/notifications/seen", {});
  return new Response(null, { status: result.ok ? 204 : result.status || 503 });
}

// Settings › Notifications: one form per card. The kinds card posts the groups left on; the hubs
// card names every hub it lists and the ones left on. A switch saves as it changes (JSON); without
// a script, Save posts the card and comes back.
async function notificationSettingsForm(
  request: Request,
  form: URLSearchParams,
): Promise<Response> {
  const on = new Set(form.getAll("on"));
  const body: NotificationSettingsUpdate =
    form.get("card") === "hubs"
      ? {
          hubs: form
            .getAll("hub")
            .filter(isUuid)
            .slice(0, 500)
            .map((hubId) => ({ hubId, muted: !on.has(hubId) })),
        }
      : {
          off: notificationSwitches.filter((group) => form.has(`shown-${group}`) && !on.has(group)),
        };
  const result = await formPost(request, "/api/v1/notifications/settings", body, false, "PATCH");
  if (request.headers.get("accept")?.includes("application/json"))
    return Response.json(result.ok ? { ok: true, data: result.data } : { ok: false }, {
      status: result.ok ? 200 : result.status || 503,
    });
  if (!result.ok && result.status === 401)
    return redirectResponse("/sign-in?returnTo=%2Fsettings%2Fnotifications");
  return redirectResponse(
    `/settings/notifications?notice=${result.ok ? "settings-saved" : "unavailable"}`,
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
  return redirectResponse("/settings/device?notice=device-saved", [cookie]);
}

async function themeForm(request: Request, form: URLSearchParams): Promise<Response> {
  if (!(await readSession())) return redirectResponse("/sign-in?returnTo=%2Fsettings%2Fdevice");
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
  return redirectResponse("/settings/device?notice=appearance-saved", [cookie]);
}

/** Account › Your picture, from the page's script: Shuffle, or back to their Gravatar. */
async function profilePictureForm(request: Request, form: URLSearchParams): Promise<Response> {
  const use = form.get("use");
  if (use !== "shuffle" && use !== "gravatar")
    return Response.json({ ok: false, code: "validation_failed", status: 400 }, { status: 400 });
  const result = await formPost<Profile>(request, "/api/v1/profile/picture", {
    use,
  } satisfies ProfilePictureRequest);
  return Response.json(result, {
    status: result.ok ? 200 : result.status || 503,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function profileSaveForm(request: Request, form: URLSearchParams): Promise<Response> {
  const json = request.headers.get("accept")?.includes("application/json");
  const settingsPath = "/settings/account";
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
      : redirectResponse(`${settingsPath}?notice=profile-invalid`);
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
    `${settingsPath}?notice=${result.ok ? "profile-saved" : result.code === "username_unavailable" ? "username-unavailable" : result.code === "username_reserved" || result.code === "username_invalid" ? "username-invalid" : noticeFor(result)}`,
  );
}

// `/invitations/accept`: the emailed token is read once, then the card shows what it is. Try again
// sends no token: it waits in its cookie.
async function invitationOpenForm(request: Request, form: URLSearchParams): Promise<Response> {
  const token = form.has("token")
    ? inviteToken(form.get("token"))
    : ((await waitingInvitation())?.token ?? null);
  if (!token) return redirectResponse(invitationCard);
  return openInvitation(request, token);
}

// Signing out from an invitation for another account goes back to its card, still waiting.
async function signOutForm(request: Request, form: URLSearchParams): Promise<Response> {
  const result = await formPost(request, "/api/v1/auth/sign-out", {}, true);
  return result.ok
    ? redirectResponse(
        form.get("returnTo") === invitationCard ? invitationCard : "/?notice=signed-out",
        [
          ...(result.setCookies ?? []),
          lastAccountCookie(null),
          await pendingActionCookie(null),
          ...(await endSettingsFlows()),
        ],
      )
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

// Manage › Team: invite, resend, revoke, a role changed and Remove (TeamList). With a script the
// answer comes as JSON; without one, back to Team with a notice. Every team write needs a recent
// sign-in: without one, the person signs in again and the action continues (confirmFirst).
const teamOps = {
  invite: ["invite this person", "team-invited"],
  resend: ["resend this invitation", "team-resent"],
  revoke: ["revoke this invitation", "team-revoked"],
  role: ["change this role", "team-role-changed"],
  remove: ["remove them from the team", "team-removed"],
} as const;
function teamRequest(
  op: keyof typeof teamOps,
  form: URLSearchParams,
): Pick<PendingAction, "path" | "body" | "method"> | null {
  const operationId = form.get("operationId") ?? crypto.randomUUID();
  const role = form.get("role");
  const version = Number(form.get("version"));
  const id = form.get("id") ?? "";
  if (!isUuid(operationId)) return null;
  if (op === "invite") {
    const email = (form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
    if (!looksLikeEmail(email) || (role !== "manager" && role !== "moderator")) return null;
    return { path: "/api/v1/operations/team/invitations", body: { operationId, email, role } };
  }
  if (!isUuid(id) || !Number.isInteger(version) || version < 0) return null;
  if (op === "resend" || op === "revoke")
    return {
      path: `/api/v1/operations/team/invitations/${id}`,
      body: { operationId, version, action: op === "resend" ? "resend" : "cancel" },
    };
  if (op === "role")
    return role === "manager" || role === "moderator"
      ? {
          path: `/api/v1/operations/team/${id}`,
          body: { operationId, version, role },
          method: "PATCH",
        }
      : null;
  const reason = (form.get("reason") ?? "").trim().slice(0, maxReasonLength);
  return reason
    ? { path: `/api/v1/operations/team/${id}/remove`, body: { operationId, version, reason } }
    : null;
}
async function teamForm(request: Request, form: URLSearchParams): Promise<Response> {
  const json = request.headers.get("accept")?.includes("application/json");
  const op = form.get("op") ?? "";
  const target = Object.hasOwn(teamOps, op) ? teamRequest(op as keyof typeof teamOps, form) : null;
  if (!target)
    return json
      ? formReply({ ok: false, code: "bad_request", status: 400 })
      : redirectResponse("/manage/team?notice=invalid");
  const [label, done] = teamOps[op as keyof typeof teamOps];
  const result = await formPost(request, target.path, target.body, false, target.method);
  if (json) return formReply(result);
  const pending = { ...target, target: "/manage/team", label, success: done, issued: Date.now() };
  if (!result.ok && result.status === 401) return resumeAfterSignIn(pending);
  return redirectResponse(
    `/manage/team?notice=${result.ok ? done : noticeFor(result, { 409: "conflict", 403: "forbidden", 400: "invalid" })}`,
  );
}

async function operationForm(
  request: Request,
  form: URLSearchParams,
  _action: string,
): Promise<Response> {
  const json = request.headers.get("accept")?.includes("application/json");
  const selectedAction = operationActions.find((value) => value === form.get("action"));
  const reason = (form.get("reason") ?? "").trim().slice(0, maxReasonLength);
  const targetId = form.get("targetId") ?? "";
  const operationId = form.get("operationId") ?? crypto.randomUUID();
  const toUserId = form.get("toUserId");
  if (!selectedAction || !reason || !isUuid(targetId) || !isUuid(operationId))
    return json
      ? formReply({ ok: false, code: "bad_request", status: 400 })
      : redirectResponse("/manage?notice=invalid");
  const command = {
    action: selectedAction,
    targetId,
    reason,
    version: Number(form.get("version")),
    operationId,
    ...(toUserId && isUuid(toUserId) ? { toUserId } : {}),
  } satisfies OperationCommand;
  const target = opsReturn(
    form.get("returnTo"),
    command.action.startsWith("collection.")
      ? "/manage/holds"
      : command.action.startsWith("report.") || command.action === "comment.hide"
        ? "/manage/reports"
        : `/manage/${command.action.startsWith("hub.") ? "hubs" : "accounts"}/${command.targetId}`,
  );
  const result = await formPost(request, "/api/v1/operations/commands", command);
  if (json) return formReply(result);
  const success = operationNotices[command.action];
  const pending: PendingAction = {
    path: "/api/v1/operations/commands",
    body: command,
    target,
    label: operationLabels[command.action],
    success,
    issued: Date.now(),
  };
  if (!result.ok && result.status === 401) return resumeAfterSignIn(pending);
  return redirectResponse(
    withQuery(
      target,
      `notice=${result.ok ? success : noticeFor(result, { 409: "conflict", 403: "forbidden" })}`,
    ),
  );
}

// Verify identity, from Accounts: only how many of the three answers matched comes back, as the
// notice. Like every team action, it asks Confirm it's you first (the popup's step).
async function identityForm(request: Request, form: URLSearchParams): Promise<Response> {
  const json = request.headers.get("accept")?.includes("application/json");
  const targetId = form.get("targetId") ?? "";
  const answer = (name: string, max: number) => (form.get(name) ?? "").trim().slice(0, max);
  const body = {
    joined: answer("joined", 100),
    privateCollection: answer("privateCollection", 200),
    last: answer("last", 2048),
    reason: answer("reason", maxReasonLength),
  } satisfies IdentityCheckRequest;
  if (!isUuid(targetId) || !body.reason || !(body.joined || body.privateCollection || body.last))
    return json
      ? formReply({ ok: false, code: "bad_request", status: 400 })
      : redirectResponse(
          `/manage/accounts${isUuid(targetId) ? `/${targetId}` : ""}?notice=invalid`,
        );
  const path = `/api/v1/operations/accounts/${targetId}/identity` as const;
  const target = opsReturn(form.get("returnTo"), `/manage/accounts/${targetId}`);
  const result = await formPost<IdentityCheckResult>(request, path, body);
  if (json) return formReply(result);
  const pending: PendingAction = {
    path,
    body,
    target,
    label: "check these answers",
    success: "identity-checked",
    issued: Date.now(),
  };
  if (!result.ok && result.status === 401) return resumeAfterSignIn(pending);
  return redirectResponse(
    withQuery(
      target,
      `notice=${
        result.ok
          ? `identity-${result.data.matched}`
          : noticeFor(result, { 403: "forbidden", 429: "identity-limit" })
      }`,
    ),
  );
}

// Report, from a reader: back where they were, saying it was sent, was already waiting, or can't be.
async function reportForm(request: Request, form: URLSearchParams): Promise<Response> {
  const back = new URL(safeReturn(form.get("returnTo")), "http://local.invalid");
  // Back to the reported comment itself, not the top of the collection.
  back.hash = /#comment-[a-f0-9-]{36}$/.exec(form.get("returnTo") ?? "")?.[0] ?? back.hash;
  const kind = (["collection", "hub", "comment"] as const).find((k) => k === form.get("kind"));
  const reason = reportReasons.find((r) => r === form.get("reason"));
  const targetId = form.get("targetId");
  const details = (form.get("details") ?? "").trim().slice(0, maxReportDetails);
  // A link reader reports with the collection's key, carried in the reader's own address.
  const linkKey = back.searchParams.get("k");
  const result =
    kind && reason && isUuid(targetId)
      ? await formPost<ReportResult>(request, "/api/v1/reports", {
          kind,
          targetId,
          reason,
          ...(details ? { details } : {}),
          ...(linkKey ? { linkKey } : {}),
        } satisfies CreateReportRequest)
      : null;
  if (result && !result.ok && result.status === 401)
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(back.pathname + back.search)}`);
  back.searchParams.set(
    "notice",
    result?.ok
      ? result.data.status === "sent"
        ? "report-sent"
        : "report-waiting"
      : "report-failed",
  );
  return redirectResponse(back.pathname + back.search + back.hash);
}

// One handler per form action. Comment actions share one handler by prefix.
type FormHandler = (request: Request, form: URLSearchParams, action: string) => Promise<Response>;
const formHandlers: Record<string, FormHandler> = {
  "share-create": shareForm,
  "share-open": shareForm,
  "collection-view": readingForm,
  "link-click": readingForm,
  "collection-save": collectionSaveForm,
  "hub-subscribe": hubSubscribeForm,
  "hub-subscriber": hubSubscriberForm,
  "collection-unsave": collectionUnsaveForm,
  interest: interestForm,
  report: reportForm,
  "support-contact": supportContactForm,
  feedback: feedbackForm,
  "comment-draft": commentDraftForm,
  "start-collection": startCollectionForm,
  "capture-save": captureSaveForm,
  "notifications-seen": notificationsSeenForm,
  "notification-settings": notificationSettingsForm,
  "device-preferences": devicePreferencesForm,
  theme: themeForm,
  "profile-save": profileSaveForm,
  "profile-picture": profilePictureForm,
  "invitation-open": invitationOpenForm,
  "sign-out": signOutForm,
  "manage-search": manageSearchForm,
  team: teamForm,
  operation: operationForm,
  identity: identityForm,
  "access-add": accessAddForm,
  "access-role": accessRoleForm,
  "access-visibility": accessVisibilityForm,
  "link-reset": linkResetForm,
  "collection-invite-open": collectionInviteOpenForm,
  "collection-invite-resume": collectionInviteResumeForm,
  "collection-edit": collectionEditForm,
  "collection-export": collectionExportForm,
  "hub-export": hubExportForm,
  "data-export": dataExportForm,
  "current-hub": currentHubForm,
  "hub-start": hubStartForm,
  "hub-profile": hubProfileForm,
  "hub-people": hubPeopleForm,
  "hub-state": hubStateForm,
  "invitation-accept": acceptInvitation,
};
