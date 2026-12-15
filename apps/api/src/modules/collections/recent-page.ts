import { isUUID } from "class-validator";
import { appError } from "../../common/errors/app-exception";
import { decodeCursor, encodeCursor } from "../../common/utils/cursor.util";
import type { Prisma } from "../../generated/prisma/client";

type Db = Pick<Prisma.TransactionClient, "$queryRaw">;

// Collections a page at a time, recently updated first. An import's collections share one updated_at,
// and JS dates lose PostgreSQL's microseconds, so the cursor carries the database's own timestamp.

export const recentFirst = [
  { updatedAt: "desc" },
  { id: "desc" },
] satisfies Prisma.CollectionOrderByWithRelationInput[];

const exactTime = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** The collections after the cursor's, or invalid_cursor. */
export async function afterRecent(
  db: Db,
  cursor: string | undefined,
): Promise<Prisma.CollectionWhereInput> {
  if (!cursor) return {};
  const at = decodeCursor<{ u?: unknown; id?: unknown }>(cursor);
  if (
    typeof at?.u !== "string" ||
    typeof at.id !== "string" ||
    !isUUID(at.id) ||
    !exactTime.test(at.u)
  )
    throw appError("invalid_cursor");
  const millisecond = new Date(`${at.u.slice(0, 23)}Z`);
  // A date that doesn't exist (31 February) parses to another, which PostgreSQL would refuse.
  if (
    Number.isNaN(millisecond.getTime()) ||
    millisecond.toISOString().slice(0, 23) !== at.u.slice(0, 23)
  )
    throw appError("invalid_cursor");
  // Prisma compares by the millisecond: the rows sharing the cursor's are compared in SQL.
  const close = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM collections
    WHERE updated_at >= ${millisecond}::timestamptz
      AND (updated_at, id) < (${at.u}::timestamptz, ${at.id}::uuid)`;
  return {
    OR: [{ updatedAt: { lt: millisecond } }, { id: { in: close.map((row) => row.id) } }],
  };
}

/** The cursor after this row. */
export async function recentCursor(db: Db, last: { id: string; updatedAt: Date }) {
  const [row] = await db.$queryRaw<{ at: string }[]>`
    SELECT to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at
    FROM collections WHERE id = ${last.id}::uuid`;
  const read = last.updatedAt.toISOString().slice(0, 23);
  // Updated or deleted since the page was read: carry on from the end of the millisecond it was read
  // at, which may repeat a row but never skips one.
  return encodeCursor({ u: row?.at.startsWith(read) ? row.at : `${read}999Z`, id: last.id });
}
