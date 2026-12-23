import { ResourceKind } from "src/common/enums/resource-kind.enum";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import type { PrismaService } from "src/database/prisma.service";
import type { Collection } from "src/generated/prisma/client";
import { withoutEmptySections } from "../collections/sections-shown";
import type { CollectionPolicyService } from "../hubs/collection-policy.service";
import type { ExportCollection, ExportEntry, ExportSection } from "./export-document";

interface Row {
  id: string;
  collectionId: string;
  kind: string;
  url: string | null;
  linkedCollectionId: string | null;
  titleOverride: string | null;
  sectionDescription: string | null;
  note: string | null;
  createdAt: Date;
  addedBy: string | null;
  tags: string[];
}
type Titles = Map<string, { title: string | null; description: string | null }>;

/**
 * The collections an export holds, in order: the chosen ones, then with `refs` the collections they
 * reference that the viewer can open (one level: theirs stay references). Each reference is
 * authorised for the viewer on its own, never with the authority of the collection holding it.
 */
export async function exportCollections(
  prisma: PrismaService,
  policy: CollectionPolicyService,
  viewer: AuthUser,
  collections: Collection[],
  refs: boolean,
): Promise<Collection[]> {
  if (!refs || !collections.length) return collections;
  const links = await prisma.$queryRaw<
    { id: string; kind: string; collectionId: string; linkedCollectionId: string | null }[]
  >`
    SELECT id, kind, collection_id AS "collectionId", linked_collection_id AS "linkedCollectionId"
    FROM resources
    WHERE collection_id = ANY(${collections.map((c) => c.id)}::uuid[]) AND kind = 'collection_link'
    ORDER BY collection_id, position`;
  const chosen = new Set(collections.map((c) => c.id));
  const extra = new Map<string, Collection>();
  for (const target of (await policy.readableReferences(links, viewer)).values())
    if (!chosen.has(target.id)) extra.set(target.id, target);
  return [...collections, ...extra.values()];
}

/**
 * The collections as exports write them, already authorised by the caller, in their order. A fixed
 * number of reads, however many collections.
 */
export async function loadExport(
  prisma: PrismaService,
  policy: CollectionPolicyService,
  viewer: AuthUser,
  collections: Collection[],
): Promise<ExportCollection[]> {
  const { rows, references } = await rowsOf(prisma, policy, viewer, collections);
  const titles = await linkTitles(prisma, rows);
  const byCollection = new Map<string, Row[]>();
  for (const row of rows) {
    const group = byCollection.get(row.collectionId);
    if (group) group.push(row);
    else byCollection.set(row.collectionId, [row]);
  }
  return collections.map((collection) =>
    toExport(collection, byCollection.get(collection.id) ?? [], references, titles),
  );
}

