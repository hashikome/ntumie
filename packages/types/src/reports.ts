import type { OperationAction } from "./operations.js";

/** What a reader can report: a collection, a hub or a comment anyone can read. */
export type ReportKind = "collection" | "hub" | "comment";
export const reportReasons = ["spam", "harmful", "impersonation", "harassment", "other"] as const;
export type ReportReason = (typeof reportReasons)[number];
export const reportReasonLabels: Record<ReportReason, string> = {
  spam: "Spam or scam",
  harmful: "Harmful or misleading link",
  impersonation: "Impersonation",
  harassment: "Harassment or hate",
  other: "Something else",
};
/** The most a reporter writes about it. */
export const maxReportDetails = 500;
/** Waiting (open, or passed to a manager or an admin), or closed: held, hidden or dismissed. */
export type ReportStatus = "open" | "manager" | "admin" | "held" | "hidden" | "dismissed";

export interface CreateReportRequest {
  kind: ReportKind;
  /** The collection's, the hub's or the comment's ID. */
  targetId: string;
  reason: ReportReason;
  details?: string;
  /** A link reader's key to the collection, from the address they read it at. */
  linkKey?: string;
}
export interface ReportResult {
  /** Sent now, or already waiting from this reader (when it was sent). */
  status: "sent" | "waiting";
  reportedAt: string;
}

/** Everything reported on one thing, for the team's Reports. */
export interface OperatorReportGroup {
  kind: ReportKind;
  targetId: string;
  hubId: string;
  /** The collection it's on (a collection's or a comment's), for opening it as the public sees it. */
  collectionId: string | null;
  /** The collection's title, the hub's name, or "<author>'s comment on <collection>". */
  title: string;
  /** Waiting, with its newest status (open, manager, admin), or closed with how. */
  status: ReportStatus;
  reports: {
    id: string;
    reason: ReportReason;
    details: string | null;
    reporter: string | null;
    createdAt: string;
    status: ReportStatus;
  }[];
  /** What this team member may do: Reports' own actions, and the hold that applies. */
  availableActions: OperationAction[];
  /** The reports' version, for Dismiss, Pass and Hide. */
  version: number;
  /** The collection's or the hub's version, for Hold and Hold hub. */
  holdVersion: number | null;
  closedAt: string | null;
}
export interface ReportsView {
  open: OperatorReportGroup[];
  /** Closed in the last 30 days, newest first. */
  done: OperatorReportGroup[];
}
