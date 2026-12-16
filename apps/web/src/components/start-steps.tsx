import type { CaptureDraft } from "../lib/capture-draft";
import { readSettings } from "../lib/read-settings";
import { Icon } from "./icon";

/** The collection waiting above Start a collection's later steps, with its Edit. */
export function DraftSummary({ draft }: { draft: CaptureDraft }) {
  return (
    <div className="au-draft">
      <Icon name="link" />
      <span>
        <b>{draft.collectionTitle ?? "Saved links (named with today's date)"}</b>
        <small>1 link · {readSettings[draft.visibility ?? "public"].label}</small>
      </span>
      <a href={`/start/${draft.id}`}>
        Edit<span className="sr-only"> your collection</span>
      </a>
    </div>
  );
}
