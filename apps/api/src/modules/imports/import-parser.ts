import { maxTagLength, maxTags } from "@ntumie/types";
import { Parser } from "htmlparser2";
import { appError } from "../../common/errors/app-exception";
import { normalizeTags } from "../../common/utils/tags.util";
import { publicLinkUrl } from "../../common/utils/url.util";

export const IMPORT_BYTES = 10 * 1024 * 1024;
export const IMPORT_ROWS = 5000;

// Browser-owned containers mean nothing in Ntumie: a link in "Bookmarks bar › Recipes" is in Recipes.
const browserWrappers = new Set([
  "bookmarks bar",
  "bookmarks toolbar",
  "bookmarks menu",
  "other bookmarks",
  "mobile bookmarks",
  "unfiled bookmarks",
  "favorites bar",
  "other favorites",
]);
// Where links outside any folder go, as a browser names them.
const LOOSE_BOOKMARKS = "Bookmarks";
const LOOSE_CSV = "Imported";

/** A link as the file has it: where it was, and what the person wrote about it. */
interface ParsedLink {
  address: string;
  fileTitle: string;
  folder: string;
  section: string;
  folded: string;
  tags: string[];
  note: string;
  sourceLocation: string;
}
export interface ParsedImport {
  sourceKind: "bookmarks" | "csv";
  links: ParsedLink[];
  /** Descriptions by folder, and by folder then section. */
  descriptions: ImportDescriptions;
  /** Sections the file lists with no links. */
  emptySections: { folder: string; section: string }[];
}

export type ImportDescriptions = {
  collections: Record<string, string>;
  sections: Record<string, Record<string, string>>;
};
// Keyed by the file's own folder names, so a folder called "__proto__" must stay a plain key:
// dictionaries have no prototype, and reads take only a key the dictionary holds itself.
const dictionary = <T>(): Record<string, T> => Object.create(null);
const own = <T>(d: Record<string, T> | undefined, key: string) =>
  d && Object.hasOwn(d, key) ? d[key] : undefined;
const noDescriptions = (): ImportDescriptions => ({
  collections: dictionary(),
  sections: dictionary(),
});
/** A collection's description, the first one the file gives it. */
const describeCollection = (d: ImportDescriptions, folder: string, text: string) => {
  if (!Object.hasOwn(d.collections, folder)) d.collections[folder] = text;
};
/** A section's description, the first one the file gives it. */
const describeSection = (d: ImportDescriptions, folder: string, section: string, text: string) => {
  if (!Object.hasOwn(d.sections, folder)) d.sections[folder] = dictionary();
  if (!Object.hasOwn(d.sections[folder], section)) d.sections[folder][section] = text;
};
export const collectionAbout = (d: Partial<ImportDescriptions>, folder: string) =>
  own(d.collections, folder);
export const sectionAbout = (d: Partial<ImportDescriptions>, folder: string, section: string) =>
  own(own(d.sections, folder), section);
// Cells and names are cut to what their columns hold, so a long one never fails a batch later.
const cut = (text: string, length: number) => text.replace(/\s+/g, " ").trim().slice(0, length);
const tagsOf = (values: string[]) =>
  normalizeTags(values.map((t) => t.trim().slice(0, maxTagLength)).filter(Boolean)).slice(
    0,
    maxTags,
  );

// A bounded RFC 4180 state machine: quoted commas, escaped quotes and newlines inside quotes. A
// malformed quote is refused rather than shifting every later cell.
export function csvRecords(text: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false,
    ended = false;
  const finish = () => {
    row.push(cell);
    cell = "";
    ended = false;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          ended = true;
        }
      } else cell += ch;
    } else if (ch === '"') {
      if (cell || ended) throw appError("invalid_import");
      quoted = true;
    } else if (ch === ",") finish();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      finish();
      if (row.some((v) => v.trim())) records.push(row);
      row = [];
      if (records.length > IMPORT_ROWS * 2 + 1) throw appError("import_too_many_links");
    } else {
      if (ended && ch.trim()) throw appError("invalid_import");
      if (!ended) cell += ch;
    }
    if (row.length > 100) throw appError("invalid_import");
  }
  if (quoted) throw appError("invalid_import");
  finish();
  if (row.some((v) => v.trim())) records.push(row);
  return records;
}

// Export writes a cell a spreadsheet would run as a formula with a leading ' (exports.md); it comes
// back without it.
const unguard = (text: string) => (/^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text);

