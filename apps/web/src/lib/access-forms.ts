import type {
  AcceptCollectionInvitationResult,
  AcceptHubInvitationResult,
  CreateShareRequest,
  CreateShareResult,
  HubTokenCheck,
  UpdateCollectionRequest,
  UpdateShareRequest,
} from "@ntumie/types";
import { maxShareEmails, maxShareMessageLength } from "@ntumie/types";
import { serverCookie } from "./cookies";
import { formPost, readFlow, redirectResponse, sealFlow } from "./form-server";
import { formReply, safeReturn } from "./http";
import { inviteOutcome } from "./invite-outcome";
import { notePremiumInterest, premiumNotice } from "./premium-door";
import { isUuid } from "./validation";

// Manage access and the collection invitation's landing. Each answers JSON to the popup's script and,
// without one, returns to where it came from with a notice. The API decides.

const wantsJson = (request: Request) => request.headers.get("accept")?.includes("application/json");
const back = (form: URLSearchParams, notice: string) => {
  const url = new URL(safeReturn(form.get("returnTo")), "http://local.invalid");
  url.searchParams.set("notice", notice);
  return redirectResponse(url.pathname + url.search);
};
const answer = (
  request: Request,
  form: URLSearchParams,
  result: { ok: boolean; status?: number; code?: string },
  done: string,
) => {
  if (wantsJson(request)) return formReply(result);
  if (!result.ok && result.status === 401)
    return redirectResponse(
      `/sign-in?returnTo=${encodeURIComponent(safeReturn(form.get("returnTo")))}`,
    );
  return back(
    form,
    result.ok
      ? done
      : result.code === "premium_required"
        ? premiumNotice
        : result.code === "collection_read_only"
          ? "collection-read-only"
          : result.code === "invitation_limit"
            ? "invitation-limit"
            : result.code === "collection_held"
              ? "collection-held"
              : result.code === "version_conflict"
                ? "version-conflict"
                : "access-failed",
  );
};

export async function accessAddForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("id");
  const emails = (form.get("emails") ?? "")
    .split(/[\s,;]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const role = form.get("role") === "contributor" ? "contributor" : "viewer";
  const message = (form.get("message") ?? "").trim().slice(0, maxShareMessageLength);
  if (!isUuid(id) || !emails.length || emails.length > maxShareEmails)
    return answer(request, form, { ok: false, status: 400, code: "validation_failed" }, "");
  const result = await formPost<CreateShareResult>(request, `/api/v1/collections/${id}/shares`, {
    emails,
    role,
    ...(message ? { message } : {}),
  } satisfies CreateShareRequest);
  return answer(request, form, result, "access-invited");
}

export async function accessRoleForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("id"),
    userId = form.get("userId"),
    invitationId = form.get("invitationId"),
    role = form.get("role");
  const target = isUuid(userId)
    ? `shares/${userId}`
    : isUuid(invitationId)
      ? `invitations/${invitationId}`
      : null;
  if (!isUuid(id) || !target || !["viewer", "contributor", "remove"].includes(role ?? ""))
    return answer(request, form, { ok: false, status: 400, code: "validation_failed" }, "");
  const path = `/api/v1/collections/${id}/${target}` as const;
  const result =
    role === "remove"
      ? await formPost(request, path, {}, false, "DELETE")
      : await formPost(request, path, { role } as UpdateShareRequest, false, "PATCH");
  return answer(request, form, result, role === "remove" ? "access-removed" : "access-changed");
}

export async function accessVisibilityForm(
  request: Request,
  form: URLSearchParams,
): Promise<Response> {
  const id = form.get("id"),
    visibility = form.get("visibility"),
    version = Number(form.get("version"));
  if (
    !isUuid(id) ||
    !["public", "link", "private"].includes(visibility ?? "") ||
    !Number.isInteger(version) ||
    version < 1
  )
    return answer(request, form, { ok: false, status: 400, code: "validation_failed" }, "");
  const result = await formPost(
    request,
    `/api/v1/collections/${id}`,
    { visibility, version } as UpdateCollectionRequest,
    false,
    "PATCH",
  );
  // Private on the free plan: the Upgrade fake door records the interest; the setting stays.
  if (!result.ok && result.code === "premium_required") await notePremiumInterest(request);
  return answer(request, form, result, "access-changed");
}

export async function linkResetForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("id");
  if (!isUuid(id))
    return answer(request, form, { ok: false, status: 400, code: "validation_failed" }, "");
  const result = await formPost(request, `/api/v1/collections/${id}/link/reset`, {});
  return answer(request, form, result, "link-reset");
}

