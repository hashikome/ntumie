import type { Collection } from "./collections.js";
import type { IsoTimestamp } from "./envelope.js";
import type { ReaderCount } from "./reading.js";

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
  /** People subscribed to the hub: public, exact. */
  subscriberCount: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

/** A public hub as Discover lists it. */
export type HubCard = Omit<HubSummary, "createdAt" | "updatedAt">;

export interface HubPage {
  hub: HubSummary;
  collections: Collection[];
  /**
   * Where the hub stands, for the people in it only (null for everyone else, who never see a
   * hidden or deleting hub): hidden by its owner, or deleted and purged at `deleteAfter`.
   */
  state: HubState | null;
  /** The viewer may report the hub: they're not in it, and it isn't the product's own. */
  reportable: boolean;
  /** When the viewer reported the hub, while their report is open (Report then says so). */
  reportedAt: IsoTimestamp | null;
  /** Whether the signed-in viewer subscribes (null signed out, and for the hub's own people). */
  subscribed: boolean | null;
}

/** A hub's own state, as its people see it. */
export interface HubState {
  hidden: boolean;
  /** Held by the service's team, with its reason: out of sight for everyone outside the hub. */
  held: { reason: string } | null;
  /** Set while the hub is deleted and restorable (only its owner sees it then). */
  deleteAfter: IsoTimestamp | null;
}

/** How a hub's collections are ordered: most recently updated first, or by name. */
export const hubSorts = ["updated", "name"] as const;
export type HubSort = (typeof hubSorts)[number];

/** A deleted hub waits this many days, restorable by its owner, before it is purged. */
export const hubDeletionDays = 30;
/** Days between two changes of a hub's handle. */
export const handleChangeDays = 30;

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
  /** For a manager or editor: the owner's name, who alone changes the handle. */
  ownerName: string | null;
  state: HubState;
  /** How many collections the hub holds, and how many subscribe to it, which Delete hub names. */
  collectionCount: number;
  subscriberCount: number;
}

/** Delete hub (DELETE /hubs/:hubId, its owner only): the hub's handle, typed to confirm. */
export interface DeleteHubRequest {
  handle: string;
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
  /** Who started it; null once their account is gone. */
  madeBy: { id: string; name: string } | null;
  links: number;
  saves: ReaderCount;
  /** Views over the last 28 days (Overview's latest collections only). */
  views28?: number;
  updatedAt: IsoTimestamp;
}

/** Manage › Collections: how many the hub holds, and a page of them, recently updated first. */
export interface HubCollectionRows {
  total: number;
  /** How many the search leaves. */
  matching: number;
  collections: HubCollectionRow[];
}

/**
 * Where a discussion stands: a question (one with a "?") waits until one of its visible replies is
 * marked as the answer; one without is a comment; hidden is hidden from readers, whatever its answer.
 */
export type HubCommentState = "waiting" | "answered" | "comment" | "hidden";

/** A discussion (a question and its replies) in Manage › Comments and Overview's Latest comments. */
export interface HubCommentRow {
  id: string;
  collectionId: string;
  collectionTitle: string;
  body: string;
  author: { id: string; username: string } | null;
  state: HubCommentState;
  /** Its replies the hub's people see (hidden ones included, deleted ones not). */
  replies: number;
  createdAt: IsoTimestamp;
}

/** Manage › Comments: a page of the hub's discussions, newest first, and how many each state holds. */
export interface HubComments {
  /** Every collection of the hub, for the collection select. */
  collections: { id: string; title: string }[];
  /** Across the hub's collections, whichever collection or state the page shows; plain comments
   * have no segment of their own (they show under All). */
  counts: { all: number } & Record<Exclude<HubCommentState, "comment">, number>;
  /** How many the search, collection and state leave. */
  matching: number;
  comments: HubCommentRow[];
}

/** Manage › Overview: the hub at a glance and what needs someone. */
export interface HubOverview {
  /** Saves of the hub's collections, all time. */
  saves: ReaderCount;
  /** Views of its collections over the last 28 days, and how many collections it has. */
  views28: number;
  collections: number;
  /** Subscribers now, and the net change over the last 28 days. */
  subscribers: number;
  subscribersNet28: number;
  /** Questions with no marked answer (Manage › Comments' Waiting). */
  questionsWaiting: number;
  /** The person's imports into this hub still waiting for review. */
  importsWaiting: number;
  /** Invitations into the hub sent and not yet accepted (lapsed ones aside). */
  invitationsWaiting: number;
  /** The owner's transfer of the hub, waiting for its manager to accept (the owner only). */
  transferTo: { userId: string; name: string } | null;
  latestCollections: HubCollectionRow[];
  latestComments: HubCommentRow[];
}

/** A collection someone was given, in Manage › Access: their access, or their hub role's. */
export interface HubAccessGrant {
  collectionId: string;
  title: string;
  /** Null for the hub's managers and editors: their hub role covers it and is fixed here. */
  role: import("./common.js").ShareRole | null;
  /** Set for an invitation not yet accepted: its access changes or goes through it. */
  invitationId: string | null;
}

