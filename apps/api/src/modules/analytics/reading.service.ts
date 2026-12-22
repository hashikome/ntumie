import { Injectable } from "@nestjs/common";
import {
  type AnalyticsMetric,
  type AnalyticsPeriod,
  type AnalyticsTile,
  fewestShown,
  type HubAnalytics,
  readerCount,
  type ViewSource,
  viewSources,
} from "@ntumie/types";
import { ResourceKind } from "../../common/enums/resource-kind.enum";
import { appError } from "../../common/errors/app-exception";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { PrismaService } from "../../database/prisma.service";
import { hubCollectionsFor } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { hubRole, runsHub } from "../hubs/current-hub";
import { hubPeople } from "../hubs/hub-people";
import type { HubAnalyticsQueryDto } from "./dto/reading.dto";
import { utcDay } from "./reading-counts";

const TOP = 6;
const LINKS = 8;

type DayCount = { day: string; n: number };
type KeyCount = { key: string; n: number };
type SubscriberDay = { day: string; gained: number; lost: number };

/**
 * Reading counts for a hub's owners and managers (ADR: first-party reading counts): a view of a
 * collection and a click on one of its links, each counted once per beacon, by day, with no reader,
 * address or agent kept. The hub's own people and its contributors are not counted. Analytics reads
 * them back with the period before, and gives a count of readers' actions from 1 to 4 as "few".
 */
