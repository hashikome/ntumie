export interface CaptureLink {
  url: string;
  tags?: string[];
  /** Why this link is here (at most maxNoteLength). */
  note?: string;
}
export interface CaptureRequest {
  operationId: string;
  startedAt: number;
  /** "first", "new", or the id of a collection to save into. */
  destination: string;
  link: CaptureLink;
  /** A section (heading) of the destination collection; the link lands at its end. */
  sectionId?: string;
  /** A new section, after the last one, holding the link (instead of `sectionId`). */
  newSectionTitle?: string;
  /** Signed-out Start names its collection; Save a link never does (the dated default). */
  collectionTitle?: string;
  /** The read setting of a collection created by this save; remembered for the next one. */
  visibility?: import("./common.js").Visibility;
}
export interface CaptureResult {
  collectionId: string;
  resourceId: string;
  /** The link was already in the collection: nothing was added. */
  alreadySaved?: boolean;
}
/** A collection a link can be saved into, with its sections in order. */
export interface CaptureDestination {
  id: string;
  title: string;
  /** The collection the person is on (`here` in the request). */
  here: boolean;
  /** The collection of the person's last save. */
  lastUsed: boolean;
  /** Links in the collection. */
  links: number;
  /** Where the person last saved into here: a section, "above" the sections, or null (never). */
  lastSection: string | null;
  sections: Array<{ id: string; title: string; links: number }>;
}
export interface LinkPreview {
  url: string;
  /** Recognized application collection URL; no ownership or availability implied. */
  collectionHint?: boolean;
  title: string | null;
  /** found: title read. untitled: no title (blocked, slow, none) — still saveable.
   *  no_domain: the host name does not exist, so the address is a typo. */
  status: "found" | "untitled" | "no_domain";
}

// Tags on links and collections: at most 8, each up to 80 characters (ADR-0007).
export const maxTags = 8;
export const maxTagLength = 80;