/**
 * Someone with access to the hub's collections, by person: an account (with the hub role it holds,
 * if any) or an address invited and not yet joined.
 */
export interface HubAccessPerson {
  /** The account's id, or the invited address. */
  key: string;
  userId: string | null;
  name: string;
  /** Null for an invited address. */
  username: string | null;
  hubRole: import("./operations.js").HubMemberRole | null;
  grants: HubAccessGrant[];
}

/** A link-only collection, with its link for those who run the hub. */
export interface HubLinkShare {
  id: string;
  title: string;
  linkKey: string;
  version: number;
}

/**
 * Manage › Access: who has access across the hub's collections (or one of them), and those shared by
 * link. `collections` lists every collection of the hub for the filter.
 */
export interface HubAccess {
  collections: { id: string; title: string }[];
  /** The collection the page is filtered to, or null for the whole hub. */
  collection: { id: string; title: string } | null;
  people: HubAccessPerson[];
  links: HubLinkShare[];
}

/** One of a hub's people (Manage › Hub › People): its owner, a manager or an editor. */
export interface HubPersonView {
  userId: string;
  name: string;
  username: string;
  role: import("./operations.js").HubRole;
  /** When they took this role (the owner: when they became the owner). */
  since: IsoTimestamp;
  /** How many of the hub's collections they made, and when they last added one or an item. */
  collections: number;
  lastActiveAt: IsoTimestamp | null;
  /** Who sent the invitation they accepted, and when they joined; null for the owner. */
  invitedBy: import("./operations.js").InvitedBy | null;
  /** False for someone whose account isn't active; only those who run the hub are told. */
  active: boolean;
}

/** An invitation into the hub: waiting, or expired or revoked within the last 30 days. */
export interface HubInvitationView {
  id: string;
  email: string;
  role: import("./operations.js").HubMemberRole;
  sentAt: IsoTimestamp;
  expiresAt: IsoTimestamp;
  state: import("./operations.js").InvitationState;
  revokedAt: IsoTimestamp | null;
  /** What the reader may do: Resend, and Revoke while it waits. */
  actions: ("resend" | "revoke")[];
}

/** Manage › Hub › People: the hub's people and its invitations, for everyone in the hub. */
export interface HubPeople {
  hubId: string;
  name: string;
  /** The reader's own role, which decides what they may change here. */
  role: import("./operations.js").HubRole;
  people: HubPersonView[];
  invitations: HubInvitationView[];
  /** For the owner: the transfer waiting for one of its managers, and whether the hub has private collections. */
  ownership: HubOwnership | null;
}

/** People's Ownership card, for the owner (prototype settings.js hubPeople). */
export interface HubOwnership {
  /** The manager the hub is being handed to, until they accept or it is cancelled or lapses. */
  transferTo: { userId: string; name: string } | null;
  /** Whether the hub holds private collections: the transfer then warns about the free plan. */
  hasPrivate: boolean;
}

/** Transfer the hub (the owner only) to one of its managers of at least 7 days. */
export interface TransferHubRequest {
  toUserId: string;
}

/** What a token from an emailed link into a hub is: an invitation, or a transfer of ownership. */
/**
 * What an invitation's card shows (`POST /api/v1/invitations/preview`): the team's, a hub's, or a
 * hub's transfer. Only an open invitation answers; any other token is not found.
 */
export interface InvitationPreview {
  kind: "team" | "hub" | "transfer";
  /** The invited address. */
  email: string;
  /** admin, manager or moderator (team), manager or editor (hub), owner (transfer). */
  role: string;
  /** Who invited, as Ntumie shows them; null when that account is gone. */
  invitedBy: string | null;
  /** The hub's name; null for the team. */
  hub: string | null;
  /** The address has a Ntumie account, which signs in; without one, the person makes it here. */
  account: boolean;
  /** A transfer to an owner whose plan would make some of the hub's private collections read-only. */
  locksPrivate: boolean;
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

/** Someone's subscription to a hub, as Your home › Subscriptions lists it. */
export interface HubSubscriptionView {
  hub: HubCard;
  muted: boolean;
  subscribedAt: IsoTimestamp;
}

/** Your home › Subscriptions: the hubs in sight, newest first, and their latest public collections. */
export interface SubscriptionsView {
  hubs: HubSubscriptionView[];
  latest: Collection[];
}

/** A subscriber as the hub's owner and managers see them in Access. */
export interface HubSubscriberView {
  userId: string;
  name: string;
  username: string;
  subscribedAt: IsoTimestamp;
}

/** Someone blocked in a hub (Access' Blocked). */
export interface HubBlockedView {
  userId: string;
  name: string;
  username: string;
  blockedAt: IsoTimestamp;
}

/** Access' Subscribers: how many in all, and the most recent. */
export interface HubSubscribers {
  count: number;
  recent: HubSubscriberView[];
}

export interface SetSubscriptionRequest {
  muted: boolean;
}
