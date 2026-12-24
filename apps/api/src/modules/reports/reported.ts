import type { ReportKind } from "@ntumie/types";
import type { Prisma } from "../../generated/prisma/client";

const field = { collection: "collectionId", hub: "hubId", comment: "commentId" } as const;

/**
 * When this reader reported each of these things, while their report is still open: Report then
 * says so in place of the form. Signed out, or nothing reported, the map is empty.
 */
export async function reportedAt(
  db: Pick<Prisma.TransactionClient, "report">,
  reporterUserId: string | undefined,
  kind: ReportKind,
  ids: string[],
): Promise<Map<string, string>> {
  if (!reporterUserId || !ids.length) return new Map();
  const key = field[kind];
  const rows = await db.report.findMany({
    where: { reporterUserId, kind, closedAt: null, [key]: { in: ids } },
    select: { collectionId: true, hubId: true, commentId: true, createdAt: true },
  });
  return new Map(
    rows.flatMap((row) => {
      const id = row[key];
      return id ? [[id, row.createdAt.toISOString()] as const] : [];
    }),
  );
}