// The columns Export writes, matched by name in any order; only url is needed, others are ignored.
// The names other tools use for the same columns are read too.
const columns: Record<string, RegExp> = {
  url: /^(url|link|href|address)$/,
  title: /^(title|name)$/,
  collection: /^(collection|folder)$/,
  collectionDescription: /^collection[ _]description$/,
  section: /^section$/,
  sectionDescription: /^section[ _]description$/,
  tags: /^(tags?|labels?)$/,
  note: /^(note|notes)$/,
};

function parseCsv(text: string): ParsedImport {
  const [header, ...records] = csvRecords(text);
  const keys = (header ?? []).map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(
    Object.entries(columns).map(([name, re]) => [name, keys.findIndex((k) => re.test(k))]),
  ) as Record<keyof typeof columns, number>;
  if (at.url < 0) throw appError("import_no_links");
  const result: ParsedImport = {
    sourceKind: "csv",
    links: [],
    descriptions: noDescriptions(),
    emptySections: [],
  };
  records.forEach((cells, index) => {
    const cell = (name: keyof typeof columns) =>
      at[name] < 0 ? "" : unguard((cells[at[name]] ?? "").trim());
    const folder = cut(cell("collection"), 255) || LOOSE_CSV;
    const section = cut(cell("section"), 255);
    const folderAbout = cut(cell("collectionDescription"), 2000);
    const sectionAbout = cut(cell("sectionDescription"), 500);
    // Descriptions repeat on every row of their collection or section: the first one counts.
    if (folderAbout) describeCollection(result.descriptions, folder, folderAbout);
    if (section && sectionAbout)
      describeSection(result.descriptions, folder, section, sectionAbout);
    const address = cell("url");
    if (!address) {
      if (section) result.emptySections.push({ folder, section });
      return;
    }
    result.links.push({
      address: address.slice(0, 8192),
      fileTitle: cut(cell("title"), 255),
      folder,
      section,
      folded: "",
      tags: tagsOf(cell("tags").split(/[;|]/)),
      note: cut(cell("note"), 280),
      sourceLocation: `Row ${index + 2}`,
    });
  });
  return result;
}

