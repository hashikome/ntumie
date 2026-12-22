import { Prisma } from "../../generated/prisma/client";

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

/**
 * A save is a reader's (`collection_saves s`): not by the hub's own people, nor by a contributor of
 * the collection, as their views aren't counted either.
 */
export const readerSave = (people: string[]) => Prisma.sql`
  s.user_id <> ALL(${people}::uuid[])
  AND NOT EXISTS (SELECT 1 FROM collection_shares cs
    WHERE cs.collection_id = s.collection_id AND cs.user_id = s.user_id AND cs.role = 'contributor')`;

/** Each collection's readers' saves since a time (all time without one), and the latest. */
export async function readerSaves(
  db: Db,
  collectionIds: string[],
  people: string[],
  since?: Date,
): Promise<Map<string, { n: number; last: Date }>> {
  if (!collectionIds.length) return new Map();
  const rows = await db.$queryRaw<{ collection_id: string; n: number; last: Date }[]>`
    SELECT s.collection_id, count(*)::int AS n, max(s.saved_at) AS last FROM collection_saves s
    WHERE s.collection_id = ANY(${collectionIds}::uuid[]) AND ${readerSave(people)}
      ${since ? Prisma.sql`AND s.saved_at >= ${since}` : Prisma.empty}
    GROUP BY s.collection_id`;
  return new Map(rows.map((row) => [row.collection_id, { n: row.n, last: row.last }]));
}
