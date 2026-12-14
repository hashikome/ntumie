import { webServerConfig } from "@ntumie/config/web-server";
import {
  type ChangeHubRoleRequest,
  type CurrentHubRequest,
  type DeleteHubRequest,
  type HubProfile,
  type HubState,
  type InviteToHubRequest,
  linkHostProblem,
  maxHubNameLength,
  type StartHubRequest,
  type StartHubResult,
  type TransferHubRequest,
  type UpdateHubRequest,
} from "@ntumie/types";
import { formPost, redirectResponse } from "./form-server";
import { formReply } from "./http";
import { notePremiumInterest, premiumNotice } from "./premium-door";
import { visibilityFrom } from "./read-settings";
import { looksLikeEmail } from "./support";
import { captureUrl, isUuid, publicHref, withScheme } from "./validation";

const signInTo = (path: string) => `/sign-in?returnTo=${encodeURIComponent(path)}`;

// The account menu's hub switcher: the chosen hub becomes the current hub (the API checks the
// person's role in it), then Your home opens on it; Settings' Hand over opens its People instead.
export async function currentHubForm(request: Request, form: URLSearchParams) {
  const hubId = form.get("hubId");
  const next = form.get("next") === "people" ? "/manage/people" : "/home";
  if (!isUuid(hubId)) return redirectResponse("/home?notice=unavailable");
  const result = await formPost(request, "/api/v1/me/current-hub", {
    hubId,
  } satisfies CurrentHubRequest);
  if (result.status === 401) return redirectResponse(signInTo(next));
  return redirectResponse(result.ok ? next : "/home?notice=unavailable");
}

// Start a hub's last step: the hub's name (from the first step) and its first collection's link,
// name and read setting. Made, the person lands on the collection, in the new hub. A refused link
// comes back to the step with the name, collection name and read setting kept (never the address).
export async function hubStartForm(request: Request, form: URLSearchParams) {
  const name = (form.get("name") ?? "").trim().slice(0, maxHubNameLength);
  const title = (form.get("title") ?? "").trim().slice(0, 255);
  const visibility = visibilityFrom(form.get("visibility"));
  const step = (notice: string, kept = visibility) =>
    redirectResponse(
      `/hubs/new?${new URLSearchParams({
        step: "collection",
        name,
        ...(title ? { title } : {}),
        visibility: kept,
        notice,
      })}`,
    );
  if (!name) return redirectResponse("/hubs/new");
  const url = captureUrl(withScheme((form.get("url") ?? "").trim()));
  if (!url) return step("link-invalid");
  if (!publicHref(url, webServerConfig().publicOrigin))
    return step(
      linkHostProblem(new URL(url).hostname) === "example" ? "link-example" : "link-not-public",
    );
  const result = await formPost<StartHubResult>(request, "/api/v1/hubs", {
    name,
    firstCollection: { url, ...(title ? { title } : {}), visibility },
  } satisfies StartHubRequest);
  if (result.ok) return redirectResponse(`/c/${result.data.collectionId}?notice=hub-started`);
  if (result.status === 401)
    return redirectResponse(signInTo(`/hubs/new?${new URLSearchParams({ name })}`));
  if (result.code === "hub_name_taken")
    return redirectResponse(`/hubs/new?${new URLSearchParams({ name, notice: "hub-name-taken" })}`);
  // Private on the free plan (chosen without a script): the Upgrade fake door, as Save a link's.
  if (result.code === "premium_required") {
    await notePremiumInterest(request);
    return step(premiumNotice, "public");
  }
  return step(
    result.code === "hub_limit"
      ? "hub-limit"
      : result.code === "link_not_public"
        ? "link-not-public"
        : result.status === 429
          ? "limited"
          : "unavailable",
  );
}

// Manage › Hub › Profile: the hub's name and description, its handle, or Shuffle. The page's script
// sends one field as it is left and reads the JSON answer; without a script, the name and
// description come together, and each answer returns to the page with a notice. The hub is the one
// the page was shown for; the API checks the person's role in it.
export async function hubProfileForm(request: Request, form: URLSearchParams) {
  const json = request.headers.get("accept")?.includes("application/json");
  const hubId = form.get("hubId");
  const body: UpdateHubRequest = {};
  if (form.has("name")) body.name = (form.get("name") ?? "").slice(0, 255);
  if (form.has("description")) body.description = (form.get("description") ?? "").slice(0, 5000);
  if (form.has("handle")) body.handle = (form.get("handle") ?? "").trim().toLowerCase();
  if (form.get("shuffle") === "1") body.shuffle = true;
  const back = (notice: string) => redirectResponse(`/manage/hub?notice=${notice}`);
  if (!isUuid(hubId) || !Object.keys(body).length)
    return json ? formReply({ ok: false, code: "bad_request", status: 400 }) : back("unavailable");
  const result = await formPost<HubProfile>(request, `/api/v1/hubs/${hubId}`, body, false, "PATCH");
  if (json) return formReply(result);
  if (result.status === 401) return redirectResponse(signInTo("/manage/hub"));
  if (result.ok)
    return back(body.shuffle ? "picture-shuffled" : body.handle ? "handle-changed" : "hub-saved");
  return back(
    result.code === "handle_change_cooldown"
      ? "handle-cooldown"
      : result.code === "handle_unavailable"
        ? "handle-unavailable"
        : result.code === "handle_reserved" || result.code === "handle_invalid"
          ? "handle-invalid"
          : result.code === "bad_request"
            ? "hub-invalid"
            : result.status === 403
              ? "forbidden"
              : "unavailable",
  );
}

