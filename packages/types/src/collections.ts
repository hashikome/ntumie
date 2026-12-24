import type { ShareRole, Visibility } from "./common.js";
import type { IsoTimestamp, PersonRef } from "./envelope.js";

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
  /**
   * Everyone who can edit it: the hub's owner, managers and editors, then its own contributors.
   * Present on single-collection reads.
   */
  keepers?: CollectionKeeper[];
  /**
   * canManage: those who run the hub (owner, managers); canDelete: they, and an editor for a
   * collection they made; canEdit: anyone who keeps it (a hub role or a contributor) and may change
   * it now. readOnly: the viewer keeps it, but it's a private collection on its hub owner's free
   * plan, so nobody changes its content or adds people until it's public or link-only (canEdit false).
   */
  capabilities?: {
    canManage: boolean;
    canDelete: boolean;
    canEdit: boolean;
    readOnly?: boolean;
    /** For those who run the hub: whether its owner is on the premium plan (private needs it). */
    premiumHub?: boolean;
  };
  restriction?: { reason: string; supportUrl: string };
  /** Single-collection reads: the viewer may report it (it's readable by anyone, and not theirs). */
  reportable?: boolean;
  /** Single-collection reads: when the viewer reported it, while their report is open. */
  reportedAt?: IsoTimestamp | null;
  /** Listings (Discover, hub pages): how many sections and resources it holds. */
  sectionCount?: number;
  resourceCount?: number;
  /** Listings: how many readers saved it (ADR-0083). */
  saveCount?: number;
  /** Listings for a signed-in viewer: whether they saved it, and whether it's in a hub they keep. */
  viewer?: { saved: boolean; yours: boolean };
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

/** Someone who can edit a collection, by their role; their name links to `hubId` (the oldest hub they own). */
export interface CollectionKeeper extends PersonRef {
  role: import("./operations.js").HubRole | "contributor";
  hubId: string | null;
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

/** One of the hub's people, listed above a collection's own (their role is fixed here). */
export interface CollectionHubPersonView {
  userId: string;
  displayName: string;
  username: string;
  role: import("./operations.js").HubRole;
}

/**
 * People with access to a collection: the hub's people by their role, then those added who aren't in
 * the hub, and invitations still open.
 */
export interface CollectionAccessList {
  hubPeople: CollectionHubPersonView[];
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

export interface CollectionImpactRequest {
  impactToken?: string;
  /**
   * Delete both: the hub's last collection goes only with its hub, by its owner (ADR-0079). The hub
   * starts its 30 days and the collection stays in it until then.
   */
  withHub?: boolean;
}

export interface CollectionImpact {
  token: string;
  /** The hub's last collection: deleting it deletes the hub (its owner only), or nothing. */
  lastInHub: {
    hubId: string;
    hubName: string;
    ownerName: string;
    owner: boolean;
    subscriberCount: number;
  } | null;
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
export const interestFeatures = ["communities", "private_collections", "hub_picture"] as const;
export type InterestFeature = (typeof interestFeatures)[number];

/** A tag on public collections, with how many use it. */
export interface PopularTag {
  name: string;
  collections: number;
}

/** Discover's Everything view in one read. */
/** For you: a public collection sharing tags with one the viewer saved, and that save. */
export interface ForYouPick {
  collection: Collection;
  /** The saved collection that led here, by the title the viewer saved it under. */
  because: { collectionId: string; title: string };
}

export interface DiscoverOverview {
  /** Signed in: up to 3 picks; empty otherwise. */
  forYou: ForYouPick[];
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
