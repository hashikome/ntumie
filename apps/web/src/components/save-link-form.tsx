import { randomUUID } from "node:crypto";
import { webServerConfig } from "@ntumie/config/web-server";
import type { CaptureDestination } from "@ntumie/types";
import type { CaptureDraft } from "../lib/capture-draft";
import { queryValue } from "../lib/http";
import { serverRead } from "../lib/server-api";
import { readOwnProfileResult, readSession } from "../lib/session";
import { isUuid } from "../lib/validation";
import { Feedback } from "./feedback";
import { FormNotice } from "./form-notice";
import { SaveLinkFrame } from "./save-link-frame";
import { SaveLinkPanel } from "./save-link-panel";

// The link errors the save reports back, shown under the link (save.js's words).
const linkErrors: Record<string, string> = {
  "link-invalid": "That is not a full link. Start it with https://",
  "link-not-public":
    "That address is not on the public web, so the people you share with couldn't open it.",
  "link-example": "That address is kept for examples and tests, so it can't be saved.",
};

// Save a link (the bar's +; prototype save.js), as the /capture page and, opened from the bar, its
// dialog and phone sheet. Where it starts: the collection the person is on, else the one they last
// saved into, else their most recently updated one; `?new=1` (every signed-in Start a collection) and
// a person with no collection start at New collection.
export async function SaveLinkForm({
  draft,
  query,
  dialog = false,
}: {
  draft?: CaptureDraft;
  query: Record<string, string | string[] | undefined>;
  dialog?: boolean;
}) {
  const target = queryValue(query.collection);
  const here = isUuid(target) ? target : undefined;
  const keep = isUuid(draft?.destination) ? draft.destination : here;
  const [profile, session, destinations] = await Promise.all([
    readOwnProfileResult(),
    readSession(),
    serverRead<CaptureDestination[]>(
      `/api/v1/capture/destinations${keep ? `?${new URLSearchParams({ here: keep })}` : ""}`,
    ),
  ]);
  const path = draft ? `/capture/${draft.id}` : "/capture";
  if (!profile.ok && profile.status !== 401) return <Feedback error={profile} resetPath={path} />;
  if (!destinations.ok && destinations.status !== 401)
    return <Feedback error={destinations} resetPath={path} />;
  const choices = destinations.ok ? destinations.data : [];
  const editable = here && choices.some((c) => c.id === here) ? here : undefined;
  // With no collection yet, the first save starts one.
  const fresh = choices.length ? "new" : "first";
  const selected =
    draft?.destination === "first" || draft?.destination === "new" || query.new === "1"
      ? fresh
      : (draft?.destination ??
        editable ??
        choices.find((c) => c.lastUsed)?.id ??
        choices[0]?.id ??
        fresh);
  const cancel = editable
    ? `/c/${editable}`
    : profile.ok
      ? profile.data.hubId
        ? `/h/${profile.data.hubId}`
        : "/discover"
      : "/";
  const notice = queryValue(query.notice);
  const into = choices.find((c) => c.id === draft?.destination);
  const error =
    notice === "already-saved"
      ? `That link is already in ${into?.title || "this collection"}.`
      : notice
        ? linkErrors[notice]
        : undefined;
  return (
    <SaveLinkFrame dialog={dialog} cancel={cancel}>
      {notice && !error && <FormNotice code={notice} />}
      <SaveLinkPanel
        key={notice ?? "fresh"}
        draftId={draft?.id ?? randomUUID()}
        here={editable}
        collections={choices}
        selected={selected}
        fresh={fresh}
        section={draft && isUuid(draft.destination) ? (draft.sectionId ?? "above") : undefined}
        newSection={draft?.newSectionTitle}
        url={draft?.link.url}
        tags={draft?.link.tags?.join(", ") ?? ""}
        note={draft?.link.note ?? ""}
        visibility={draft?.visibility ?? session?.newCollectionVisibility ?? "public"}
        free={session?.plan !== "premium"}
        error={error}
        origin={webServerConfig().publicOrigin}
        dialog={dialog}
        cancel={cancel}
      />
    </SaveLinkFrame>
  );
}