async function rowsOf(
  prisma: PrismaService,
  policy: CollectionPolicyService,
  viewer: AuthUser,
  collections: Collection[],
) {
  if (!collections.length) return { rows: [] as Row[], references: new Map<string, Collection>() };
  // One statement whatever the size: the collections go as one array parameter, and each row
  // brings its tags (in order) and who added it.
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT r.id, r.collection_id AS "collectionId", r.kind, r.url,
      r.linked_collection_id AS "linkedCollectionId", r.title_override AS "titleOverride",
      r.section_description AS "sectionDescription", r.note, r.created_at AS "createdAt",
      u.username AS "addedBy",
      COALESCE((SELECT array_agg(t.name ORDER BY it.position) FROM item_tags it
        JOIN tags t ON t.id = it.tag_id WHERE it.item_id = r.id), '{}') AS tags
    FROM resources r LEFT JOIN users u ON u.id = r.added_by_user_id
    WHERE r.collection_id = ANY(${collections.map((c) => c.id)}::uuid[])
    ORDER BY r.collection_id, r.position`;
  return { rows, references: await policy.readableReferences(rows, viewer) };
}

// Stored page titles and descriptions (an export never asks for a lookup). `= ANY` takes any
// number of addresses as one parameter.
async function linkTitles(prisma: PrismaService, rows: Row[]): Promise<Titles> {
  const urls = [
    ...new Set(
      rows.flatMap((r) => (r.kind === ResourceKind.EXTERNAL_LINK && r.url ? [r.url] : [])),
    ),
  ];
  if (!urls.length) return new Map();
  const found = await prisma.$queryRaw<
    { url: string; title: string | null; description: string | null }[]
  >`SELECT url, title, description FROM link_metadata WHERE url = ANY(${urls}::text[])`;
  return new Map(found.map((row) => [row.url, row]));
}

function toExport(
  collection: Collection,
  rows: Row[],
  references: Map<string, Collection>,
  titles: Titles,
): ExportCollection {
  const lead: ExportEntry[] = [];
  const sections: ExportSection[] = [];
  for (const row of withoutEmptySections(rows)) {
    if (row.kind === ResourceKind.HEADING) {
      sections.push({
        title: row.titleOverride ?? "Untitled section",
        ...(row.sectionDescription ? { description: row.sectionDescription } : {}),
        entries: [],
      });
      continue;
    }
    (sections.at(-1)?.entries ?? lead).push(entryOf(row, references, titles));
  }
  return {
    id: collection.id,
    title: collection.title,
    ...(collection.description ? { description: collection.description } : {}),
    visibility: collection.visibility,
    updatedAt: collection.updatedAt,
    lead,
    sections,
  };
}

function entryOf(row: Row, references: Map<string, Collection>, titles: Titles): ExportEntry {
  const note = row.note ? { note: row.note } : {};
  if (row.kind === ResourceKind.COLLECTION_LINK) {
    const target = references.get(row.id);
    return {
      kind: "reference",
      target: target ? { id: target.id, title: target.title } : null,
      ...note,
    };
  }
  const url = row.url ?? "";
  const page = titles.get(url);
  return {
    kind: "link",
    title: row.titleOverride ?? page?.title ?? (url || "Untitled"),
    url,
    ...(page?.description ? { description: page.description } : {}),
    ...note,
    tags: row.tags,
    ...(row.addedBy ? { addedBy: row.addedBy } : {}),
    addedAt: row.createdAt,
  };
}

/**
 * How much is loaded and written at a time. Made whole, a workbook of 10,000 short links (about 2 MB
 * of text) only just fit the worker's 256 MB and one of 20,000 was killed for memory; written in
 * batches within these, 200,000 fit. So an export's whole size doesn't matter (its file stops at
 * 50 MB); a single collection beyond them is refused. Rows are links, sections and references; text
 * is the bytes of the collection's and its rows' titles, descriptions, addresses, notes and tags.
 */
const BATCH_ROWS = 5_000;
const BATCH_TEXT = 1_000_000;

/**
 * What an export will hold, counted before anything is loaded: its links and rows (each collection
 * counts as one), whether one collection is too big to make, and the collections in batches, in
 * order, each small enough to load and write at once.
 */
export async function measureExport(prisma: PrismaService, collections: Collection[]) {
  const sizes = await prisma.$queryRaw<{ id: string; rows: number; links: number; text: number }[]>`
    WITH items AS (
      SELECT r.collection_id, r.kind,
        octet_length(COALESCE(r.url, '')) + octet_length(COALESCE(r.title_override, ''))
        + octet_length(COALESCE(r.note, '')) + octet_length(COALESCE(r.section_description, ''))
        + octet_length(COALESCE(m.title, '')) + octet_length(COALESCE(m.description, ''))
        + COALESCE((SELECT sum(octet_length(t.name)) FROM item_tags it JOIN tags t ON t.id = it.tag_id
            WHERE it.item_id = r.id), 0) AS bytes
      FROM resources r LEFT JOIN link_metadata m ON m.url = r.url
      WHERE r.collection_id = ANY(${collections.map((c) => c.id)}::uuid[])
    )
    SELECT c.id, count(i.collection_id)::int AS rows,
      (count(*) FILTER (WHERE i.kind = 'external_link'))::int AS links,
      (octet_length(c.title) + octet_length(COALESCE(c.description, ''))
        + COALESCE(sum(i.bytes), 0))::int AS text
    FROM collections c LEFT JOIN items i ON i.collection_id = c.id
    WHERE c.id = ANY(${collections.map((c) => c.id)}::uuid[])
    GROUP BY c.id`;
  const byId = new Map(sizes.map((size) => [size.id, size]));
  const batches: Collection[][] = [];
  let rows = 0;
  let text = 0;
  let total = { links: 0, rows: 0, tooBig: false };
  for (const collection of collections) {
    const size = byId.get(collection.id) ?? { rows: 0, links: 0, text: 0 };
    total = {
      links: total.links + size.links,
      rows: total.rows + size.rows + 1,
      tooBig: total.tooBig || size.rows > BATCH_ROWS || size.text > BATCH_TEXT,
    };
    if (!batches.length || rows + size.rows > BATCH_ROWS || text + size.text > BATCH_TEXT) {
      batches.push([]);
      rows = 0;
      text = 0;
    }
    batches.at(-1)?.push(collection);
    rows += size.rows;
    text += size.text;
  }
  return { ...total, batches };
}
