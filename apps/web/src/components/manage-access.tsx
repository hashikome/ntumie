import { webServerConfig } from "@ntumie/config/web-server";
import type { Collection, CollectionAccessList } from "@ntumie/types";
import { permalink } from "../lib/http";
import { serverRead } from "../lib/server-api";
import { readSession } from "../lib/session";
import { ManageAccessPopup } from "./manage-access-popup";

// Manage access (prototype shareHtml): the hub's people, the collection's own and General access, a
// popup opened from the reader toolbar's people icon for those who run the hub. The API decides who
// may see and change it; this only reads. Manage › Access is the current hub's, so its link shows
// for a collection in that hub.
export async function ManageAccess({
  collection,
  viewerId,
  free,
  returnTo,
}: {
  collection: Collection;
  viewerId: string;
  free: boolean;
  returnTo: string;
}) {
  const [result, session] = await Promise.all([
    serverRead<CollectionAccessList>(`/api/v1/collections/${collection.id}/shares`),
    readSession(),
  ]);
  if (!result.ok) return null;
  const link = `${webServerConfig().publicOrigin}${permalink(collection.id, collection.visibility === "link" ? collection.linkKey : null)}`;
  return (
    <ManageAccessPopup
      collection={{
        id: collection.id,
        title: collection.title,
        visibility: collection.visibility,
        version: collection.version,
        held: Boolean(collection.restriction),
        readOnly: Boolean(collection.capabilities?.readOnly),
      }}
      viewerId={viewerId}
      free={free}
      access={result.data}
      link={link}
      returnTo={returnTo}
      acrossHub={session?.currentHubId === collection.hubId}
    />
  );
}