// Manage › Hub › People: invite, resend, revoke, change a role, remove, leave, and the owner's
// transfer and its cancel. The page's scripts send these as JSON (submitForm) and show the answer in
// place; without a script each answer returns to People with a notice (Leave goes to Your home). The
// API checks the person's role in the hub.
const peopleOps = [
  "invite",
  "resend",
  "revoke",
  "role",
  "remove",
  "leave",
  "transfer",
  "transfer-cancel",
] as const;
type PeopleOp = (typeof peopleOps)[number];
const peopleDone: Record<PeopleOp, string> = {
  invite: "hub-invited",
  resend: "hub-resent",
  revoke: "hub-revoked",
  role: "hub-role-changed",
  remove: "hub-removed",
  leave: "hub-left",
  transfer: "transfer-sent",
  "transfer-cancel": "transfer-cancelled",
};

export async function hubPeopleForm(request: Request, form: URLSearchParams) {
  const json = request.headers.get("accept")?.includes("application/json");
  const op = form.get("op") as PeopleOp;
  const hubId = form.get("hubId"),
    userId = form.get("userId"),
    invitationId = form.get("invitationId"),
    to = form.get("to");
  const role = form.get("role") === "manager" ? "manager" : "editor";
  const email = (form.get("email") ?? "").trim().toLowerCase().slice(0, 255);
  const back = (notice: string) => redirectResponse(`/manage/people?notice=${notice}`);
  const request_ =
    !isUuid(hubId) || !peopleOps.includes(op)
      ? null
      : op === "invite" && looksLikeEmail(email)
        ? ([
            `/api/v1/hubs/${hubId}/invitations`,
            { email, role } satisfies InviteToHubRequest,
            "POST",
          ] as const)
        : op === "resend" && isUuid(invitationId)
          ? ([`/api/v1/hubs/${hubId}/invitations/${invitationId}/resend`, {}, "POST"] as const)
          : op === "revoke" && isUuid(invitationId)
            ? ([`/api/v1/hubs/${hubId}/invitations/${invitationId}`, {}, "DELETE"] as const)
            : op === "role" && isUuid(userId)
              ? ([
                  `/api/v1/hubs/${hubId}/people/${userId}`,
                  { role } satisfies ChangeHubRoleRequest,
                  "PATCH",
                ] as const)
              : op === "remove" && isUuid(userId)
                ? ([`/api/v1/hubs/${hubId}/people/${userId}`, {}, "DELETE"] as const)
                : op === "leave"
                  ? ([`/api/v1/hubs/${hubId}/leave`, {}, "POST"] as const)
                  : op === "transfer" && isUuid(to)
                    ? ([
                        `/api/v1/hubs/${hubId}/transfer`,
                        { toUserId: to } satisfies TransferHubRequest,
                        "POST",
                      ] as const)
                    : op === "transfer-cancel"
                      ? ([`/api/v1/hubs/${hubId}/transfer`, {}, "DELETE"] as const)
                      : null;
  if (!request_)
    return json ? formReply({ ok: false, code: "bad_request", status: 400 }) : back("unavailable");
  const [path, body, method] = request_;
  const result = await formPost(request, path, body, false, method);
  if (json) return formReply(result);
  if (result.status === 401) return redirectResponse(signInTo("/manage/people"));
  if (result.ok)
    return op === "leave" ? redirectResponse("/home?notice=hub-left") : back(peopleDone[op]);
  return back(
    result.code === "already_in_hub"
      ? "already-in-hub"
      : result.code === "already_invited"
        ? "already-invited"
        : result.code === "invitation_limit"
          ? "invitation-limit"
          : result.code === "transfer_unavailable"
            ? "transfer-unavailable"
            : result.status === 403
              ? "forbidden"
              : "unavailable",
  );
}

// The owner's Hide and Show, Delete hub (its handle typed) and Restore, from Manage › Hub › Profile,
// the hub's own page or Your home. With a script the answer comes as JSON (submitForm); without one, it goes
// back to the page it came from with a notice. The API checks the owner under the hub's lock.
const stateOps = {
  hide: ["hide", "POST", "hub-hidden"],
  show: ["show", "POST", "hub-shown"],
  restore: ["restore", "POST", "hub-restored"],
  delete: ["", "DELETE", "hub-deleted"],
} as const;
export async function hubStateForm(request: Request, form: URLSearchParams) {
  const json = request.headers.get("accept")?.includes("application/json");
  const hubId = form.get("hubId");
  const op = form.get("op") as keyof typeof stateOps;
  const returnTo = form.get("returnTo");
  const page =
    returnTo === "hub" && isUuid(hubId)
      ? `/h/${hubId}`
      : returnTo === "home"
        ? "/home"
        : "/manage/hub";
  const back = (notice: string) => redirectResponse(`${page}?notice=${notice}`);
  if (!isUuid(hubId) || !Object.hasOwn(stateOps, op))
    return json ? formReply({ ok: false, code: "bad_request", status: 400 }) : back("unavailable");
  const [path, method, done] = stateOps[op];
  const body =
    op === "delete"
      ? ({ handle: (form.get("handle") ?? "").slice(0, 61) } satisfies DeleteHubRequest)
      : {};
  const result = await formPost<HubState>(
    request,
    `/api/v1/hubs/${hubId}${path ? `/${path}` : ""}`,
    body,
    false,
    method,
  );
  if (json) return formReply(result);
  if (result.status === 401) return redirectResponse(signInTo(page));
  if (result.ok) return back(done);
  return back(
    result.code === "hub_handle_mismatch"
      ? "hub-handle-mismatch"
      : result.status === 403
        ? "forbidden"
        : "unavailable",
  );
}
