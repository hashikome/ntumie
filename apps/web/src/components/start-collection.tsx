import { randomUUID } from "node:crypto";
import { webServerConfig } from "@ntumie/config/web-server";
import type { CaptureDraft } from "../lib/capture-draft";
import { queryValue } from "../lib/http";
import { linkErrors } from "../lib/link-errors";
import { StartCollectionForm } from "./start-collection-form";

// Start a collection signed out (prototype #visitor-start): its first card. Nothing is created
// until the person has signed in or made their account; the draft waits at /start/<id>.
export function StartCollection({
  draft,
  query,
}: {
  draft?: CaptureDraft;
  query: Record<string, string | string[] | undefined>;
}) {
  const notice = queryValue(query.notice);
  return (
    <div className="au au-start">
      <div className="au-col">
        <StartCollectionForm
          draftId={draft?.id ?? randomUUID()}
          title={draft?.collectionTitle ?? queryValue(query.title, 255) ?? ""}
          url={draft?.link.url}
          visibility={draft?.visibility ?? "public"}
          notice={notice}
          linkError={notice ? linkErrors[notice] : undefined}
          origin={webServerConfig().publicOrigin}
        />
      </div>
      <div className="au-mark" aria-hidden="true">
        ntumie.
      </div>
    </div>
  );
}
