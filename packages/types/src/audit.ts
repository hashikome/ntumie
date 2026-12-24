import type { IsoTimestamp } from "./envelope.js";
import type { HubExportFormat } from "./exports.js";
import type { ImportSourceKind } from "./imports.js";
import type { TeamRole } from "./operations.js";

export type AuditAction =
  | "collection.published"
  | "collection.unpublished"
  | "collection.visibility_changed"
  | "collection.deleted"
  | "collection.transferred_out"
  | "collection.transferred_in"
  | "share.granted"
  | "share.revoked"
  | "share.invited"
  | "share.invitation_changed"
  | "share.invitation_revoked"
  | "link.enabled"
  | "link.rotated"
  | "link.disabled"
  | "link.reset"
  | "hub.handle_changed"
  | "hub.name_changed"
  | "hub.started"
  | "hub.description_changed"
  | "hub.picture_changed"
  | "hub.member_invited"
  | "hub.member_invitation_resent"
  | "hub.member_invitation_revoked"
  | "hub.member_joined"
  | "hub.member_role_changed"
  | "hub.member_removed"
  | "hub.member_left"
  | "hub.hidden"
  | "hub.shown"
  | "hub.deleted"
  | "hub.restored"
  | "hub.transfer_started"
  | "hub.transfer_cancelled"
  | "hub.transfer_accepted"
  | "hub.block"
  | "hub.unblock"
  | "audit.read"
  // Content changes (ADR-0015): attribution is derived from these.
  | "collection.created"
  | "collection.updated"
  | "item.link_added"
  | "item.reference_added"
  | "item.section_added"
  | "item.updated"
  | "item.removed"
  | "items.reordered"
  // Written by earlier imports, one per import; kept so those entries still read.
  | "items.imported"
  | "import.complete"
  | "import.undo"
  | "collections.export"
  | "comment.hidden"
  | "comment.shown"
  | "comment.answer_marked"
  | "comment.answer_unmarked";

/** Routine reads remain recorded, but may be excluded from the reading view. */
export const auditReadActions = [
  "audit.read",
  "accounts.list",
  "accounts.lookup",
  "account.read",
  "collections.list",
  "collection.inspect",
  "team.read",
  "reports.list",
  "hubs.list",
  "hub.inspect",
  "sharing.list",
  "sharing.read",
  "sharing.analytics",
] as const;

/** Bounded state evidence, not arbitrary content snapshots. Null on older rows. */
export interface AuditEffect {
  beforeState: string;
  afterState: string;
  outcome: "success" | "no_change";
}

/**
 * What an export or an import held, as fixed choices and counts: never a file's name, a title or
 * other free text (ADR-0021). An export: its format, whether it held all the hub's collections or
 * those chosen, how it reached the person, how many collections
 * and the collections they reference, and its links. An import: its source, the links it added, the
 * collections they went into, what it made and what still needs attention. An Undo: the links it
 * took back out, and the collections it made that it removed or kept.
 */
export interface AuditFacts {
  format?: HubExportFormat;
  source?: ImportSourceKind;
  scope?: "all" | "chosen";
  delivery?: "download" | "prepared";
  collections?: number;
  referenced?: number;
  links?: number;
  madeCollections?: number;
  madeSections?: number;
  attention?: number;
  removedCollections?: number;
  keptCollections?: number;
}

/** The single management timeline; internal replay hashes are never exposed. */
export interface AuditLogEntry {
  id: string;
  createdAt: IsoTimestamp;
  actorKind: string;
  actorUserId: string | null;
  actorUsername: string | null;
  authority: string | null;
  /**
   * The Ntumie team's action on what's the reader's (their hub, its collections, their account),
   * shown as the team's: who on it acted is never sent.
   */
  byTeam: boolean;
  /** The country a team member acted from, as the network reports it (two letters). */
  country: string | null;
  hubId: string | null;
  targetUserId: string | null;
  targetUsername: string | null;
  collectionId: string | null;
  resourceId: string | null;
  invitationId: string | null;
  action: string;
  role: string | null;
  reason: string | null;
  outcome: string | null;
  beforeState: string | null;
  afterState: string | null;
  facts: AuditFacts | null;
  /** Which of the log's kinds the event is (the Kind filter and the row's icon), if any. */
  kind: AuditKind | null;
  /**
   * The collection's title, only for the current hub's own events about a collection still in it:
   * the log's readers there may open it. Null otherwise, and never for the team's events.
   */
  collectionTitle: string | null;
  /** The hub's name, for the team's own events about one. */
  hubName: string | null;
  /** The actor's role in the current hub now, for the hub's own events. */
  actorRole: import("./operations.js").HubRole | null;
  /** The actor's Ntumie team role when they acted, for the team's own events (never when masked). */
  actorTeamRole: import("./operations.js").TeamRole | null;
}