// An invitation's link (a collection's `/c/invite#token=…`, a hub's `/invitations/accept#token=…`):
// accepted at once by the invited address's session; signed out, the token waits in a sealed cookie
// through sign-in or sign-up, then the person accepts with one button.
export const inviteToken = (value: string | null) => {
  let token = (value ?? "").trim();
  if (token.includes("#token=")) {
    try {
      token = new URL(token).hash.slice(7);
    } catch {
      token = "";
    }
  }
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
};
// The invitation waits through sign-in or sign-up, an email check included: half an hour, the
// cookie and the sealed flow alike.
const inviteLife = 1800;
const invites = {
  collection: {
    cookie: "collection_invite_flow",
    api: "/api/v1/collections/invitations/accept",
    waiting: "/c/invite/continue",
    joined: (data: AcceptCollectionInvitationResult) =>
      `/c/${data.collectionId}?notice=invite-accepted`,
    // A held or read-only collection takes nobody new for now; the invitation itself still stands.
    refused: (code?: string) =>
      `/c/invite?notice=${code === "collection_read_only" || code === "collection_held" ? "invite-unavailable" : "invite-invalid"}`,
  },
  // Accepted, the hub is the person's current hub: Your home opens on it.
  hub: {
    cookie: "hub_invite_flow",
    api: "/api/v1/hubs/invitations/accept",
    waiting: "/invitations/accept/continue",
    joined: () => "/home?notice=hub-joined",
    refused: () => "/invitations/accept/continue",
  },
  // A transfer of a hub's ownership, accepted by the manager it names: they land on its People.
  transfer: {
    cookie: "hub_transfer_flow",
    api: "/api/v1/hubs/transfers/accept",
    waiting: "/invitations/accept/continue",
    joined: () => "/manage/people?notice=transfer-accepted",
    refused: () => "/invitations/accept/continue?kind=transfer",
  },
} as const;
type InviteKind = keyof typeof invites;
const inviteCookie = (kind: InviteKind, value: string, maxAge = inviteLife) =>
  serverCookie(invites[kind].cookie, value, maxAge);
const readInvite = async (kind: InviteKind) =>
  (await readFlow(invites[kind].cookie, inviteLife * 1000)) as { token?: unknown } | null;

const sealInvite = (token: string, returnTo: string) => {
  const flow = { token, email: "", returnTo, issued: Date.now() };
  return sealFlow(flow);
};

async function accept(kind: InviteKind, request: Request, token: string): Promise<Response> {
  const invite = invites[kind];
  const result = await formPost<AcceptCollectionInvitationResult & AcceptHubInvitationResult>(
    request,
    invite.api,
    { token },
  );
  if (result.ok) return redirectResponse(invite.joined(result.data), [inviteCookie(kind, "", 0)]);
  const outcome = inviteOutcome(result);
  if (outcome === "refused")
    return redirectResponse(invite.refused(result.code), [inviteCookie(kind, "", 0)]);
  return redirectResponse(
    outcome === "sign-in"
      ? `/sign-in?returnTo=${encodeURIComponent(invite.waiting)}`
      : `${invite.waiting}?notice=invite-retry`,
    [inviteCookie(kind, sealInvite(token, invite.waiting))],
  );
}

async function resume(kind: InviteKind, request: Request) {
  const flow = await readInvite(kind);
  const token = typeof flow?.token === "string" ? inviteToken(flow.token) : null;
  if (!token) return redirectResponse(invites[kind].refused());
  return accept(kind, request, token);
}

export async function collectionInviteOpenForm(request: Request, form: URLSearchParams) {
  const token = inviteToken(form.get("token"));
  if (!token) return redirectResponse("/c/invite?notice=invite-invalid");
  return accept("collection", request, token);
}
export const collectionInviteResumeForm = (request: Request) => resume("collection", request);
export const hasCollectionInvite = async () =>
  typeof (await readInvite("collection"))?.token === "string";

// A token whose kind the API couldn't say just now waits here, for the same page's Try again.
const openCookie = "invitation_open_flow";
export async function waitingOpenInvite() {
  const flow = (await readFlow(openCookie, inviteLife * 1000)) as { token?: unknown } | null;
  return typeof flow?.token === "string" ? inviteToken(flow.token) : null;
}

/**
 * `/invitations/accept` serves invitations into a hub, transfers of a hub and the service's own
 * invitations: a token the API knows as a hub's (an invitation or a transfer) goes its way, one it
 * doesn't know goes to `service`, and one it couldn't check is kept to try again.
 */
export async function openInvitation(request: Request, token: string, service: () => Response) {
  const known = await formPost<HubTokenCheck>(request, "/api/v1/hubs/invitations/check", { token });
  if (!known.ok && inviteOutcome(known) !== "refused")
    return redirectResponse("/invitations/accept/continue?notice=invite-retry", [
      serverCookie(openCookie, sealInvite(token, invites.hub.waiting), inviteLife),
    ]);
  const response = known.ok ? await accept(known.data.kind, request, token) : service();
  response.headers.append("Set-Cookie", serverCookie(openCookie, "", 0));
  return response;
}
export const hubInviteResumeForm = (request: Request) => resume("hub", request);
export const hubTransferResumeForm = (request: Request) => resume("transfer", request);
export const hasHubInvite = async () => typeof (await readInvite("hub"))?.token === "string";
export const hasHubTransfer = async () => typeof (await readInvite("transfer"))?.token === "string";
