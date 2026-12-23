import type {
  ImportCandidate,
  ImportFolderFound,
  ImportJob,
  ImportRowReason,
  ImportRowStatus,
  ImportRowView,
  ImportSourceKind,
  ImportStage,
  ImportView,
} from "@ntumie/types";
import type { ImportDraft, ImportRow, Prisma } from "../../generated/prisma/client";
import { hubCollectionsFor } from "../hubs/availability";
import { hubOwnerPlan, unlockedCollections } from "../hubs/plan";

type Db = Pick<
  Prisma.TransactionClient,
  "linkMetadata" | "resource" | "collection" | "hub" | "$queryRaw"
>;
export type LoadedDraft = ImportDraft & { rows: ImportRow[] };

/**
 * The collections an import can fill: the hub's, as its person works with them (none held from
 * them), and only those content can still be written into; each with its sections in order.
 */
export async function candidatesFor(db: Db, hubId: string, userId: string) {
  const collections = await db.collection.findMany({
    where: { AND: [await hubCollectionsFor(db, hubId, userId), unlockedCollections] },
    select: { id: true, title: true },
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  const headings = await db.resource.findMany({
    where: { collectionId: { in: collections.map((c) => c.id) }, kind: "heading" },
    select: { id: true, collectionId: true, titleOverride: true },
    orderBy: { position: "asc" },
  });
  return collections.map(
    (c): ImportCandidate => ({
      id: c.id,
      title: c.title,
      sections: headings
        .filter((h) => h.collectionId === c.id)
        .map((h) => ({ id: h.id, title: h.titleOverride ?? "" })),
    }),
  );
}

/** Where a row goes, as one key: an existing collection, or a new one by name. */
export const targetKey = (row: Pick<ImportRow, "collectionId" | "newCollection">) =>
  row.collectionId ?? (row.newCollection ? `new:${row.newCollection.toLocaleLowerCase()}` : null);

const siteOf = (address: string) => {
  try {
    return new URL(address).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** Every row's status, worked out now: lookups, the hub's collections and the file's duplicates. */
export async function rowStates(db: Db, draft: LoadedDraft, candidates: ImportCandidate[]) {
  const urls = [...new Set(draft.rows.flatMap((r) => (r.url ? [r.url] : [])))];
  const chosen = [...new Set(draft.rows.flatMap((r) => (r.collectionId ? [r.collectionId] : [])))];
  const ours = draft.rows.flatMap((r) => (r.resourceId ? [r.resourceId] : []));
  const writable = new Set(candidates.map((c) => c.id));
  const [metadata, saved, lost] = await Promise.all([
    db.linkMetadata.findMany({
      where: { url: { in: urls } },
      select: { url: true, state: true, title: true, attempts: true, leaseToken: true },
    }),
    db.resource.findMany({
      where: { collectionId: { in: chosen }, url: { in: urls }, id: { notIn: ours } },
      select: { collectionId: true, url: true },
    }),
    // Collections this import made that can no longer be written into (read-only, or held).
    db.collection.findMany({
      where: { id: { in: draft.madeCollections.filter((id) => !writable.has(id)) } },
      select: { title: true },
    }),
  ]);
  const lostTitles = new Set(lost.map((c) => c.title.toLocaleLowerCase()));
  const meta = new Map(metadata.map((m) => [m.url, m]));
  const already = new Set(saved.map((r) => `${r.collectionId}:${r.url}`));
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const seen = new Set<string>();
  return draft.rows.map((row): ImportRowView & { position: number } => {
    const target = targetKey(row);
    const page = row.url ? meta.get(row.url) : undefined;
    const collection = row.collectionId ? byId.get(row.collectionId) : undefined;
    let status: ImportRowStatus = "ready";
    let reason: ImportRowReason | null = null;
    const attention = (why: ImportRowReason) => {
      status = "attention";
      reason = why;
    };
    if (row.resourceId) status = "imported";
    else if (row.leftOut) status = "left_out";
    else if (!row.url) attention("invalid_address");
    else if (!target) attention("no_collection");
    else if (
      (row.collectionId && !collection) ||
      (!row.collectionId && lostTitles.has((row.newCollection ?? "").toLocaleLowerCase()))
    )
      attention("collection_unavailable");
    else if (row.sectionId && !collection?.sections.some((s) => s.id === row.sectionId))
      attention("section_unavailable");
    else if (row.collectionId && already.has(`${row.collectionId}:${row.url}`))
      attention("already_saved");
    else if (seen.has(`${target}:${row.url}`)) attention("duplicate");
    else if (!row.useFileTitle) {
      // A lookup that failed, or is waiting to try again, couldn't reach the page.
      if (
        page?.state === "failed" ||
        (page && page.state !== "ready" && page.attempts > 0 && !page.leaseToken)
      )
        attention("unreachable");
      else if (page?.state !== "ready") status = "checking";
    }
    // Earlier rows for the same collection, added or still to come, make a later copy a duplicate.
    if (target && row.url && !row.leftOut) seen.add(`${target}:${row.url}`);
    const pageTitle = page?.state === "ready" ? page.title?.trim() : undefined;
    const fromFile = !pageTitle && (row.useFileTitle || !!row.fileTitle);
    return {
      id: row.id,
      position: row.position,
      title: (pageTitle || row.fileTitle || siteOf(row.address) || row.address).slice(0, 255),
      fromFile,
      url: row.url,
      site: siteOf(row.address),
      folder: row.folder,
      section: row.section,
      tags: row.tags,
      collectionId: row.collectionId,
      newCollection: row.newCollection,
      sectionId: row.sectionId,
      newSection: row.newSection,
      status,
      reason,
      savedIn: reason === "already_saved" ? (collection?.title ?? null) : null,
    };
  });
}

export function countsOf(rows: Pick<ImportRowView, "status">[]) {
  const counts: Record<ImportRowStatus, number> = {
    checking: 0,
    ready: 0,
    attention: 0,
    imported: 0,
    left_out: 0,
  };
  for (const row of rows) counts[row.status]++;
  return counts;
}

/** The import as its screens read it: What we found, the counts Review filters by, and Done. */
export async function importView(db: Db, draft: LoadedDraft, userId: string): Promise<ImportView> {
  const candidates = await candidatesFor(db, draft.hubId, userId);
  const rows = await rowStates(db, draft, candidates);
  const titleOf = new Map(candidates.map((c) => [c.id, c.title]));
  const present = rows.filter((r) => r.status !== "left_out");
  const folders: ImportFolderFound[] = [];
  for (const folder of [...new Set(present.map((r) => r.folder))]) {
    const inFolder = present.filter((r) => r.folder === folder);
    // Most of a folder's links go to one place; that is what What we found says it matched.
    const tally = new Map<string, { row: (typeof inFolder)[number]; n: number }>();
    for (const row of inFolder) {
      const key = row.collectionId ?? `new:${row.newCollection ?? ""}`;
      const entry = tally.get(key) ?? { row, n: 0 };
      entry.n++;
      tally.set(key, entry);
    }
    const top = [...tally.values()].sort((a, b) => b.n - a.n)[0].row;
    folders.push({
      folder,
      collectionId: top.collectionId,
      title: (top.collectionId ? titleOf.get(top.collectionId) : top.newCollection) ?? "",
      isNew: !top.collectionId,
      ready: inFolder.filter((r) => r.status === "ready" || r.status === "checking").length,
    });
  }
  const folded = [
    ...new Set(
      draft.rows.flatMap((r) => (r.folded ? [`${r.folder} › ${r.section} › ${r.folded}`] : [])),
    ),
  ];
  const added = draft.rows.flatMap((r) => (r.resourceId ? [r.resourceId] : []));
  const receipts = added.length
    ? await db.resource.findMany({
        where: { id: { in: added }, collection: { hubId: draft.hubId } },
        select: { collectionId: true, collection: { select: { title: true } } },
      })
    : [];
  const where = new Map<string, { collectionId: string; title: string; links: number }>();
  for (const r of receipts) {
    const entry = where.get(r.collectionId) ?? {
      collectionId: r.collectionId,
      title: r.collection.title,
      links: 0,
    };
    entry.links++;
    where.set(r.collectionId, entry);
  }
  return {
    id: draft.id,
    version: draft.version,
    sourceKind: draft.sourceKind as ImportSourceKind,
    fileName: draft.fileName,
    stage: draft.stage as ImportStage,
    job: draft.job as ImportJob | null,
    failedJob: draft.failedJob as ImportJob | null,
    undoable: draft.undoable && receipts.length > 0,
    createdAt: draft.createdAt.toISOString(),
    expiresAt: draft.expiresAt.toISOString(),
    counts: countsOf(rows),
    found: {
      links: present.length,
      folders,
      folded,
      alreadySaved: rows.filter((r) => r.reason === "already_saved" || r.reason === "duplicate")
        .length,
      unreachable: rows.filter((r) => r.reason === "unreachable").length,
    },
    done: {
      added: receipts.length,
      where: [...where.values()],
      newCollections: draft.madeCollections.length,
      newCollectionsRead: await newCollectionRead(db, draft.hubId),
    },
    candidates,
  };
}

/** A collection an import makes starts private on the hub owner's plan, else link-only (Q3). */
export async function newCollectionRead(db: Pick<Db, "hub">, hubId: string) {
  return (await hubOwnerPlan(db, hubId)) === "premium" ? ("private" as const) : ("link" as const);
}
