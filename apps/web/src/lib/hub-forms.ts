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
import { type ApiPath, formReply } from "./http";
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
  // Private on the free plan: the Upgrade fake door, as Save a link's.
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

// Manage › Hub › Profile: the hub's name and description, its handle, or Shuffle, one field as it
// is left. The hub is the one the page was shown for; the API checks the person's role in it.
export async function hubProfileForm(request: Request, form: URLSearchParams) {
  const hubId = form.get("hubId");
  const body: UpdateHubRequest = {};
  if (form.has("name")) body.name = (form.get("name") ?? "").slice(0, 255);
  if (form.has("description")) body.description = (form.get("description") ?? "").slice(0, 5000);
  if (form.has("handle")) body.handle = (form.get("handle") ?? "").trim().toLowerCase();
  if (form.get("shuffle") === "1") body.shuffle = true;
  if (!isUuid(hubId) || !Object.keys(body).length)
    return formReply({ ok: false, code: "bad_request", status: 400 });
  return formReply(
    await formPost<HubProfile>(request, `/api/v1/hubs/${hubId}`, body, false, "PATCH"),
  );
}

// Manage › Hub › People: invite, resend, revoke, change a role, remove, leave, and the owner's
// transfer and its cancel, each answered in place. The API checks the person's role in the hub.
type PeopleOp =
  | "invite"
  | "resend"
  | "revoke"
  | "role"
  | "remove"
  | "leave"
  | "transfer"
  | "transfer-cancel";

type HubRequest = [path: ApiPath, body: object, method: "POST" | "PATCH" | "DELETE"];

// The API call an op makes, or null when the form doesn't hold what it needs.
function peopleRequest(op: PeopleOp, hub: ApiPath, form: URLSearchParams): HubRequest | null {
  const role = form.get("role") === "manager" ? "manager" : "editor";
  const userId = form.get("userId");
  const invitationId = form.get("invitationId");
  switch (op) {
    case "invite": {
      const email = (form.get("email") ?? "").trim().toLowerCase().slice(0, 255);
      const body = { email, role } satisfies InviteToHubRequest;
      return looksLikeEmail(email) ? [`${hub}/invitations`, body, "POST"] : null;
    }
    case "resend":
      return isUuid(invitationId)
        ? [`${hub}/invitations/${invitationId}/resend`, {}, "POST"]
        : null;
    case "revoke":
      return isUuid(invitationId) ? [`${hub}/invitations/${invitationId}`, {}, "DELETE"] : null;
    case "role": {
      const body = { role } satisfies ChangeHubRoleRequest;
      return isUuid(userId) ? [`${hub}/people/${userId}`, body, "PATCH"] : null;
    }
    case "remove":
      return isUuid(userId) ? [`${hub}/people/${userId}`, {}, "DELETE"] : null;
    case "leave":
      return [`${hub}/leave`, {}, "POST"];
    case "transfer": {
      const toUserId = form.get("to");
      return isUuid(toUserId)
        ? [`${hub}/transfer`, { toUserId } satisfies TransferHubRequest, "POST"]
        : null;
    }
    case "transfer-cancel":
      return [`${hub}/transfer`, {}, "DELETE"];
    default:
      return null;
  }
}

export async function hubPeopleForm(request: Request, form: URLSearchParams) {
  const hubId = form.get("hubId");
  const target = isUuid(hubId)
    ? peopleRequest(form.get("op") as PeopleOp, `/api/v1/hubs/${hubId}`, form)
    : null;
  if (!target) return formReply({ ok: false, code: "bad_request", status: 400 });
  const [path, body, method] = target;
  return formReply(await formPost(request, path, body, false, method));
}

// The owner's Hide and Show, Delete hub (its handle typed) and Restore, from Manage › Hub › Profile,
// the hub's own page or Your home, answered in place. The API checks the owner under the hub's lock.
const stateOps = {
  hide: ["hide", "POST"],
  show: ["show", "POST"],
  restore: ["restore", "POST"],
  delete: ["", "DELETE"],
} as const;
export async function hubStateForm(request: Request, form: URLSearchParams) {
  const hubId = form.get("hubId");
  const op = form.get("op") as keyof typeof stateOps;
  if (!isUuid(hubId) || !Object.hasOwn(stateOps, op))
    return formReply({ ok: false, code: "bad_request", status: 400 });
  const [path, method] = stateOps[op];
  const body =
    op === "delete"
      ? ({ handle: (form.get("handle") ?? "").slice(0, 61) } satisfies DeleteHubRequest)
      : {};
  return formReply(
    await formPost<HubState>(
      request,
      `/api/v1/hubs/${hubId}${path ? `/${path}` : ""}`,
      body,
      false,
      method,
    ),
  );
}
