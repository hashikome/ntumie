import type { IsoTimestamp } from "./envelope.js";

/** One collection as a document, for its keepers: POST /exports answers with the file itself. */
export type DocumentFormat = "pdf" | "docx" | "markdown";
/** Manage › Tools › Export: many collections at once. */
export type HubExportFormat = "xlsx" | "bookmarks" | "markdown" | "csv";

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
