import type { Collection } from "./collections.js";
import type { IsoTimestamp } from "./envelope.js";

// A hub holds collections under one name; a person may have a role in several (ADR-0079), and
// sharing also happens per collection (see collections.ts).
export interface HubSummary {
  id: string;
  handle: string;
  name: string;
  description: string | null;
  /** The generated picture's seed (Shuffle); the picture's address changes with it. */
  pictureSeed: number;
  publicCollectionCount: number;
  /** Saves across the hub's public collections. */
  collectionSaves: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

/** A public hub as Discover lists it. */
export type HubCard = Omit<HubSummary, "createdAt" | "updatedAt">;

export interface HubPage {
  hub: HubSummary;
  collections: Collection[];
}

/** How a hub's collections are ordered: most recently updated first, or by name. */
export const hubSorts = ["updated", "name"] as const;
export type HubSort = (typeof hubSorts)[number];

/** The longest hub name Start a hub and Manage › Hub › Profile take. */
export const maxHubNameLength = 60;
/** The longest description a hub's profile takes for a new edit (a longer one is kept until edited). */
export const maxHubDescriptionLength = 500;

/** Start a hub: the hub and its first collection, made together (a hub is never empty). */
export interface StartHubRequest {
  name: string;
  firstCollection: {
    url: string;
    /** Left out, the collection is named with today's date. */
    title?: string;
    visibility?: import("./common.js").Visibility;
  };
}
export interface StartHubResult {
  hubId: string;
  handle: string;
  name: string;
  collectionId: string;
}

/** Choose the hub the person is in (POST /me/current-hub). */
export interface CurrentHubRequest {
  hubId: string;
}

/** A hub's own profile, for those who run it (Manage › Hub › Profile). */
export interface HubProfile {
  id: string;
  handle: string;
  name: string;
  description: string | null;
  pictureSeed: number;
  /** When the handle may change again; null when it may now. */
  handleChangeAvailableAt: IsoTimestamp | null;
  role: import("./operations.js").HubRole;
}

/**
 * Change a hub's profile (PATCH /hubs/:hubId); only the fields sent change. `shuffle` draws the next
 * generated picture.
 */
export interface UpdateHubRequest {
  name?: string;
  description?: string;
  handle?: string;
  shuffle?: true;
}

/** Whether a hub may take a handle; `current` is the hub's own, `retired` one used before. */
export interface HandleAvailability {
  handle: string;
  status: "available" | "current" | "invalid" | "reserved" | "taken" | "retired";
}

/** A row of Manage › Collections: every collection in the hub, whoever can see it. */
export interface HubCollectionRow {
  id: string;
  title: string;
  visibility: import("./common.js").Visibility;
  /** Held by the service (out of sight for everyone outside the hub). */
  held: boolean;
  links: number;
  saves: number;
  updatedAt: IsoTimestamp;
}

/** Manage › Collections: how many the hub holds, and a page of them, recently updated first. */
export interface HubCollectionRows {
  total: number;
  collections: HubCollectionRow[];
}

/** A comment in Manage › Overview's Latest comments. */
export interface HubCommentRow {
  id: string;
  collectionId: string;
  collectionTitle: string;
  body: string;
  author: { id: string; username: string } | null;
  hidden: boolean;
  createdAt: IsoTimestamp;
}

/** Manage › Overview: the hub at a glance and what needs someone. */
export interface HubOverview {
  /** Saves of the hub's collections, all time. */
  saves: number;
  /** Questions with no marked answer. */
  questionsWaiting: number;
  /** The newest of them, whose discussion the line opens until Manage › Comments gathers them. */
  newestWaiting: { collectionId: string; commentId: string } | null;
  /** The person's imports into this hub still waiting for review. */
  importsWaiting: number;
  /** Invitations into the hub sent and not yet accepted (lapsed ones aside). */
  invitationsWaiting: number;
  latestCollections: HubCollectionRow[];
  latestComments: HubCommentRow[];
}

/** One of a hub's people (Manage › Hub › People): its owner, a manager or an editor. */
export interface HubPersonView {
  userId: string;
  name: string;
  username: string;
  role: import("./operations.js").HubRole;
  /** When they took this role (the owner: when the hub started). */
  since: IsoTimestamp;
}

/** An invitation into the hub, waiting (or lapsed: `expiresAt` passed) until its address accepts. */
export interface HubInvitationView {
  id: string;
  email: string;
  role: import("./operations.js").HubMemberRole;
  sentAt: IsoTimestamp;
  expiresAt: IsoTimestamp;
}

/** Manage › Hub › People: the hub's people and its invitations, for everyone in the hub. */
export interface HubPeople {
  hubId: string;
  name: string;
  /** The reader's own role, which decides what they may change here. */
  role: import("./operations.js").HubRole;
  people: HubPersonView[];
  invitations: HubInvitationView[];
}

/** Invite an address into the hub (the owner invites managers and editors; a manager, editors). */
export interface InviteToHubRequest {
  email: string;
  role: import("./operations.js").HubMemberRole;
}

/** Change a member's role (the owner only). */
export interface ChangeHubRoleRequest {
  role: import("./operations.js").HubMemberRole;
}

/** The hub an accepted invitation joined (it becomes the person's current hub). */
export interface AcceptHubInvitationResult {
  hubId: string;
}
