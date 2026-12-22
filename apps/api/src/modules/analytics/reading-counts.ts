import type { Prisma } from "../../generated/prisma/client";

type Db = Pick<Prisma.TransactionClient, "$queryRaw">;

/** Daily reading rows are kept 180 days: two 90-day periods. */
export const readingDays = 180;

/** Today as a UTC date (YYYY-MM-DD), and a date some days before it. */
export const utcDay = (offset = 0, now = new Date()): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset))
    .toISOString()
    .slice(0, 10);

/** Each collection's views over the last `days` days, today included. */
export async function viewsSince(
  db: Db,
  collectionIds: string[],
  days: number,
): Promise<Map<string, number>> {
  if (!collectionIds.length) return new Map();
  const rows = await db.$queryRaw<{ collection_id: string; n: number }[]>`
    SELECT collection_id, sum(count)::int AS n FROM collection_daily_views
    WHERE collection_id = ANY(${collectionIds}::uuid[]) AND day >= ${utcDay(days - 1)}::date
    GROUP BY collection_id`;
  return new Map(rows.map((row) => [row.collection_id, row.n]));
}

export const sum = (counts: number[]) => counts.reduce((total, n) => total + n, 0);
