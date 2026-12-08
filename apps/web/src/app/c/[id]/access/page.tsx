import { webServerConfig } from "@ntumie/config/web-server";
import type { Collection } from "@ntumie/types";
import type { Metadata } from "next";
import { CollectionFeedback } from "../../../../components/collection-feedback";
import { CollectionShareAccess } from "../../../../components/collection-share-access";
import { FormNotice } from "../../../../components/form-notice";
import { SharePopup } from "../../../../components/share-popup";
import { collectionPath, failure, permalink, queryValue } from "../../../../lib/http";
import { serverRead } from "../../../../lib/server-api";
import { isUuid } from "../../../../lib/validation";

export const metadata: Metadata = { title: "Manage access" };
export const dynamic = "force-dynamic";

// Who can open the collection and its link, for its owner. Reached from the owner's toolbar; slice 2
// reshapes it into the prototype's Manage access.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const token = queryValue(query.s, 512);
  const here = `/c/${id}/access`;
  if (!isUuid(id)) return <CollectionFeedback error={failure("not_found", 404)} returnTo={here} />;
  const result = await serverRead<Collection>(collectionPath(id));
  if (!result.ok) return <CollectionFeedback error={result} returnTo={here} />;
  if (!result.data.capabilities?.canManage)
    return <CollectionFeedback error={failure("forbidden", 403)} returnTo={permalink(id)} />;
  return (
    <section className="reader account-flow">
      <nav className="context">
        <a href={permalink(id)}>{result.data.title}</a>
      </nav>
      <h1>Manage access</h1>
      <FormNotice code={queryValue(query.notice)} />
      {token && result.data.linkSharingEnabled && (
        <>
          <p>Anyone with this link can read the collection. Save it now; it is shown only once.</p>
          <label className="sr-only" htmlFor="new-collection-link">
            The collection's link
          </label>
          <input
            id="new-collection-link"
            className="link-once"
            value={`${webServerConfig().publicOrigin}${permalink(id, token)}`}
            readOnly
          />
          <SharePopup
            title={result.data.title}
            url={`${webServerConfig().publicOrigin}${permalink(id, token)}`}
            text={`${result.data.title}, a collection on ntumie.`}
            target={{ kind: "collection", id }}
            token={token}
            note="Anyone with this link can read it."
            className="btn"
          />
        </>
      )}
      <CollectionShareAccess id={id} returnTo={here} />
    </section>
  );
}
