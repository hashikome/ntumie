// An import (Manage › Tools › Import): a bookmarks or CSV file, matched to the hub's collections,
// reviewed once, added in the background and undoable while its Done page can be reached.
export const importSourceKinds = ["bookmarks", "csv"] as const;
export type ImportSourceKind = (typeof importSourceKinds)[number];
export const importStages = ["found", "review", "done"] as const;
export type ImportStage = (typeof importStages)[number];
export type ImportJob = "commit" | "undo";

/**
 * A link's state, worked out when it is read: still being looked up, ready, needing attention (with
 * its reason), added, or left out.
 */
export const importRowStatuses = [
  "checking",
  "ready",
  "attention",
  "imported",
  "left_out",
] as const;
export type ImportRowStatus = (typeof importRowStatuses)[number];
export const importRowReasons = [
  // The address isn't a public web link.
  "invalid_address",
  // The page couldn't be reached: retry, or use the file's title.
  "unreachable",
  // No collection is chosen.
  "no_collection",
  // The chosen collection or section is gone, or can no longer be written into.
  "collection_unavailable",
  "section_unavailable",
  // Already a link in the chosen collection, or earlier in this file for the same collection.
  "already_saved",
  "duplicate",
] as const;
export type ImportRowReason = (typeof importRowReasons)[number];

/** POST imports, as a multipart form: the file, and the hub whose collections it fills. */
export interface ImportCreateRequest {
  hubId: string;
}
export interface ImportRevision {
  version: number;
}

/** Where a link goes: an existing collection or a new one by name. */
export interface ImportTarget {
  collectionId: string | null;
  newCollection: string | null;
}

/** One of the hub's collections a link can go into, with its sections. */
export interface ImportCandidate {
  id: string;
  title: string;
  sections: { id: string; title: string }[];
}

export interface ImportRowView {
  id: string;
  /** The page's title; the file's when it couldn't be reached (fromFile), else the site. */
  title: string;
  fromFile: boolean;
  url: string | null;
  site: string;
  folder: string;
  section: string;
  tags: string[];
  collectionId: string | null;
  newCollection: string | null;
  sectionId: string | null;
  newSection: string | null;
  status: ImportRowStatus;
  reason: ImportRowReason | null;
  /** The collection it was already saved in, for already_saved. */
  savedIn: string | null;
}

export interface ImportFolderFound {
  folder: string;
  /** The collection its links go to (most of them), or a new one by name. */
  collectionId: string | null;
  title: string;
  isNew: boolean;
  /** Links it will add: ready, or still being checked. */
  ready: number;
}

export interface ImportView {
  id: string;
  version: number;
  sourceKind: ImportSourceKind;
  fileName: string;
  stage: ImportStage;
  job: ImportJob | null;
  failedJob: ImportJob | null;
  undoable: boolean;
  createdAt: string;
  expiresAt: string;
  counts: Record<ImportRowStatus, number>;
  /** What we found: links and folders, what each folder matched, what will be skipped. */
  found: {
    links: number;
    folders: ImportFolderFound[];
    /** Folders deeper than a section, folded into their section. */
    folded: string[];
    alreadySaved: number;
    unreachable: number;
  };
  /** Done: where the links went, and what the import made. */
  done: {
    added: number;
    where: { collectionId: string; title: string; links: number }[];
    newCollections: number;
    /** The read setting new collections start with: private on the hub owner's plan, else link. */
    newCollectionsRead: "private" | "link";
  };
  candidates: ImportCandidate[];
}

/** The waiting import Start and Overview show: the newest one not yet finished. */
export interface ImportWaiting {
  id: string;
  sourceKind: ImportSourceKind;
  fileName: string;
  stage: ImportStage;
  ready: number;
  attention: number;
}

export const importRowActions = [
  "collection",
  "section",
  "retry",
  "file_title",
  "leave_out",
  "restore",
] as const;
export type ImportRowAction = (typeof importRowActions)[number];

/** Changes chosen links: where they go, Retry, Use the file's title, Leave out, or back in. */
export interface ImportRowsRequest extends ImportRevision {
  rowIds: string[];
  action: ImportRowAction;
  /** For collection: an existing collection, or a new one by name. */
  collectionId?: string;
  newCollection?: string;
  /** For section: an existing section, a new one by name, or neither (above the sections). */
  sectionId?: string;
  newSection?: string;
}

export interface ImportRowsPage {
  rows: ImportRowView[];
  nextCursor: string | null;
}
