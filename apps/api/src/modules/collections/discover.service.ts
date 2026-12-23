import { Injectable } from "@nestjs/common";
import type {
  Collection,
  CursorMeta,
  DiscoverOverview,
  ForYouPick,
  HubCard,
  PopularTag,
} from "@ntumie/types";
import { ResourceKind } from "src/common/enums/resource-kind.enum";
import { offsetCursor, offsetFrom } from "src/common/utils/cursor.util";
import { PrismaService } from "src/database/prisma.service";
import { Prisma } from "src/generated/prisma/client";
import { appError } from "../../common/errors/app-exception";
import { readerSave } from "../analytics/reading-counts";
import { openHubJoin, openPublic, openPublicCollections } from "../hubs/availability";
import { hubsOf } from "../hubs/current-hub";
import { CollectionsService } from "./collections.service";

export type CollectionOrder = "popular" | "newest";
export type HubOrder = "subscribers" | "newest";

// Readers' saves of `c` (ADR-0083), all time or in the last 30 days.
const savesOf = (lastMonth = false) => Prisma.sql`(SELECT COUNT(*) FROM collection_saves s
  WHERE s.collection_id = c.id AND ${readerSave}
  ${lastMonth ? Prisma.sql`AND s.saved_at > now() - interval '30 days'` : Prisma.empty})`;

// Popular this month: readers' saves in the last 30 days, then the latest update. Newest: first
// published, latest first.
const collectionOrder = (order: CollectionOrder) =>
  order === "newest"
    ? Prisma.sql`c.published_at DESC NULLS LAST, c.id DESC`
    : Prisma.sql`${savesOf(true)} DESC, c.updated_at DESC, c.id DESC`;

/**
 * Discover: what the public can read, ordered and grouped (PRODUCT §1.6). Public collections and
 * the hubs holding them only; a viewer is used to leave out their own hubs and say which collections
 * they saved, never to show more.
 */
