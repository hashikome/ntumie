import type { ManagedCollectionAction } from "@ntumie/types";

/** Destination for an API-authorized action. Each destination rechecks access. */
export function collectionActionPath(id: string, action: ManagedCollectionAction): string {
  const base = `/c/${id}`;
  switch (action) {
    case "edit":
      // Editing happens in place, in the reader's Editing mode.
      return `${base}?mode=editing`;
    case "add_link":
      return `/capture?collection=${id}`;
    case "hold":
    case "release":
      return `/manage/collections/${id}`;
    default:
      // Open, Share and Delete are the collection's own: its page, its bar's Share and the
      // keeper's toolbar's Delete.
      return base;
  }
}
