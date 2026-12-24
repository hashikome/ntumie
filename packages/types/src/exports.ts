import type { IsoTimestamp } from "./envelope.js";

/** One collection as a document, for its keepers: POST /exports answers with the file itself. */
export type DocumentFormat = "pdf" | "docx" | "markdown";
/** Manage › Tools › Export: many collections at once. */
export type HubExportFormat = "xlsx" | "bookmarks" | "markdown" | "csv";

/** A prepared file's format as its email and page say it: "All collections (5), as CSV". */
export const exportFormatPhrases: Record<HubExportFormat | "zip", string> = {
  xlsx: "an Excel workbook",
  bookmarks: "browser bookmarks",
  markdown: "Markdown",
  csv: "CSV",
  zip: "a zip file",
};

export interface DocumentExportRequest {
  collectionId: string;
  format: DocumentFormat;
  /** The browser's zone, for the date in the file's name when the person's setting is Automatic. */
  timeZone?: string;
}

/**
 * POST /exports/hub: a hub's collections, for its owner and managers. Up to 1,000 links the answer
 * is the file (200); a bigger export is prepared (202, an `ExportJob`) and emailed. One holding a
 * collection of more than 5,000 rows, or 1,000,000 bytes of text, is refused (413).
 */
export interface HubExportRequest {
  /** The hub Manage shows; its owner and managers export it. */
  hubId: string;
  format: HubExportFormat;
  /** The collections, all in that hub; every collection of the hub when left out. */
  collectionIds?: string[];
  /** Also the collections they reference that the person can open, one level (default false). */
  refs?: boolean;
  timeZone?: string;
}

/**
 * POST /exports/data: a new copy of everything that is the person's (Download your data), prepared
 * and emailed as one zip (202, an `ExportJob` of kind data). One is kept at a time; asking again
 * replaces it, and while one is being prepared answers with that one. Two a day (429 beyond).
 * GET /exports/data answers with the kept copy, or null.
 */
export interface DataExportRequest {
  /** The browser's zone, for the date in the file's name when the person's setting is Automatic. */
  timeZone?: string;
}

/** A hub's export: one of its formats, never the data export's zip. */
export type HubExportJob = ExportJob & { kind: "export"; format: HubExportFormat };

/** A prepared file: listed under Recent exports for 7 days, downloaded only by its owner. */
export interface ExportJob {
  id: string;
  kind: "export" | "data";
  /** What it holds ("All collections (5)"). */
  label: string;
  format: HubExportFormat | "zip";
  state: "preparing" | "ready" | "failed";
  /** Set once it is ready. */
  fileName: string | null;
  size: number | null;
  createdAt: IsoTimestamp;
  expiresAt: IsoTimestamp;
}

/** A collection Manage › Export offers, with what it needs to count the choice. */
export interface HubExportChoice {
  id: string;
  title: string;
  links: number;
  /** The collections of the hub it references that the person can open. */
  references: string[];
}

/** GET /exports/hub?hubId=: Manage › Export, for the hub's owner and managers. */
export interface HubExportPage {
  /** The hub's collections, most recently updated first. */
  collections: HubExportChoice[];
  /** The person's prepared exports of this hub, for their 7 days, newest first. */
  recent: HubExportJob[];
}
