/**
 * Reading counts: how a hub's collections are read, for its owner and managers. Counts only, never
 * who; kept as daily totals for 180 days.
 */

/** The periods Analytics compares, each with the one before it. */
export const analyticsPeriods = [7, 28, 90] as const;
export type AnalyticsPeriod = (typeof analyticsPeriods)[number];

/** Where a view came from, as a category only (never the referrer). */
export const viewSources = ["discover", "search", "hub", "shared", "other"] as const;
export type ViewSource = (typeof viewSources)[number];

/** A count of readers' saves: from 1 to 4 it reads "fewer than 5" ("few"), so no one is singled out.
 * Views and clicks are exact: they keep no reader. */
export type ReaderCount = number | "few";

/** Below this, a count of saves is not given exactly. */
export const fewestShown = 5;

export const readerCount = (n: number): ReaderCount => (n > 0 && n < fewestShown ? "few" : n);

export const analyticsMetrics = ["views", "clicks", "saves", "subscribers"] as const;
export type AnalyticsMetric = (typeof analyticsMetrics)[number];

export interface AnalyticsTile {
  now: ReaderCount;
  /** Percent change from the period before; "new" when the period before had none; null when
   * either side is "few" (the change would give the count away). */
  change: number | "new" | null;
}

export interface HubAnalytics {
  period: AnalyticsPeriod;
  /** One collection, or the whole hub. */
  collectionId: string | null;
  /** The hub's collections, for the filter. */
  collections: { id: string; title: string }[];
  /** The period's days, oldest first (UTC dates, YYYY-MM-DD). */
  days: string[];
  /** Subscribers are the hub's: absent for one collection. Only saves are ever "few". */
  tiles: Partial<Record<AnalyticsMetric, AnalyticsTile>>;
  series: Partial<Record<AnalyticsMetric, ReaderCount[]>>;
  /** The most viewed of the period, up to 6. */
  top: { id: string; title: string; views: number; clicks: number; saves: ReaderCount }[];
  /** Each source's share of the period's views, in percent; null with no views. */
  sources: { source: ViewSource; percent: number }[] | null;
  /** The links readers opened most, up to 8. */
  links: {
    resourceId: string;
    title: string;
    site: string;
    collection: { id: string; title: string };
    clicks: number;
  }[];
  subscribers: { now: number; gained: number; lost: number } | null;
}
