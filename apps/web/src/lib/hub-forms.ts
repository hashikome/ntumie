import { webServerConfig } from "@ntumie/config/web-server";
import {
  type CurrentHubRequest,
  type HubProfile,
  linkHostProblem,
  maxHubNameLength,
  type StartHubRequest,
  type StartHubResult,
  type UpdateHubRequest,
} from "@ntumie/types";
import { formPost, redirectResponse } from "./form-server";
import { formReply } from "./http";
import { notePremiumInterest, premiumNotice } from "./premium-door";
import { visibilityFrom } from "./read-settings";
import { captureUrl, isUuid, publicHref, withScheme } from "./validation";

const signInTo = (path: string) => `/sign-in?returnTo=${encodeURIComponent(path)}`;

// The account menu's hub switcher: the chosen hub becomes the current hub (the API checks the
// person's role in it), then Your home opens on it.
export async function currentHubForm(request: Request, form: URLSearchParams) {
  const hubId = form.get("hubId");
  if (!isUuid(hubId)) return redirectResponse("/home?notice=unavailable");
  const result = await formPost(request, "/api/v1/me/current-hub", {
    hubId,
  } satisfies CurrentHubRequest);
  if (result.status === 401) return redirectResponse(signInTo("/home"));
  return redirectResponse(result.ok ? "/home" : "/home?notice=unavailable");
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
