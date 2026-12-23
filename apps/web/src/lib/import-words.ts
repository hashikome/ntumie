import type { ImportRowView, ImportSourceKind } from "@ntumie/types";

export const links = (n: number) => (n === 1 ? "1 link" : `${n.toLocaleString("en")} links`);
/** "1 needs attention", "3 need attention". */
export const needAttention = (n: number) =>
  `${n.toLocaleString("en")} need${n === 1 ? "s" : ""} attention`;

export const importSourceName = (kind: ImportSourceKind) =>
  kind === "bookmarks" ? "Browser bookmarks" : "CSV file";

/** What to do about a link that needs attention, in the words of Review's last column. */
export function attentionText(row: ImportRowView) {
  switch (row.reason) {
    case "already_saved":
      return `Already in ${row.savedIn ?? "that collection"}. It will be skipped unless you choose another collection.`;
    case "duplicate":
      return "Also earlier in this file for the same collection. It will be skipped unless you choose another collection.";
    case "unreachable":
      return "Couldn't reach the page. Retry, or import it with the title from your file.";
    case "no_collection":
      return `No collection matches the folder “${row.folder}”. Choose one, or a new collection.`;
    case "collection_unavailable":
      return "That collection can no longer be added to. Choose another.";
    case "section_unavailable":
      return "That section is no longer in the collection. Choose another.";
    case "invalid_address":
      return "This isn't a public web address, so it can't be saved. Leave it out.";
    default:
      return "";
  }
}
