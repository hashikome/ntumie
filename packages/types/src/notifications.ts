import type { ShareRole } from "./common.js";
import type { IsoTimestamp } from "./envelope.js";
import type { ReportKind } from "./reports.js";

/** Every kind of notice; Settings › Notifications groups them (`notificationGroups`). */
export const notificationKinds = [
  "question",
  "comment",
  "reply",
  "share",
  "publish",
  "subscriber",
  "import_ready",
  "import_done",
  "collection_held",
  "collection_released",
  "hub_held",
  "hub_released",
  "hub_handed",
  "hub_closed",
  "hub_reopened",
  "hub_hidden",
  "hub_deleting",
  "report_closed",
  "account_restored",
] as const;
export type NotificationKind = (typeof notificationKinds)[number];

/**
 * The groups a person turns on or off. `always` is never off: what the Ntumie team did to what's
 * yours, a hub you help run being hidden or deleted, and what came of your report.
 */
export const notificationGroupOf = {
  question: "comments",
  comment: "comments",
  reply: "comments",
  share: "sharing",
  publish: "subscriptions",
  subscriber: "subscribers",
  import_ready: "imports",
  import_done: "imports",
  collection_held: "always",
  collection_released: "always",
  hub_held: "always",
  hub_released: "always",
  hub_handed: "always",
  hub_closed: "always",
  hub_reopened: "always",
  hub_hidden: "always",
  hub_deleting: "always",
  report_closed: "always",
  account_restored: "always",
} as const satisfies Record<NotificationKind, string>;
export type NotificationGroup = (typeof notificationGroupOf)[NotificationKind];

/**
 * One notice as read: the event's ids resolved to what the recipient may see now. The web draws the
 * sentence from these; nothing here is stored as text.
 */
export interface NotificationView {
  id: string;
  kind: NotificationKind;
  createdAt: IsoTimestamp;
  /** Newer than the last time they opened Notifications. */
  unread: boolean;
  /** Who did it, when a person did (never someone on the Ntumie team). */
  actor: { userId: string; username: string } | null;
  hub: { id: string; name: string; pictureSeed: number } | null;
  collection: { id: string; title: string } | null;
  /** The thread a question or reply is in. */
  threadId: string | null;
  /** A reply: whose thread it is, from the recipient's side (theirs is a question or a comment). */
  repliedTo: "your_question" | "your_comment" | "a_discussion" | null;
  /** A share: the role given. */
  role: ShareRole | null;
  /** The team's reason, read from its audit event. */
  reason: string | null;
  /** A hold or a release: its entry in the Audit log. */
  auditEventId: string | null;
  /** A hub closed or being deleted: the day it goes. */
  until: IsoTimestamp | null;
  /** A hub handed over: its new owner's name. */
  handedTo: string | null;
  /** A closed report: how it ended, and what it was about. */
  report: {
    status: "held" | "hidden" | "dismissed";
    kind: ReportKind;
    /** What the reporter reported, as they saw it; null when nothing of it remains. */
    title: string | null;
    /** Where it was: a collection or hub id. */
    targetId: string | null;
  } | null;
  /** import_ready: the import it opens, and how many links are ready and need attention. */
  imported: { importId: string; ready: number; attention: number } | null;
  /** An account notice: what the team undid. */
  restored: "suspension_lifted" | "reactivated" | null;
}

/** The groups a person may turn off; `always` notices always reach them. */
export const notificationSwitches = [
  "comments",
  "sharing",
  "subscriptions",
  "subscribers",
  "imports",
] as const;
export type NotificationSwitch = (typeof notificationSwitches)[number];

/** Settings › Notifications. */
export interface NotificationSettings {
  off: NotificationSwitch[];
  /** Runs a hub: New subscribers and Imports are theirs to turn off. */
  runsHub: boolean;
  /** The hubs they subscribe to, each with the same mute as Your home's bell. */
  hubs: { id: string; name: string; pictureSeed: number; muted: boolean }[];
}

export interface NotificationSettingsUpdate {
  off?: NotificationSwitch[];
  /** Hubs to turn on or off, each still subscribed. */
  hubs?: { hubId: string; muted: boolean }[];
}

/**
 * One item of Your home's What's new: true now and worth attention, never an event list. Questions
 * waiting on what the person keeps come first; then the hub's week and their subscriptions' news.
 */
export type WhatsNewItem =
  | {
      kind: "question";
      collection: { id: string; title: string };
      threadId: string;
      author: { userId: string; username: string };
      body: string;
      at: IsoTimestamp;
    }
  | { kind: "subscribers"; hub: { id: string; name: string }; count: number; at: IsoTimestamp }
  | {
      kind: "published";
      collection: { id: string; title: string };
      hub: { id: string; name: string; pictureSeed: number };
      at: IsoTimestamp;
    }
  | { kind: "saves"; collection: { id: string; title: string }; count: number; at: IsoTimestamp };
