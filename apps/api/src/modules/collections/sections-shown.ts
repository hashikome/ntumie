import { ResourceKind } from "src/common/enums/resource-kind.enum";
import { Prisma } from "src/generated/prisma/client";

// Readers see a section once a link follows its heading (ADR-0076): a heading followed by another
// heading, or by nothing, is left out of the outline, counts, search and exports. Editing shows it.

/** Whether the row at `index` of a collection's rows (in position order) is a section readers see. */
export function isShownSection(rows: ReadonlyArray<{ kind: string }>, index: number) {
  const next = rows[index + 1];
  return (
    rows[index].kind === ResourceKind.HEADING &&
    next !== undefined &&
    next.kind !== ResourceKind.HEADING
  );
}

/** The rows readers see: every link, and each heading a link follows. */
export function withoutEmptySections<T extends { kind: string }>(rows: T[]): T[] {
  return rows.filter((row, i) => row.kind !== ResourceKind.HEADING || isShownSection(rows, i));
}

/** SQL for the shown headings (`id`, `collection_id`) of these collections. */
export function shownSectionsSql(collectionIds: string[]) {
  return Prisma.sql`
    SELECT id, collection_id FROM (
      SELECT id, collection_id, kind,
        LEAD(kind) OVER (PARTITION BY collection_id ORDER BY position) AS next
      FROM resources WHERE collection_id = ANY(${collectionIds}::uuid[])
    ) shown
    WHERE kind = ${ResourceKind.HEADING} AND next IS NOT NULL AND next <> ${ResourceKind.HEADING}`;
}
