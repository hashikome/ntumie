import type {
  OperationAction,
  OperatorReportGroup,
  ReportReason,
  ReportStatus,
  TeamRole,
} from "@ntumie/types";
import type { Prisma } from "../../generated/prisma/client";
import { holds } from "../../operations/team-policy";

type Db = Pick<Prisma.TransactionClient, "report">;

/** A report still waiting: open, or passed to a manager or an admin. */
export const waiting: Prisma.ReportWhereInput = { closedAt: null };

/** Every report on one thing, whichever it is: the comment, the collection or the hub. */
export const reportsOn = (targetId: string): Prisma.ReportWhereInput => ({
  OR: [
    { kind: "comment", commentId: targetId },
    { kind: "collection", collectionId: targetId },
    { kind: "hub", hubId: targetId },
  ],
});

/**
 * Closes the waiting reports a hold elsewhere answers (Hubs' Hold hub, Holds' Hold), so they leave
 * Reports with how they ended.
 */
export async function closeReports(
  db: Pick<Prisma.TransactionClient, "report" | "notification">,
  where: Prisma.ReportWhereInput,
  status: Extract<ReportStatus, "held" | "hidden" | "dismissed">,
  userId: string,
) {
  const closed = await db.report.updateManyAndReturn({
    where: { AND: [where, waiting] },
    data: { status, closedAt: new Date(), closedByUserId: userId },
    select: { id: true, kind: true, hubId: true, collectionId: true, reporterUserId: true },
  });
  // Each reporter hears how their report ended, from the Ntumie team, never who on it.
  await db.notification.createMany({
    data: closed.flatMap((report) =>
      report.reporterUserId
        ? [
            {
              recipientUserId: report.reporterUserId,
              kind: "report_closed",
              hubId: report.hubId,
              collectionId: report.collectionId,
              reportId: report.id,
              detail: { status, reportKind: report.kind },
            },
          ]
        : [],
    ),
  });
}

const reportRow = {
  id: true,
  kind: true,
  hubId: true,
  collectionId: true,
  commentId: true,
  reason: true,
  details: true,
  status: true,
  createdAt: true,
  closedAt: true,
  reporter: { select: { username: true } },
  hub: { select: { name: true, hold: { select: { active: true, version: true } } } },
  collection: {
    select: {
      title: true,
      visibility: true,
      hold: { select: { active: true, version: true } },
    },
  },
  comment: { select: { authorUserId: true, author: { select: { name: true } } } },
} satisfies Prisma.ReportSelect;
type Row = Prisma.ReportGetPayload<{ select: typeof reportRow }>;

/** What the team reads in place of a private collection's title, which is never theirs to read. */
export const privateTitle = "A private collection";

const targetOf = (r: Row) => r.commentId ?? r.collectionId ?? r.hubId;

/** What this team member may do with what's waiting on one thing. */
function actionsFor(r: Row, status: ReportStatus, role: TeamRole): OperationAction[] {
  if (r.kind === "comment") return ["comment.hide", "report.dismiss"];
  if (r.kind === "collection")
    return [
      // Only what the public sees is held from here (as in Holds).
      ...(r.collection?.visibility === "public" && !r.collection.hold?.active
        ? (["collection.hold"] as const)
        : []),
      "report.dismiss",
    ];
  // A hub: managers and the admin hold it; a moderator passes it to a manager, a manager to the
  // admin, who hands it over or closes it in Hubs.
  return [
    ...(holds(role, "accounts") && !r.hub.hold?.active ? (["hub.hold"] as const) : []),
    "report.dismiss",
    ...(role === "moderator" && status === "open" ? (["report.pass_manager"] as const) : []),
    ...(role === "manager" && status !== "admin" ? (["report.pass_admin"] as const) : []),
  ];
}

/**
 * The reports matching `where`, one group for each thing reported, newest first. `mine` (the reader
 * and their hubs) offers no action on what is theirs: another team member works it.
 */
export async function reportGroups(
  db: Db,
  where: Prisma.ReportWhereInput,
  role: TeamRole,
  take = 200,
  mine?: { userId: string; hubs: Set<string> },
): Promise<OperatorReportGroup[]> {
  const rows = await db.report.findMany({
    where,
    select: reportRow,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.kind}:${targetOf(r)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((rs) => {
    const [r] = rs;
    const open = r.closedAt === null;
    // Waiting: the furthest it's been passed; closed: how the latest ended.
    const status = (
      open
        ? rs.some((x) => x.status === "admin")
          ? "admin"
          : rs.some((x) => x.status === "manager")
            ? "manager"
            : "open"
        : r.status
    ) as ReportStatus;
    // Reported while anyone could read it; gone private since, its title is no longer the team's.
    const collectionTitle =
      r.collection?.visibility === "private" ? privateTitle : (r.collection?.title ?? "");
    const title =
      r.kind === "hub"
        ? r.hub.name
        : r.kind === "collection"
          ? collectionTitle
          : `${r.comment?.author?.name.split(" ")[0] ?? "Someone"}'s comment on ${collectionTitle}`;
    return {
      kind: r.kind as OperatorReportGroup["kind"],
      targetId: targetOf(r),
      hubId: r.hubId,
      collectionId: r.collectionId,
      title,
      status,
      reports: rs.map((x) => ({
        id: x.id,
        reason: x.reason as ReportReason,
        details: x.details,
        reporter: x.reporter?.username ?? null,
        createdAt: x.createdAt.toISOString(),
        status: x.status as ReportStatus,
      })),
      availableActions:
        open && !(mine && (mine.hubs.has(r.hubId) || r.comment?.authorUserId === mine.userId))
          ? actionsFor(r, status, role)
          : [],
      version: rs.length,
      holdVersion:
        r.kind === "hub"
          ? (r.hub.hold?.version ?? 0)
          : r.kind === "collection"
            ? (r.collection?.hold?.version ?? 0)
            : null,
      closedAt: r.closedAt?.toISOString() ?? null,
    };
  });
}
