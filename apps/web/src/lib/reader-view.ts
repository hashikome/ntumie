import type { Resource } from "@ntumie/types";
import { queryValue } from "./http";

// How a reader is looking at a collection, kept in its address so a view can be shared: the mode
// (Editing by default for those who can edit, as the prototype opens it; Compact by default for
// everyone else, its links without their descriptions; Detailed), all in `mode`; the tags that narrow it (together, AND), the words found, Find open, all
// tags shown, and Focus.
export type ReaderView = {
  token?: string;
  compact: boolean;
  editing: boolean;
  /** This reader can edit, so the address without a mode means Editing. */
  editsByDefault: boolean;
  tags: string[];
  q: string;
  find: boolean;
  allTags: boolean;
  focus: boolean;
};

type Query = Record<string, string | string[] | undefined>;

export function readerView(query: Query, canEdit = false): ReaderView {
  const tags = [query.tag ?? []]
    .flat()
    .map((tag) => tag.trim().toLowerCase())
    .filter((tag) => tag && tag.length <= 64);
  const q = (queryValue(query.q, 200) ?? "").trim();
  // `mode` is editing, compact or detailed; without it, the reader's default.
  const mode = queryValue(query.mode);
  const editing = canEdit && (mode === "editing" || !mode);
  return {
    token: queryValue(query.k, 64),
    compact: !editing && mode !== "detailed",
    editing,
    editsByDefault: canEdit,
    tags: [...new Set(tags)].slice(0, 10),
    q,
    find: queryValue(query.find) === "1" || Boolean(q),
    allTags: queryValue(query.tags) === "all",
    focus: queryValue(query.focus) === "1",
  };
}

// The reader's address with some of its view changed.
export function readerHref(id: string, view: ReaderView, change: Partial<ReaderView> = {}) {
  const next = { ...view, ...change };
  const params = new URLSearchParams();
  if (next.token) params.set("k", next.token);
  if (next.editing) {
    if (!next.editsByDefault) params.set("mode", "editing");
  } else if (next.compact) {
    if (next.editsByDefault) params.set("mode", "compact");
  } else params.set("mode", "detailed");
  for (const tag of next.tags) params.append("tag", tag);
  if (next.q) params.set("q", next.q);
  else if (next.find) params.set("find", "1");
  if (next.allTags) params.set("tags", "all");
  if (next.focus) params.set("focus", "1");
  return `/c/${id}${params.size ? `?${params}` : ""}`;
}

/** A web link: what "N links" counts and what takes a note and tags (a reference to another
 * collection takes neither, as in the prototype). */
export const isLink = (item: Resource) => item.kind === "external_link";

const words = (item: Resource) =>
  `${item.title ?? ""} ${item.note ?? ""} ${item.description ?? ""} ${item.siteName ?? ""} ${item.url ?? ""} ${item.linkedCollection?.title ?? ""}`.toLowerCase();

// A link shows when it has every chosen tag and the words found.
export function matcher(tags: string[], q: string) {
  const text = q.toLowerCase();
  return (item: Resource) =>
    tags.every((tag) => item.tags.includes(tag)) && (!text || words(item).includes(text));
}

// The collection's tags, most used first, with how many links carry each.
export function tagCounts(items: Resource[]) {
  const counts = new Map<string, number>();
  for (const item of items)
    for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export type ReaderGroup = { section?: Resource; items: Resource[] };

// Items in order, as the lead (links before the first section) and each section with its links.
export function groupBySection(items: Resource[]): ReaderGroup[] {
  const groups: ReaderGroup[] = [{ items: [] }];
  for (const item of items) {
    if (item.kind === "heading") groups.push({ section: item, items: [] });
    else groups[groups.length - 1].items.push(item);
  }
  return groups;
}

export function siteOf(item: Resource) {
  if (item.siteName) return item.siteName;
  try {
    return new URL(item.url ?? "").hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
