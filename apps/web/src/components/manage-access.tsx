import { webServerConfig } from "@ntumie/config/web-server";
import type { Collection, CollectionAccessList } from "@ntumie/types";
import { permalink } from "../lib/http";
import { serverRead } from "../lib/server-api";
import { ManageAccessPopup } from "./manage-access-popup";

// Manage access (prototype shareHtml): the owner's people and General access, a popup opened from
// the reader toolbar's people icon. The API decides who may see and change it; this only reads.
export async function ManageAccess({
  collection,
  ownerName,
  ownerUsername,
  returnTo,
}: {
  collection: Collection;
  ownerName: string;
  ownerUsername: string;
  returnTo: string;
}) {
  const result = await serverRead<CollectionAccessList>(
    `/api/v1/collections/${collection.id}/shares`,
  );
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
      }}
      owner={{ name: ownerName, username: ownerUsername }}
      access={result.data}
      link={link}
      returnTo={returnTo}
    />
  );
}
