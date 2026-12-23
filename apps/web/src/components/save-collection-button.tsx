import { Icon } from "./icon";

/**
 * Save and Saved on a Discover card (prototype discover.js): a plain form, so it works before the
 * page's script. Signed out, it signs in first and then saves.
 */
export function SaveCollectionButton({
  id,
  title,
  saved,
  returnTo,
}: {
  id: string;
  title: string;
  saved: boolean;
  returnTo: string;
}) {
  return (
    <form action="/forms/collection-save" method="post" className="inline-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="saved" value={String(saved)} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <button
        className="btn quiet sm dc-save"
        type="submit"
        aria-pressed={saved}
        aria-label={saved ? `Saved: ${title}` : `Save ${title}`}
      >
        <Icon name="bookmark" />
        {saved ? "Saved" : "Save"}
      </button>
    </form>
  );
}
