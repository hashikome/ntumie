/** A role on the service's own team: one admin, managers, moderators. */
export type TeamRole = "admin" | "manager" | "moderator";
/** The longest reason a team member writes for an action. */
export const maxReasonLength = 500;
export const operationActions = [
  "sessions.revoke",
  "account.suspend",
  "account.unsuspend",
  "account.deactivate",
  "account.reactivate",
  "collection.hold",
  "collection.release",
  "hub.hold",
  "hub.release",
  "hub.hand_over",
  "hub.close",
  "hub.reopen",
  "report.dismiss",
  "report.pass_manager",
  "report.pass_admin",
  "comment.hide",
] as const;
export type OperationAction = (typeof operationActions)[number];
export type HubOperationAction = Extract<OperationAction, `hub.${string}`>;
/** What Reports does to everything open on one reported thing (its holds are the hub's and the collection's). */
export type ReportOperationAction = Extract<OperationAction, `report.${string}` | "comment.hide">;
export type AccountOperationAction = Exclude<
  OperationAction,
  "collection.hold" | "collection.release" | HubOperationAction | ReportOperationAction
>;
export interface OperationCommand {
  action: OperationAction;
  targetId: string;
  /** Why, in the team member's words (at most maxReasonLength), kept with the action. */
  reason: string;
  version: number;
  operationId: string;
  /** Hand over: the hub's manager or editor who becomes its owner. */
  toUserId?: string;
}
export interface OperationResult {
  action: OperationAction;
  targetId: string;
  state: string;
  version: number;
}
/** A person's role in a hub: its owner, or one of its managers or editors (ADR-0079). */
export type HubRole = "owner" | "manager" | "editor";
/** The roles a hub's members hold (the owner is never a member). */
export type HubMemberRole = Exclude<HubRole, "owner">;
/** A hub the signed-in person has a role in. */
export interface SessionHub {
  id: string;
  name: string;
  handle: string;
  role: HubRole;
  /** The generated picture's seed (HubSummary.pictureSeed). */
  pictureSeed: number;
  /** Whether its owner is on the premium plan, which its private collections need (ADR-0078). */
  premium: boolean;
}
export interface SessionView {
  /**
   * The hub the person is in: the one they last chose while they still have a role in it, else the
   * first of `hubs` not being deleted, else one they deleted and can restore.
   */
  currentHubId: string | null;
  /**
   * Where a new collection, link or import goes: the current hub, or, while that one is being
   * deleted, the first of `hubs` that isn't. Null when the first collection will make a hub.
   */
  newCollectionHubId: string | null;
  /**
   * Every hub the person has a role in: those they own, then those they manage or edit, each oldest
   * first. One they deleted is listed until it is purged.
   */
  hubs: SessionHub[];
  username: string;
  email: string;
  // Notifications newer than the last time the account opened Notifications.
  unreadNotifications: number;
  userId: string;
  name: string;
  /** Their picture's Shuffle seed (0 is their Gravatar), drawn as the picture's `v`, so a new one shows at once. */
  pictureSeed: number;
  /** Their role on the service's team, or null (slice 5: one admin, managers, moderators). */
  teamRole: TeamRole | null;
  /** The account's plan: Only people with access (private) is premium. */
  plan: "free" | "premium";
  /**
   * The read setting for the next new collection: the last explicit choice, else public (a free
   * account's remembered private falls back to public).
   */
  newCollectionVisibility: import("./common.js").Visibility;
}
/**
 * An account in Manage › Accounts. `deactivated` is the admin's Deactivate; `leaving` is the person's
 * own Leave Ntumie, which only they cancel; both end on `deletionOn`.
 */
export interface OperatorAccount {
  id: string;
  name: string;
  username: string;
  email: string;
  emailVerified: boolean;
  /** Last completed sign-in; null for accounts without a recorded login. */
  lastLoginAt: string | null;
  createdAt: string;
  state: "active" | "suspended" | "deactivated" | "leaving";
  /** Why the team suspended or deactivated it, in the team member's words. */
  stateReason: string | null;
  deletionOn: string | null;
  /** Every hub the person has a role in: those they own first. */
  hubs: { id: string; name: string; handle: string; role: HubRole }[];
  teamRole: TeamRole | null;
  teamSince: string | null;
  /** Devices signed in to Ntumie now. */
  sessions: number;
  availableActions: AccountOperationAction[];
  /** Why Deactivate waits: the hubs they own, each handed over or deleted first. */
  handOver: { id: string; name: string }[];
  version: number;
}
/** One account opened in place: how it signs in, as the sign-in service says (null if it can't). */
export interface OperatorAccountDetail extends OperatorAccount {
  signsInWith: { passkeys: number; password: boolean; authenticator: boolean } | null;
  /** Verify identity, when this team member may run it: the last check's count and checks left today. */
  identity: IdentityCheckState | null;
  /**
   * Who suspended or deactivated it and when, from the audit log (`by` null once that team member's
   * account is gone); null while active or leaving.
   */
  stateChange: { by: string | null; at: string } | null;
}
export interface IdentityCheckState {
  last: { matched: number; at: string } | null;
  left: number;
  /** The week's limit (5) binds, not the day's (3). */
  weekly: boolean;
}
/**
 * Verify identity's three answers, as the person wrote them to support, with the reason: the title
 * of one of their private collections, an address they shared a collection with or invited, and a
 * link they saved in the last 30 days (its site is enough).
 */
export interface IdentityCheckRequest {
  privateCollection?: string;
  sharedWith?: string;
  link?: string;
  reason: string;
}
/** Verify identity's checks an account allows a day and a week, and the answers that must match. */
export const identityChecksADay = 3;
export const identityChecksAWeek = 5;
export const identityMatchesNeeded = 2;

