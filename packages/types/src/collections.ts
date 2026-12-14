import type { ShareRole, Visibility } from "./common.js";
import type { IsoTimestamp } from "./envelope.js";

export interface Collection {
  hub?: {
    id: string;
    handle: string;
    name: string;
    owner?: import("./envelope.js").PersonRef | null;
  };
  // Who created the collection (immutable provenance). Present on single-collection
  // reads; null if unavailable.
  creator?: import("./envelope.js").PersonRef | null;
  // Everyone who has shaped its content, most recent first (up to five), and
  // how many there are. Present on single-collection reads.
  contributors?: { people: import("./envelope.js").PersonRef[]; total: number };
  /**
   * canManage: the owner; canEdit: a contributor (owner or contributor) who may change it now.
   * readOnly: the viewer keeps it (owner or contributor), but it's a private collection on the free
   * plan, so nobody changes its content or adds people until it's public or link-only (canEdit false).
   */
  capabilities?: { canManage: boolean; canEdit: boolean; readOnly?: boolean };
  restriction?: { reason: import("./operations.js").OperationReason; supportUrl: string };
  /** Listings (Discover, hub pages): how many sections and resources it holds. */
  sectionCount?: number;
  resourceCount?: number;
  /** Listings: how many people saved it. */
  saveCount?: number;
  id: string;
  hubId: string;
  title: string;
  description: string | null;
  /** Unique tags on this collection’s own items, most-used first, alphabetical ties. Stored relation, read-only. */
  tags: string[];
  visibility: Visibility;
  /** The link-only key (`?k=`), for anyone who may read a link-only collection; null otherwise. */
  linkKey: string | null;
  version: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface SharedCollection extends Collection {
  shareRole: ShareRole;
}

/**
 * A saved collection: the collection itself while the person may read it; once they can't, only
 * what they saw (the title as they last saw it) and when they saved it, nothing live.
 */
export type SavedCollection =
  | (Collection & { savedAt: IsoTimestamp; available: true })
  | { id: string; title: string; savedAt: IsoTimestamp; available: false };

export interface CollectionShareView {
  userId: string;
  displayName: string;
  username: string;
  email: string;
  role: ShareRole;
}

/** An invitation still waiting for its address to accept (the address has no account yet). */
export interface CollectionInvitationView {
  id: string;
  email: string;
  role: ShareRole;
  expiresAt: IsoTimestamp;
}

/** People with access to a collection: those added, and invitations still open. */
export interface CollectionAccessList {
  people: CollectionShareView[];
  invitations: CollectionInvitationView[];
}

export interface CreateCollectionRequest {
  title: string;
  description?: string;
  visibility?: Visibility;
}

export interface UpdateCollectionRequest {
  version: number;
  title?: string;
  description?: string;
  visibility?: Visibility;
}

/** Reset link: a new key; the old link stops working. */
export interface LinkResetResult {
  collectionId: string;
  linkKey: string;
}

/** Add people by email: an account is added at once, any other address is invited; both get the email. */
export interface CreateShareRequest {
  emails: string[];
  role?: ShareRole;
  /** The person's own words in the email. */
  message?: string;
}

export interface CreateShareResult {
  collectionId: string;
  added: string[];
  invited: string[];
}

export interface UpdateShareRequest {
  role: ShareRole;
}

/** The invited address's session accepts the invitation in its email link. */
export interface AcceptCollectionInvitationRequest {
  token: string;
}

export interface AcceptCollectionInvitationResult {
  collectionId: string;
}

/** The most addresses one Add people sends to. */
export const maxShareEmails = 20;
/** The longest message an invitation carries. */
export const maxShareMessageLength = 1000;

// Current collaborators in the authenticated owner's hub, not service accounts.
export interface HubPerson {
  userId: string;
  username: string;
  collectionCount: number;
}

export type ManagedCollectionAction =
  | "open"
  | "edit"
  | "add_link"
  | "share"
  | "delete"
  | "hold"
  | "release";

export interface ManagedCollection {
  id: string;
  hubId: string;
  hubHandle: string;
  /** Null when only moderation metadata is available. */
  title: string | null;
  visibility: Visibility | null;
  held: boolean;
  updatedAt: IsoTimestamp | null;
  availableActions: ManagedCollectionAction[];
}

export interface CollectionImpactRequest {
  impactToken?: string;
}

export interface CollectionImpact {
  token: string;
  referenceCount: number;
  collections: {
    collectionId: string;
    title: string;
    referenceCount: number;
  }[];
}

/**
 * Designed features that are not built yet. Using one records interest
 * (POST /api/v1/interest) and the client says it is on the way.
 */
export const interestFeatures = [
  "subscriptions",
  "communities",
  "private_collections",
  "hub_picture",
] as const;
export type InterestFeature = (typeof interestFeatures)[number];

/** A tag on public collections, with how many use it. */
export interface PopularTag {
  name: string;
  collections: number;
}

/** Discover's Everything view in one read. */
export interface DiscoverOverview {
  popular: Collection[];
  hubs: import("./hubs.js").HubCard[];
  newest: Collection[];
  tags: PopularTag[];
}

/**
 * The reader's map: the hub (when the viewer may see it) and its collections the reader can see,
 * the open one's sections, and whether the reader saved it. Visitors get public collections plus
 * the one they are reading; owners get every collection; a hub that is not public is left out.
 */
export interface CollectionOutline {
  hub: { id: string; handle: string; name: string } | null;
  collections: Array<{ id: string; title: string; current: boolean; visibility: Visibility }>;
  sections: Array<{ id: string; title: string }>;
  saved: boolean;
}

/** The longest collection description, in characters. */
export const maxDescriptionLength = 5000;