function parseBookmarks(text: string): ParsedImport {
  const result: ParsedImport = {
    sourceKind: "bookmarks",
    links: [],
    descriptions: noDescriptions(),
    emptySections: [],
  };
  // The open folders, by name; a browser's wrapper at the top is opened as null and never counts.
  const path: (string | null)[] = [];
  let heading: string | null = null,
    wrapper = false,
    pending: { name: string | null } | null = null,
    anchor: { href: string; tags: string; note: string; text: string } | null = null,
    // What a <DD> describes: the folder just named, or a link (whose fetched description is not kept).
    describes: "folder" | "link" | null = null,
    about: string | null = null,
    lastFolder: string[] | null = null;
  const named = () => path.filter((p): p is string => p !== null);
  // Sections that hold a link, so one that closes without any is kept as an empty section.
  const filled = new Set<string>();
  const finishAbout = () => {
    if (about === null) return;
    const text = cut(about, 2000);
    if (text && describes === "folder" && lastFolder) {
      const [folder, section] = lastFolder;
      if (lastFolder.length === 1) describeCollection(result.descriptions, folder, text);
      else if (lastFolder.length === 2)
        describeSection(result.descriptions, folder, section, cut(text, 500));
    }
    about = null;
  };
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        finishAbout();
        if (name === "h3") {
          heading = "";
          wrapper = attrs.personal_toolbar_folder === "true";
        } else if (name === "dl") {
          if (path.length > 64) throw appError("invalid_import");
          // A list with no heading before it (the file's own outer list) adds no folder.
          path.push(pending ? pending.name : null);
          pending = null;
        } else if (name === "a") {
          anchor = {
            href: attrs.href ?? "",
            tags: attrs.tags ?? "",
            note: attrs.note ?? "",
            text: "",
          };
        } else if (name === "dd") {
          about = "";
        }
      },
      ontext(value) {
        if (heading !== null) heading += value;
        else if (anchor) anchor.text += value;
        else if (about !== null) about += value;
      },
      onclosetag(name) {
        if (name === "h3" && heading !== null) {
          const title = cut(heading, 255) || "Untitled folder";
          const top = named().length === 0;
          const isWrapper = top && (wrapper || browserWrappers.has(title.toLowerCase()));
          pending = { name: isWrapper ? null : title };
          heading = null;
          wrapper = false;
          describes = "folder";
          lastFolder = isWrapper ? null : [...named(), title];
        } else if (name === "dl") {
          finishAbout();
          const folders = named();
          if (path.pop() && folders.length === 2 && !filled.has(folders.join("\u0000")))
            result.emptySections.push({ folder: folders[0], section: folders[1] });
          pending = null;
        } else if (name === "a" && anchor) {
          const folders = named();
          if (result.links.length >= IMPORT_ROWS) throw appError("import_too_many_links");
          result.links.push({
            address: anchor.href.trim().slice(0, 8192),
            fileTitle: cut(anchor.text, 255),
            folder: folders[0] ?? LOOSE_BOOKMARKS,
            section: folders[1] ?? "",
            folded: cut(folders.slice(2).join(" › "), 1000),
            tags: tagsOf(anchor.tags.split(",")),
            note: cut(anchor.note, 280),
            sourceLocation: `Bookmark ${result.links.length + 1}`,
          });
          if (folders.length >= 2) filled.add(folders.slice(0, 2).join("\u0000"));
          anchor = null;
          describes = "link";
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.end(text);
  return result;
}

/**
 * A bookmarks file (Chrome, Edge, Firefox, Safari, or Export's) or a CSV, into links: a top folder is
 * a collection, a folder inside it a section, and deeper folders fold into their section.
 */
export function parseImport(input: string): ParsedImport {
  if (Buffer.byteLength(input) > IMPORT_BYTES) throw appError("payload_too_large");
  if (input.includes("\0")) throw appError("invalid_import");
  const text = input.replace(/^\uFEFF/, "");
  // A pattern that can't run past the next tag, so a file of unclosed "<a " stays linear.
  const bookmarks = /<!DOCTYPE\s+NETSCAPE-Bookmark-file|<a\s[^<>]{0,2048}href=/i.test(
    text.slice(0, 1_000_000),
  );
  const parsed = bookmarks ? parseBookmarks(text) : parseCsv(text);
  if (!parsed.links.length) throw appError("import_no_links");
  // A section named twice, or one with links after all, is made once, with its links.
  const key = (folder: string, section: string) =>
    `${folder.toLocaleLowerCase()}\u0000${section.toLocaleLowerCase()}`;
  const filled = new Set(
    parsed.links.flatMap((l) => (l.section ? [key(l.folder, l.section)] : [])),
  );
  const seen = new Set<string>();
  parsed.emptySections = parsed.emptySections.filter(({ folder, section }) => {
    const k = key(folder, section);
    if (filled.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Each empty section is a row of the file's own, so it counts toward the same limit.
  if (parsed.links.length + parsed.emptySections.length > IMPORT_ROWS)
    throw appError("import_too_many_links");
  return parsed;
}

/** A link's address as Ntumie saves it, or why it can't be. */
export function importAddress(address: string): { url: string | null; failure: string | null } {
  if (address.length > 2048) return { url: null, failure: "url_too_long" };
  if ([...address].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127))
    return { url: null, failure: "invalid_address" };
  try {
    const parsed = new URL(address);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    )
      return { url: null, failure: "invalid_address" };
    const url = publicLinkUrl(address);
    return url.length > 2048 ? { url: null, failure: "url_too_long" } : { url, failure: null };
  } catch {
    return { url: null, failure: "invalid_address" };
  }
}

// A folder matches a collection when every word of its name starts a word of the title, a plural or
// not ("Seeds" matches "Seed starting indoors", "Compost" matches "Composting at home"). Words are
// letters and digits in any script; one- and two-letter words don't count.
const words = (text: string) =>
  text
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => [...w].length > 2);
export function folderMatches(folder: string, title: string) {
  const want = words(folder),
    have = words(title);
  return (
    want.length > 0 &&
    want.every((w) => {
      const stem = w.endsWith("s") ? w.slice(0, -1) : w;
      return have.some((x) => x.startsWith(stem));
    })
  );
}
/** The collection a folder goes into: the one titled exactly as it is, else the one it matches. */
export function matchCollection<T extends { title: string }>(folder: string, collections: T[]) {
  const name = folder.toLocaleLowerCase();
  return (
    collections.find((c) => c.title.toLocaleLowerCase() === name) ??
    collections.find((c) => folderMatches(folder, c.title))
  );
}
