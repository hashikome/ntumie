import type { ResourceKind } from "./common.js";
import type { IsoTimestamp } from "./envelope.js";

export interface Resource {
  id: string;
  collectionId: string;
  kind: ResourceKind;
  url?: string;
  linkedCollectionId: string | null;
  /** Viewer-authorized destination metadata; null means unavailable. */
  linkedCollection?: {
    id: string;
    title: string;
    description: string | null;
    /** Its links (sections and references aren't counted): "Collection · 4 links". */
    linkCount: number;
  } | null;
  /** Recognized application collection URL; no ownership or availability implied. */
  collectionHint?: boolean;
  /**
   * A link's title from its page (null until looked up), a section's text, or
   * a readable reference's target title. Never an input for links.
   */
  title: string | null;
  /** Fetched link description or authored section context; null for references. */
  description: string | null;
  siteName: string | null;
  /** Who added the item; null when unknown (added before attribution). */
  addedBy: import("./envelope.js").PersonRef | null;
  /** A contributor's context for a link (why it is here); null for sections. */
  note: string | null;
  tags: string[];
  position: number;
  version: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

// A link's title is resolved by the server, never sent.
export interface CreateExternalResourceRequest {
  url: string;
  tags?: string[];
  note?: string;
  position: number;
}

// What people add is editable; a link's or reference's own content is fixed.
export interface UpdateResourceRequest {
  version: number;
  /** A section's title, only for sections (at least one non-space character, at most 255). */
  title?: string;
  tags?: string[];
  position?: number;
  /** Optional authored context, only for sections; empty string clears it. */
  description?: string;
  /** A link's note (at most maxNoteLength); empty string clears it. */
  note?: string;
}

/** Longest note on a link. */
export const maxNoteLength = 280;

export interface ReorderResourcesRequest {
  items: Array<{ resourceId: string; position: number; version: number }>;
}

export interface CreateCollectionResourceRequest {
  linkedCollectionId: string;
  tags?: string[];
  position: number;
}
export interface CreateHeadingResourceRequest {
  title: string;
  description?: string;
  /** Start the section at this item and take the lines after it; both or neither. Without them
   * the section starts empty at the end. */
  firstItemId?: string;
  firstItemVersion?: number;
}

/** Move an item (or a section with its items). Omit destination to append. */
export interface MoveResourceRequest {
  version: number;
  direction?: "up" | "down";
  beforeId?: string;
  beforeVersion?: number;
}
