import { type ExportCollection, type ExportLink, groupsOf } from "../export-document";

const html = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// The bookmarks file every browser imports and exports (Netscape's format): a folder per collection,
// a folder inside it per section, each with its description as <DD>; a link carries its tags and
// note as TAGS and NOTE, which Import reads back. References don't travel: they are Ntumie's own.
// Written as its head, a folder per collection, then its foot.
export const BOOKMARKS_HEAD = `${[
  "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
  '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
  "<TITLE>Bookmarks</TITLE>",
  "<H1>ntumie.</H1>",
  "<DL><p>",
].join("\n")}\n`;
export const BOOKMARKS_FOOT = "</DL><p>\n";

const link = (entry: ExportLink, pad: string) =>
  `${pad}<DT><A HREF="${html(entry.url)}" ADD_DATE="${Math.floor(entry.addedAt.getTime() / 1000)}"${
    entry.tags.length ? ` TAGS="${html(entry.tags.join(","))}"` : ""
  }${entry.note ? ` NOTE="${html(entry.note)}"` : ""}>${html(entry.title)}</A>`;
const about = (text: string | undefined, pad: string) =>
  text ? [`${pad}<DD>${html(text.replace(/\r?\n/g, " "))}`] : [];
const folder = (title: string, description: string | undefined, body: string[], pad: string) => [
  `${pad}<DT><H3>${html(title)}</H3>`,
  ...about(description, pad),
  `${pad}<DL><p>`,
  ...body,
  `${pad}</DL><p>`,
];

/** One collection's folder. */
export function bookmarksFolder(collection: ExportCollection): string {
  const lines = folder(
    collection.title,
    collection.description,
    groupsOf(collection).flatMap((group) => {
      const links = group.entries.filter((e): e is ExportLink => e.kind === "link");
      return group.title
        ? folder(
            group.title,
            group.description,
            links.map((l) => link(l, "      ")),
            "    ",
          )
        : links.map((l) => link(l, "    "));
    }),
    "  ",
  );
  return `${lines.join("\n")}\n`;
}