/** Only how many answers matched, of three; `needed` of them say it's the person. */
export interface IdentityCheckResult {
  matched: number;
  needed: number;
  left: number;
}
/** An invitation waiting for an address an Accounts search names, answered where it leads. */
export interface WaitingInvitation {
  email: string;
  kind: "hub" | "team" | "collection";
  /** The role it offers: a hub's editor or manager, the team's, or a collection's reader or contributor. */
  role: string;
  /** The hub, collection or team it is to; the hub for a collection's. */
  to: { id: string; name: string } | null;
  hubId: string | null;
  sentAt: string;
  expiresAt: string | null;
}
/** A public, open collection the team may hold, as anyone sees it. */
export interface HoldCandidate {
  id: string;
  title: string;
  description: string | null;
  hubHandle: string;
  links: number;
  /** The hold's version, for the command (0 before its first hold). */
  version: number;
}
/** A held collection: what the public saw when it was held, with why, who and when. */
export interface HeldCollection {
  id: string;
  title: string;
  hubHandle: string;
  links: number;
  reason: string;
  /** The team member's username; null once their account is gone. */
  heldBy: string | null;
  heldAt: string;
  version: number;
}
/**
 * Manage › Holds: the public collection a pasted link or ID names that isn't held (or null), then
 * the held list, newest first, narrowed by the search.
 */
export interface HoldsView {
  found: HoldCandidate | null;
  /** Every collection held now; `held` is a page of those the search leaves. */
  total: number;
  /** How many held collections the search leaves. */
  matching: number;
  held: HeldCollection[];
}
/** A hub as the team sees it in Manage › Hubs: its facts, its hold, and what the reader may do. */
export interface OperatorHub {
  id: string;
  name: string;
  handle: string;
  /** Handles it had before, newest first: retired, never reused. */
  earlierHandles: string[];
  pictureSeed: number;
  owner: {
    id: string;
    name: string;
    username: string;
    state: "active" | "suspended" | "deactivated" | "leaving";
  };
  managers: number;
  editors: number;
  /** Its managers and editors, whom Hand over picks from. */
  members: { id: string; name: string; username: string; role: "manager" | "editor" }[];
  publicCollections: number;
  subscribers: number;
  /** How many of its public collections are held on their own. */
  heldCollections: number;
  /** Reports on the hub itself still waiting in Reports. */
  openReports: number;
  /** Its owner hid it, or deleted it (purged after `deleteAfter`). */
  hidden: boolean;
  deleteAfter: string | null;
  /** Closed by the team's admin: out of sight for everyone, purged after `deleteAfter`. */
  closed: { by: string | null; reason: string } | null;
  hold: { reason: string; heldBy: string | null; heldAt: string } | null;
  availableActions: HubOperationAction[];
  /** The hold's version, for the command (0 before its first hold). */
  version: number;
}
/** Someone on the service's team, with what the reader may do to them. */
export interface TeamPersonView {
  userId: string;
  name: string;
  username: string;
  email: string;
  role: TeamRole;
  since: string;
  /** Who sent the invitation they accepted, and when they joined; null for the first admin. */
  invitedBy: InvitedBy | null;
  /** Their latest action on the team (an audit action key), and how many in the last 30 days. */
  lastAction: { action: string; at: string } | null;
  actionsLast30Days: number;
  version: number;
  /** `role`: the admin's Change role between Moderator and Manager; `remove`: someone below the reader. */
  actions: ("role" | "remove")[];
}
/**
 * An invitation's state on a list: waiting until it expires; expired or revoked, it stays 30 days
 * from that date, then leaves the list. An accepted one is never listed.
 */
export type InvitationState = "waiting" | "expired" | "revoked";
/** Who invited a person, and when they joined. */
export interface InvitedBy {
  name: string;
  at: string;
}
/** A team invitation waiting, or expired or revoked within the last 30 days. */
export interface TeamInvitationView {
  id: string;
  email: string;
  role: Exclude<TeamRole, "admin">;
  sentAt: string;
  expiresAt: string;
  state: InvitationState;
  revokedAt: string | null;
  version: number;
  /** For an invitation to a role below the reader's: Resend, and Revoke while it waits. */
  actions: ("resend" | "revoke")[];
}
/** Manage › Team: the reader's role, the team, and its invitations. */
export interface TeamView {
  role: TeamRole;
  people: TeamPersonView[];
  invitations: TeamInvitationView[];
}
export interface InvitationResult {
  id: string;
  state: string;
  version: number;
}

// Every action the operator audit records, grouped for the audit filter.
export const operatorAuditActions = [
  "admin.bootstrap_invited",
  "admin.transferred",
  "account.suspend",
  "account.unsuspend",
  "account.deactivate",
  "account.cancel_deletion",
  "account.deleted",
  "account.verify_identity",
  "hub.purged",
  "account.reactivate",
  "sessions.revoke",
  "collection.hold",
  "collection.release",
  "hub.hold",
  "hub.release",
  "hub.hand_over",
  "hub.close",
  "hub.reopen",
  "report.dismiss",
  "report.pass_manager",
  "report.pass_admin",
  "comment.hide",
  "reports.list",
  "hubs.list",
  "hub.inspect",
  "invitation.create",
  "invitation.resend",
  "invitation.cancel",
  "invitation.accepted",
  "team.remove",
  "team.role",
  "account.handover",
  "accounts.list",
  "accounts.lookup",
  "collections.list",
  "account.read",
  "collection.inspect",
  "team.read",
  "sharing.list",
  "sharing.read",
  "sharing.analytics",
  "audit.read",
  "access.denied",
  "action.denied",
] as const;
export type OperatorAuditAction = (typeof operatorAuditActions)[number];
