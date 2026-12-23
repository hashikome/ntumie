import type { DocumentFormat, HubExportFormat } from "@ntumie/types";

// A collection as every export writes it: its links and references in order, first those above any
// section, then each section that holds something (ADR-0076). Only what people added travels, plus
// each link's stored title and page description.

export interface ExportLink {
  kind: "link";
  title: string;
  url: string;
  /** What the page is about, from its metadata. */
  description?: string;
  /** Why it's here, in the curator's words. */
  note?: string;
  tags: string[];
  /** Who added it (their username), when they still have an account. */
  addedBy?: string;
  addedAt: Date;
}

/** A collection this one references; `target` is null when the person can't open it. */
interface ExportReference {
  kind: "reference";
  target: { id: string; title: string } | null;
  note?: string;
}

export type ExportEntry = ExportLink | ExportReference;

export interface ExportSection {
  title: string;
  description?: string;
  entries: ExportEntry[];
}

export interface ExportCollection {
  id: string;
  title: string;
  description?: string;
  visibility: string;
  updatedAt: Date;
  lead: ExportEntry[];
  sections: ExportSection[];
}

/** What a reference says when the person can't open the collection it points to. */
export const UNAVAILABLE = "A collection that isn't available to you.";

export const DOCUMENT_FORMATS: DocumentFormat[] = ["pdf", "docx", "markdown"];
export const HUB_EXPORT_FORMATS: HubExportFormat[] = ["xlsx", "bookmarks", "markdown", "csv"];

export const CONTENT_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  markdown: "text/markdown; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  bookmarks: "text/html; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  zip: "application/zip",
} as const;

export const EXTENSIONS = {
  pdf: "pdf",
  docx: "docx",
  markdown: "md",
  xlsx: "xlsx",
  bookmarks: "html",
  csv: "csv",
  zip: "zip",
} as const;

/** "Starting a kitchen garden" as "starting-a-kitchen-garden"; empty when it has no letters or digits. */
export function slugOf(title: string) {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");
}

/**
 * Each collection's file name in one bundle, by its title: one with no letters or digits, or a
 * title already taken, takes its ID.
 */
export function bundleNames(collections: Array<{ id: string; title: string }>, extension: string) {
  const taken = new Set<string>();
  const names = new Map<string, string>();
  for (const collection of collections) {
    const slug = slugOf(collection.title);
    const base = !slug ? collection.id : taken.has(slug) ? `${slug}-${collection.id}` : slug;
    taken.add(slug || collection.id);
    names.set(collection.id, `${base}.${extension}`);
  }
  return names;
}

/** "starting-a-kitchen-garden.pdf" as "starting-a-kitchen-garden-2026-12-23.pdf". */
export function dated(name: string, day: string) {
  return name.replace(/(\.[a-z0-9]+)$/i, `-${day}$1`);
}

/** The groups of a collection in order: the links above any section (untitled), then each section. */
export function groupsOf(collection: ExportCollection): ExportSection[] {
  return [{ title: "", entries: collection.lead }, ...collection.sections];
}

export type DocumentLine =
  | { kind: "heading"; title: string }
  | { kind: "text"; text: string }
  | { kind: "link"; title: string; url: string; description?: string; note?: string }
  | { kind: "unavailable"; note?: string };

/**
 * A collection as a document reads, line by line: each section's heading and description, then its
 * links; a reference is a link to the collection (`hrefOf` says where), or says it isn't available.
 */
export function documentLines(
  collection: ExportCollection,
  hrefOf: (collectionId: string) => string,
): DocumentLine[] {
  return groupsOf(collection).flatMap((group) => [
    ...(group.title ? [{ kind: "heading" as const, title: group.title }] : []),
    ...(group.description ? [{ kind: "text" as const, text: group.description }] : []),
    ...group.entries.map((entry): DocumentLine => {
      const note = entry.note ? { note: entry.note } : {};
      if (entry.kind === "link")
        return {
          kind: "link",
          title: entry.title,
          url: entry.url,
          ...(entry.description ? { description: entry.description } : {}),
          ...note,
        };
      return entry.target
        ? { kind: "link", title: entry.target.title, url: hrefOf(entry.target.id), ...note }
        : { kind: "unavailable", ...note };
    }),
  ]);
}