@Injectable()
export class DiscoverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly collections: CollectionsService,
  ) {}

  /** Everything: a taste of each list in one read. */
  async overview(viewerId?: string): Promise<DiscoverOverview> {
    const own = viewerId ? (await hubsOf(this.prisma, viewerId)).map((hub) => hub.id) : [];
    const [forYou, popular, hubs, newest, tags] = await Promise.all([
      viewerId ? this.forYou(viewerId, own) : [],
      this.ranked("popular", 3, viewerId),
      this.hubs("subscribers", 4, own),
      this.ranked("newest", 3, viewerId),
      this.popularTags(12),
    ]);
    return { forYou, popular, hubs, newest, tags };
  }

  /** A full list, a page at a time: by popularity or age, optionally one tag's. */
  async list(
    input: { order: CollectionOrder; tag?: string; cursor?: string; limit?: number },
    viewerId?: string,
  ): Promise<{ items: Collection[]; meta: CursorMeta }> {
    const limit = input.limit ?? 20;
    const offset = offsetFrom(input.cursor);
    if (offset === null) throw appError("invalid_cursor");
    // One tag's collections; or Popular this month, only what readers saved this month.
    const only = input.tag
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM collection_tags ct JOIN tags t ON t.id = ct.tag_id
          WHERE ct.collection_id = c.id AND t.name = ${input.tag})`
      : input.order === "popular"
        ? Prisma.sql`AND ${savesOf(true)} > 0`
        : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Array<{ id: string; total: number }>>`
      SELECT c.id, (COUNT(*) OVER ())::int AS total ${openPublicCollections}
      WHERE ${openPublic} ${only}
      ORDER BY ${collectionOrder(input.order)}
      OFFSET ${offset} LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    return {
      items: await this.collections.listingsInOrder(
        page.map((row) => row.id),
        viewerId,
      ),
      meta: {
        // The window counts every match before the page is cut; an empty page reads as none.
        total: rows[0]?.total ?? 0,
        limit,
        nextCursor: rows.length > limit ? offsetCursor(offset + limit) : null,
      },
    };
  }

  /**
   * Hubs worth subscribing to: hubs with a public collection and an active owner, by subscribers
   * (then public collections) or newest first; `leaveOut` drops the viewer's own.
   */
  async hubs(order: HubOrder, limit: number, leaveOut: string[] = []): Promise<HubCard[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT h.id FROM hubs h ${openHubJoin}
      WHERE h.public_collection_count > 0 AND h.id <> ALL(${leaveOut}::uuid[])
      ORDER BY ${
        order === "newest"
          ? Prisma.sql`h.created_at DESC`
          : Prisma.sql`h.subscriber_count DESC, h.public_collection_count DESC`
      }, h.id DESC
      LIMIT ${limit}`;
    return this.collections.hubCards(rows.map(({ id }) => id));
  }

  /**
   * For you: public collections sharing tags with the public collections the viewer saved, not saved
   * by them and not in their hubs; by tags shared, then readers' saves; each with the latest save that led there.
   */
  async forYou(viewerId: string, own: string[], limit = 3): Promise<ForYouPick[]> {
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; because_id: string; because_title: string }>
    >`
      WITH mine AS (
        -- Only saves still public and open to everyone: the tags of a collection the viewer can no
        -- longer read must not shape what they're shown.
        SELECT ct.tag_id, c.id AS collection_id, s.title, s.saved_at
        ${openPublicCollections}
        JOIN collection_saves s ON s.collection_id = c.id AND s.user_id = ${viewerId}::uuid
        JOIN collection_tags ct ON ct.collection_id = c.id
        WHERE ${openPublic}
      )
      SELECT c.id,
             (array_agg(m.collection_id ORDER BY m.saved_at DESC))[1]::text AS because_id,
             (array_agg(m.title ORDER BY m.saved_at DESC))[1] AS because_title
      ${openPublicCollections}
      JOIN collection_tags ct ON ct.collection_id = c.id
      JOIN mine m ON m.tag_id = ct.tag_id
      WHERE ${openPublic} AND c.hub_id <> ALL(${own}::uuid[])
        AND NOT EXISTS (SELECT 1 FROM collection_saves x
          WHERE x.collection_id = c.id AND x.user_id = ${viewerId}::uuid)
      GROUP BY c.id
      ORDER BY COUNT(DISTINCT ct.tag_id) DESC, ${savesOf()} DESC, c.id DESC
      LIMIT ${limit}`;
    const listings = await this.collections.listingsInOrder(
      rows.map((row) => row.id),
      viewerId,
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return listings.flatMap((collection) => {
      const row = byId.get(collection.id);
      return row
        ? [{ collection, because: { collectionId: row.because_id, title: row.because_title } }]
        : [];
    });
  }

  /** Tags most used across public collections active in the last 90 days (PRODUCT §1.6). */
  async popularTags(limit: number): Promise<PopularTag[]> {
    return this.prisma.$queryRaw<PopularTag[]>`
      SELECT t.name, COUNT(*)::int AS collections
      ${openPublicCollections}
      JOIN collection_tags ct ON ct.collection_id = c.id
      JOIN tags t ON t.id = ct.tag_id
      WHERE ${openPublic} AND c.updated_at > now() - interval '90 days'
      GROUP BY t.name
      ORDER BY collections DESC, t.name ASC
      LIMIT ${limit}`;
  }

  // Guides worth following (Landing): public collections ranked by how complete a guide they are,
  // then by readers' saves, then by the latest update. Completeness is one point each for a
  // description, two or more sections, three or more links, no empty section, notes on at least
  // half the links, and a fetched title and description on at least half the links (a link to
  // another collection shows that collection's own). There is no minimum: the best available are
  // shown. A collection with no links is never recommended.
  async guides(limit: number) {
    const ranked = await this.prisma.$queryRaw<Array<{ id: string }>>`
      WITH items AS (
        SELECT r.collection_id, r.kind, r.note,
               LEAD(r.kind) OVER (PARTITION BY r.collection_id ORDER BY r.position) AS next_kind,
               r.kind = ${ResourceKind.COLLECTION_LINK} OR (
                 m.state = 'ready'
                 AND btrim(coalesce(m.title, '')) <> ''
                 AND btrim(coalesce(m.description, '')) <> ''
               ) AS described
        FROM resources r
        JOIN collections c ON c.id = r.collection_id AND c.visibility = 'public'
        LEFT JOIN link_metadata m ON m.url = r.url
      ), stats AS (
        SELECT collection_id,
               COUNT(*) FILTER (WHERE kind = ${ResourceKind.HEADING}) AS sections,
               COUNT(*) FILTER (WHERE kind <> ${ResourceKind.HEADING}) AS links,
               COUNT(*) FILTER (WHERE kind <> ${ResourceKind.HEADING} AND btrim(coalesce(note, '')) <> '') AS noted,
               COUNT(*) FILTER (WHERE kind <> ${ResourceKind.HEADING} AND described) AS described,
               COUNT(*) FILTER (
                 WHERE kind = ${ResourceKind.HEADING} AND (next_kind IS NULL OR next_kind = ${ResourceKind.HEADING})
               ) AS empty_sections
        FROM items
        GROUP BY collection_id
      )
      SELECT c.id
      ${openPublicCollections}
      JOIN stats st ON st.collection_id = c.id
      WHERE ${openPublic} AND st.links > 0
      ORDER BY
        (btrim(coalesce(c.description, '')) <> '')::int
          + (st.sections >= 2)::int
          + (st.links >= 3)::int
          + (st.sections > 0 AND st.empty_sections = 0)::int
          + (st.noted * 2 >= st.links)::int
          + (st.described * 2 >= st.links)::int DESC,
        ${savesOf()} DESC,
        c.updated_at DESC,
        c.id DESC
      LIMIT ${limit}`;
    return this.collections.listingsInOrder(ranked.map(({ id }) => id));
  }

  private async ranked(order: CollectionOrder, limit: number, viewerId?: string) {
    return (await this.list({ order, limit }, viewerId)).items;
  }
}