@Injectable()
export class ReadingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
  ) {}

  async recordView(
    collectionId: string,
    eventId: string,
    source: ViewSource,
    viewer: AuthUser | null,
    linkKey?: string,
  ) {
    return this.prisma.withAuthority(async () => {
      const collection = await this.prisma.collection.findUnique({ where: { id: collectionId } });
      if (!collection) throw appError("not_found");
      const access = await this.policy.requireRead(collection, viewer, linkKey);
      if (access.keeps || !(await this.firstTime(eventId))) return { counted: false };
      await this.prisma.$executeRaw`
        INSERT INTO collection_daily_views (collection_id, day, source, count)
        VALUES (${collectionId}::uuid, ${utcDay()}::date, ${source}, 1)
        ON CONFLICT (collection_id, day, source)
        DO UPDATE SET count = collection_daily_views.count + 1`;
      return { counted: true };
    });
  }

  async recordClick(
    resourceId: string,
    eventId: string,
    viewer: AuthUser | null,
    linkKey?: string,
  ) {
    return this.prisma.withAuthority(async () => {
      const resource = await this.prisma.resource.findUnique({
        where: { id: resourceId },
        include: { collection: true },
      });
      if (!resource || resource.kind !== ResourceKind.EXTERNAL_LINK) throw appError("not_found");
      const access = await this.policy.requireRead(resource.collection, viewer, linkKey);
      if (access.keeps || !(await this.firstTime(eventId))) return { counted: false };
      await this.prisma.$executeRaw`
        INSERT INTO resource_daily_clicks (resource_id, day, count)
        VALUES (${resourceId}::uuid, ${utcDay()}::date, 1)
        ON CONFLICT (resource_id, day) DO UPDATE SET count = resource_daily_clicks.count + 1`;
      return { counted: true };
    });
  }

  /** Whether this beacon is new: a retry with the same event id counts once. */
  private async firstTime(eventId: string): Promise<boolean> {
    const added = await this.prisma.readingEvent.createMany({
      data: { eventId },
      skipDuplicates: true,
    });
    return added.count > 0;
  }

  /** Manage › Analytics: the period and the one before it, for the hub or one of its collections. */
  async hub(hubId: string, user: AuthUser, query: HubAnalyticsQueryDto): Promise<HubAnalytics> {
    if (!runsHub(await hubRole(this.prisma, user.userId, hubId))) throw appError("forbidden");
    const period: AnalyticsPeriod = query.period ?? 28;
    const collections = await this.prisma.collection.findMany({
      where: await hubCollectionsFor(this.prisma, hubId, user.userId),
      select: { id: true, title: true },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    });
    const only = query.collection ?? null;
    if (only && !collections.some((c) => c.id === only)) throw appError("not_found");
    const ids = only ? [only] : collections.map((c) => c.id);
    // Saves count readers': the hub's own people are left out, as they are from views.
    const people = await hubPeople(this.prisma, hubId);
    // Oldest first: the period before, then the period.
    const days = Array.from({ length: 2 * period }, (_, i) => utcDay(2 * period - 1 - i));
    const from = days[0];
    const start = days[period];
    const [views, clicks, saves, sources, perViews, perClicks, perSaves, links, subs, hub] =
      await Promise.all([
        this.prisma.$queryRaw<DayCount[]>`
          SELECT to_char(day, 'YYYY-MM-DD') AS day, sum(count)::int AS n
          FROM collection_daily_views
          WHERE collection_id = ANY(${ids}::uuid[]) AND day >= ${from}::date GROUP BY day`,
        this.prisma.$queryRaw<DayCount[]>`
          SELECT to_char(c.day, 'YYYY-MM-DD') AS day, sum(c.count)::int AS n
          FROM resource_daily_clicks c JOIN resources r ON r.id = c.resource_id
          WHERE r.collection_id = ANY(${ids}::uuid[]) AND c.day >= ${from}::date GROUP BY c.day`,
        this.prisma.$queryRaw<DayCount[]>`
          SELECT to_char((saved_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day, count(*)::int AS n
          FROM collection_saves
          WHERE collection_id = ANY(${ids}::uuid[]) AND user_id <> ALL(${people}::uuid[])
            AND (saved_at AT TIME ZONE 'UTC')::date >= ${from}::date
          GROUP BY 1`,
        this.prisma.$queryRaw<KeyCount[]>`
          SELECT source AS key, sum(count)::int AS n FROM collection_daily_views
          WHERE collection_id = ANY(${ids}::uuid[]) AND day >= ${start}::date GROUP BY source`,
        this.prisma.$queryRaw<KeyCount[]>`
          SELECT collection_id::text AS key, sum(count)::int AS n FROM collection_daily_views
          WHERE collection_id = ANY(${ids}::uuid[]) AND day >= ${start}::date
          GROUP BY collection_id`,
        this.prisma.$queryRaw<KeyCount[]>`
          SELECT r.collection_id::text AS key, sum(c.count)::int AS n
          FROM resource_daily_clicks c JOIN resources r ON r.id = c.resource_id
          WHERE r.collection_id = ANY(${ids}::uuid[]) AND c.day >= ${start}::date
          GROUP BY r.collection_id`,
        this.prisma.$queryRaw<KeyCount[]>`
          SELECT collection_id::text AS key, count(*)::int AS n FROM collection_saves
          WHERE collection_id = ANY(${ids}::uuid[]) AND user_id <> ALL(${people}::uuid[])
            AND (saved_at AT TIME ZONE 'UTC')::date >= ${start}::date
          GROUP BY collection_id`,
        this.prisma.$queryRaw<
          {
            id: string;
            url: string | null;
            title: string | null;
            site: string | null;
            collection_id: string;
            n: number;
          }[]
        >`
          SELECT r.id, r.url, coalesce(r.title_override, m.title) AS title, m.site_name AS site,
                 r.collection_id, sum(c.count)::int AS n
          FROM resource_daily_clicks c
          JOIN resources r ON r.id = c.resource_id
          LEFT JOIN link_metadata m ON m.url = r.url
          WHERE r.collection_id = ANY(${ids}::uuid[]) AND c.day >= ${start}::date
          GROUP BY r.id, r.url, r.title_override, m.title, m.site_name, r.collection_id
          ORDER BY n DESC, r.id LIMIT ${LINKS}`,
        only
          ? ([] as SubscriberDay[])
          : this.prisma.$queryRaw<SubscriberDay[]>`
              SELECT to_char(day, 'YYYY-MM-DD') AS day, gained, lost FROM hub_daily_subscribers
              WHERE hub_id = ${hubId}::uuid AND day >= ${from}::date`,
        this.prisma.hub.findUniqueOrThrow({
          where: { id: hubId },
          select: { subscriberCount: true },
        }),
      ]);
    const byDay = (rows: DayCount[]) => {
      const counts = new Map(rows.map((row) => [row.day, row.n]));
      return days.map((day) => counts.get(day) ?? 0);
    };
    const gained = new Map(subs.map((row) => [row.day, row.gained]));
    const daily: Partial<Record<AnalyticsMetric, number[]>> = {
      views: byDay(views),
      clicks: byDay(clicks),
      saves: byDay(saves),
      ...(only ? {} : { subscribers: days.map((day) => gained.get(day) ?? 0) }),
    };
    const exact = (metric: AnalyticsMetric) => metric === "subscribers";
    const tiles: HubAnalytics["tiles"] = {};
    const series: HubAnalytics["series"] = {};
    for (const [metric, counts] of Object.entries(daily) as [AnalyticsMetric, number[]][]) {
      const before = sum(counts.slice(0, period));
      const now = sum(counts.slice(period));
      tiles[metric] = tile(now, before, exact(metric));
      series[metric] = counts.slice(period).map((n) => (exact(metric) ? n : readerCount(n)));
    }
    const count = (rows: KeyCount[]) => new Map(rows.map((row) => [row.key, row.n]));
    const [v, c, s] = [count(perViews), count(perClicks), count(perSaves)];
    const titles = new Map(collections.map((row) => [row.id, row.title]));
    const top = ids
      .map((id) => ({ id, views: v.get(id) ?? 0, clicks: c.get(id) ?? 0, saves: s.get(id) ?? 0 }))
      .sort(
        (a, b) =>
          b.views - a.views ||
          b.clicks - a.clicks ||
          b.saves - a.saves ||
          (titles.get(a.id) ?? "").localeCompare(titles.get(b.id) ?? ""),
      )
      .slice(0, TOP)
      .map((row) => ({
        id: row.id,
        title: titles.get(row.id) ?? "",
        views: readerCount(row.views),
        clicks: readerCount(row.clicks),
        saves: readerCount(row.saves),
      }));
    const seen = sum(sources.map((row) => row.n));
    const bySource = new Map(sources.map((row) => [row.key, row.n]));
    const lost = sum(subs.filter((row) => row.day >= start).map((row) => row.lost));
    return {
      period,
      collectionId: only,
      collections,
      days: days.slice(period),
      tiles,
      series,
      top,
      // Below five views, shares of them would give the counts away.
      sources:
        seen < fewestShown
          ? null
          : viewSources
              .map((source) => ({
                source,
                percent: Math.round(((bySource.get(source) ?? 0) / seen) * 100),
              }))
              .sort((a, b) => b.percent - a.percent),
      links: links.map((row) => ({
        resourceId: row.id,
        title: row.title ?? row.url ?? "",
        site: row.site ?? host(row.url),
        collection: { id: row.collection_id, title: titles.get(row.collection_id) ?? "" },
        clicks: readerCount(row.n),
      })),
      subscribers: only
        ? null
        : {
            now: hub.subscriberCount,
            gained: sum(daily.subscribers?.slice(period) ?? []),
            lost,
          },
    };
  }
}

const sum = (counts: number[]) => counts.reduce((total, n) => total + n, 0);

const host = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

/** A tile: the period's count and its change from the period before. */
function tile(now: number, before: number, exact: boolean): AnalyticsTile {
  const few = (n: number) => !exact && n > 0 && n < fewestShown;
  return {
    now: exact ? now : readerCount(now),
    change:
      few(now) || few(before)
        ? null
        : before === 0
          ? now > 0
            ? "new"
            : null
          : Math.round(((now - before) / before) * 100),
  };
}