/**
 * The Audit log's kinds (prototype manage.js KINDS and TEAM_KINDS). Each names its category and the
 * actions it holds (`family.*` for every action of a family); Security is every other event of its
 * category, so a new sign-in-and-account action lands there.
 */
export const auditKinds = {
  signin: {
    label: "Sign-ins",
    category: "authentication",
    actions: ["security.sign_in.*", "security.sign_up", "code.*"],
  },
  security: { label: "Security", category: "authentication", actions: null },
  access: {
    label: "Access",
    category: "content",
    actions: [
      "share.*",
      "link.*",
      "collection.visibility_changed",
      "collection.published",
      "collection.unpublished",
      // Blocking is about who may be given access (prototype manage.js), though it's the hub's.
      "hub.block",
      "hub.unblock",
    ],
  },
  collections: {
    label: "Collections",
    category: "content",
    actions: [
      "collection.created",
      "collection.updated",
      "collection.deleted",
      "collection.transferred_out",
      "collection.transferred_in",
      "item.*",
      "items.reordered",
      "comment.*",
      "collections.export",
    ],
  },
  hub: {
    label: "Hub",
    category: "content",
    actions: [
      "hub.started",
      "hub.handle_changed",
      "hub.name_changed",
      "hub.description_changed",
      "hub.picture_changed",
      "hub.member_invited",
      "hub.member_invitation_resent",
      "hub.member_invitation_revoked",
      "hub.member_joined",
      "hub.member_role_changed",
      "hub.member_removed",
      "hub.member_left",
      "hub.hidden",
      "hub.shown",
      "hub.deleted",
      "hub.restored",
      "hub.transfer_started",
      "hub.transfer_cancelled",
      "hub.transfer_accepted",
    ],
  },
  import: { label: "Import", category: "content", actions: ["import.*", "items.imported"] },
  account: {
    label: "Accounts",
    category: "operation",
    actions: ["account.*", "accounts.*", "sessions.revoke"],
  },
  hold: {
    label: "Holds",
    category: "operation",
    actions: ["collection.hold", "collection.release", "collections.list", "collection.inspect"],
  },
  hubs: {
    label: "Hubs",
    category: "operation",
    actions: [
      "hub.hold",
      "hub.release",
      "hub.hand_over",
      "hub.close",
      "hub.reopen",
      "hubs.list",
      "hub.inspect",
    ],
  },
  reports: {
    label: "Reports",
    category: "operation",
    actions: [
      "report.dismiss",
      "report.pass_manager",
      "report.pass_admin",
      "comment.hide",
      "reports.list",
    ],
  },
  staff: {
    label: "Team",
    category: "operation",
    actions: ["invitation.*", "team.*", "admin.*"],
  },
} as const satisfies Record<
  string,
  { label: string; category: string; actions: readonly string[] | null }
>;
export type AuditKind = keyof typeof auditKinds;
export const auditKindKeys = Object.keys(auditKinds) as AuditKind[];

/**
 * The kinds of the team's own log each role reads, besides its own actions: the admin everything; a
 * manager the account, hub, hold, report and team actions; a moderator the hub holds, holds and
 * reports.
 */
export const teamAuditKinds = {
  admin: ["account", "hubs", "hold", "reports", "staff"],
  manager: ["account", "hubs", "hold", "reports", "staff"],
  moderator: ["hubs", "hold", "reports"],
} as const satisfies Record<TeamRole, readonly AuditKind[]>;

/** Which kind an action of this category is, by the same rules the Kind filter uses. */
export function auditKindOf(category: string, action: string): AuditKind | null {
  const matches = (pattern: string) =>
    pattern.endsWith(".*") ? action.startsWith(pattern.slice(0, -1)) : action === pattern;
  const named = auditKindKeys.find((key) => {
    const kind = auditKinds[key];
    return kind.category === category && kind.actions?.some(matches);
  });
  if (named) return named;
  return category === "authentication" ? "security" : null;
}
export const authenticationAuditActions = [
  "account.deactivate.confirm",
  "account.delete.confirm",
  "account.reactivate.confirm",
  "account.cancel_deletion.confirm",
  "code.send",
  "code.verify",
  "security.sign_in.email",
  "security.sign_in.google",
  "security.sign_in.passkey",
  "security.sign_in.totp",
  "security.sign_in.recovery",
  "security.sign_in.password",
  "security.sign_up",
  "security.confirmed",
  "security.name_changed",
  "security.email_changed",
  "security.password_set",
  "security.password_changed",
  "security.passkey_added",
  "security.passkey_removed",
  "security.authenticator_on",
  "security.authenticator_replaced",
  "security.authenticator_off",
  "account.left",
  "email-change.start",
  "email-change.confirm-current",
  "email-change.confirm-new",
] as const;
