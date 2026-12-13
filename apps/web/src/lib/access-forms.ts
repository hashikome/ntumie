import type {
  AcceptCollectionInvitationResult,
  CreateShareRequest,
  CreateShareResult,
  UpdateCollectionRequest,
  UpdateShareRequest,
} from "@ntumie/types";
import { maxShareEmails, maxShareMessageLength } from "@ntumie/types";
import { serverCookie } from "./cookies";
import { formPost, readFlow, redirectResponse, sealFlow } from "./form-server";
import { safeReturn } from "./http";
import { isUuid } from "./validation";

// Manage access and the collection invitation's landing (slice 2, step 3). Each answers JSON to the
// popup's script and, without one, returns to where it came from with a notice. The API decides.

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
  if (wantsJson(request))
    return Response.json(result, {
      status: result.ok ? 200 : result.status || 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (!result.ok && result.status === 401)
    return redirectResponse(
      `/sign-in?returnTo=${encodeURIComponent(safeReturn(form.get("returnTo")))}`,
    );
  return back(
    form,
    result.ok
      ? done
      : result.code === "private_people_limit"
        ? "private-people-limit"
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
  return answer(request, form, result, "access-changed");
}

export async function linkResetForm(request: Request, form: URLSearchParams): Promise<Response> {
  const id = form.get("id");
  if (!isUuid(id))
    return answer(request, form, { ok: false, status: 400, code: "validation_failed" }, "");
  const result = await formPost(request, `/api/v1/collections/${id}/link/reset`, {});
  return answer(request, form, result, "link-reset");
}

// The invitation's link (`/c/invite#token=…`): accepted at once by the invited address's session; signed
// out, the token waits in a sealed cookie through sign-in, then the person accepts with one button.
const inviteToken = (value: string | null) => {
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
const inviteCookie = (value: string, maxAge = 1800) =>
  serverCookie("collection_invite_flow", value, maxAge);

async function accept(
  request: Request,
  token: string,
  setCookies: string[] = [],
): Promise<Response> {
  const result = await formPost<AcceptCollectionInvitationResult>(
    request,
    "/api/v1/collections/invitations/accept",
    { token },
  );
  if (result.ok)
    return redirectResponse(`/c/${result.data.collectionId}?notice=invite-accepted`, [
      ...setCookies,
      inviteCookie("", 0),
    ]);
  if (result.status === 401)
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent("/c/invite/continue")}`, [
      inviteCookie(
        sealFlow({ ...{ token }, email: "", returnTo: "/c/invite/continue", issued: Date.now() }),
      ),
    ]);
  return redirectResponse("/c/invite?notice=invite-invalid", [inviteCookie("", 0)]);
}

export async function collectionInviteOpenForm(request: Request, form: URLSearchParams) {
  const token = inviteToken(form.get("token"));
  if (!token) return redirectResponse("/c/invite?notice=invite-invalid");
  return accept(request, token);
}

export async function collectionInviteResumeForm(request: Request) {
  const flow = (await readFlow("collection_invite_flow")) as { token?: unknown } | null;
  const token = typeof flow?.token === "string" ? inviteToken(flow.token) : null;
  if (!token) return redirectResponse("/c/invite?notice=invite-invalid");
  return accept(request, token);
}

export async function hasCollectionInvite() {
  const flow = (await readFlow("collection_invite_flow")) as { token?: unknown } | null;
  return typeof flow?.token === "string";
}
