import {
  type AnalyticsMetric,
  type AnalyticsPeriod,
  type AnalyticsTile,
  analyticsMetrics,
  analyticsPeriods,
  type HubAnalytics,
  type ShareAnalytics,
  type ShareDestination,
  type ShareKind,
  type ViewSource,
} from "@ntumie/types";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AnalyticsChart } from "../../../../components/analytics-chart";
import { LocalTime } from "../../../../components/local-time";
import { NotInRole } from "../../../../components/manage-refusals";
import { OperatorFailure } from "../../../../components/operator-failure";
import { SelectNav } from "../../../../components/select-nav";
import { type ApiPath, queryValue } from "../../../../lib/http";
import { manageAccess } from "../../../../lib/manage-access";
import { runsHub } from "../../../../lib/manage-sections";
import { operatorRead } from "../../../../lib/operator-read";
import { isUuid } from "../../../../lib/validation";
import { readerNumber } from "../../../../lib/words";

export const metadata: Metadata = { title: "Analytics · Manage" };
export const dynamic = "force-dynamic";

const periodLabel: Record<AnalyticsPeriod, string> = {
  7: "Last 7 days",
  28: "Last 28 days",
  90: "Last 90 days",
};
const metricLabel: Record<AnalyticsMetric, string> = {
  views: "Views",
  clicks: "Link clicks",
  saves: "Saves",
  subscribers: "New subscribers",
};
const sourceLabel: Record<ViewSource, string> = {
  discover: "Discover",
  search: "Search",
  hub: "Your hub page",
  shared: "Shared links",
  other: "Other sites",
};
const kindLabel: Record<ShareKind, string> = { collection: "Collection", hub: "Hub", site: "Site" };
const destinationLabel: Record<ShareDestination, string> = {
  copy_link: "Copied link",
  whatsapp: "WhatsApp",
  x: "X",
  linkedin: "LinkedIn",
  email: "Email",
  native: "The phone's share menu",
};

// Manage › Analytics (prototype analytics.js): how the hub is doing for those who run it, as a
// channel's studio shows it, counts only and never who; `/manage/analytics/<collection>` is filtered
// to one collection. The team sees the service's sharing too (`/manage/analytics/service`), beside
// their hub's when they run one.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ sub?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ sub = [] }, query] = await Promise.all([params, searchParams]);
  const part = sub[0];
  if (sub.length > 1 || (part !== undefined && part !== "service" && !isUuid(part))) notFound();
  const period = analyticsPeriods.find((p) => String(p) === queryValue(query.period)) ?? 28;
  const metric = analyticsMetrics.find((m) => m === queryValue(query.metric)) ?? null;
  const keep = new URLSearchParams({
    ...(period === 28 ? {} : { period: String(period) }),
    ...(metric ? { metric } : {}),
  });
  // The collection select, sent without a script, comes back as its address.
  const chosen = queryValue(query.c);
  if (chosen !== undefined && !part)
    redirect(
      `/manage/analytics${isUuid(chosen) ? `/${chosen}` : ""}${keep.size ? `?${keep}` : ""}`,
    );
  const here = part ? `/manage/analytics/${part}` : "/manage/analytics";
  const { allowed, hub, session, role } = await manageAccess("analytics", here);
  if (!allowed) return <NotInRole />;
  const runs = hub && runsHub(role) ? hub : null;
  const team = Boolean(session.teamRole);
  const service = part === "service" || !runs;
  if (service && !team) return <NotInRole />;
  const tabs =
    runs && team ? (
      <nav className="segm an-scope" aria-label="Whose analytics">
        <a className="segm-o" href="/manage/analytics" aria-current={service ? undefined : "page"}>
          {runs.name}
        </a>
        <a
          className="segm-o"
          href="/manage/analytics/service"
          aria-current={service ? "page" : undefined}
        >
          The service
        </a>
      </nav>
    ) : null;
  const head = (
    <>
      <h1 id="mg-h">Analytics</h1>
      <p className="set-hint mg-sub">
        {service
          ? "How the service is doing, for the team."
          : "How your hub is doing. Counts only: never who."}
      </p>
      {tabs}
    </>
  );
  if (service) {
    const result = await operatorRead<ShareAnalytics>(
      "/api/v1/share/analytics?scope=service",
      here,
    );
    if (!result.ok) return <OperatorFailure error={result} returnTo={here} />;
    return (
      <div className="mg-page">
        {head}
        <ServiceView data={result.data} here={here} />
      </div>
    );
  }
  if (!runs) return <NotInRole />;
  const collection = part ?? null;
  const api = new URLSearchParams({
    period: String(period),
    ...(collection ? { collection } : {}),
  });
  const result = await operatorRead<HubAnalytics>(
    `/api/v1/hubs/${runs.id}/analytics?${api}` as ApiPath,
    here,
  );
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) return <OperatorFailure error={result} returnTo={here} />;
  return (
    <div className="mg-page">
      {head}
      <HubView data={result.data} here={here} metric={metric} />
    </div>
  );
}

function change(tile: AnalyticsTile, period: number) {
  if (tile.change === null) return null;
  if (tile.change === "new") return <span className="an-ch">New this period</span>;
  return (
    <span className={`an-ch ${tile.change >= 0 ? "up" : "down"}`}>
      {tile.change >= 0 ? "+" : "−"}
      {Math.abs(tile.change)}% vs the {period} days before
    </span>
  );
}

function HubView({
  data,
  here,
  metric,
}: {
  data: HubAnalytics;
  here: string;
  metric: AnalyticsMetric | null;
}) {
  const metrics = analyticsMetrics.filter((m) => data.tiles[m]);
  const shown = metric && data.tiles[metric] ? metric : "views";
  const period = String(data.period);
  const one = data.collectionId;
  return (
    <>
      <div className="mg-filters an-filters">
        <SelectNav
          id="an-col"
          label="Collection"
          name="c"
          value={one ?? ""}
          options={[
            ["", "All collections"],
            ...data.collections.map((c): [string, string] => [c.id, c.title]),
          ]}
          action="/manage/analytics"
          hidden={{
            ...(data.period === 28 ? {} : { period }),
            ...(metric ? { metric } : {}),
          }}
        />
        <SelectNav
          id="an-period"
          label="Period"
          name="period"
          value={period}
          options={analyticsPeriods.map((p): [string, string] => [String(p), periodLabel[p]])}
          action={here}
          hidden={metric ? { metric } : {}}
        />
      </div>
      <form
        className="an-tiles"
        method="get"
        action={here}
        aria-label="Choose what the chart shows"
      >
        {data.period !== 28 && <input type="hidden" name="period" value={period} />}
        {metrics.map((m) => {
          const tile = data.tiles[m] as AnalyticsTile;
          return (
            <button
              key={m}
              className="an-tile"
              type="submit"
              name="metric"
              value={m}
              aria-pressed={metric === m}
            >
              <span className="an-tl">{metricLabel[m]}</span>
              <b>{readerNumber(tile.now)}</b>
              {change(tile, data.period)}
            </button>
          );
        })}
      </form>
      <section className="mg-card an-chart-card" aria-labelledby="an-ch-h">
        <h2 id="an-ch-h">{metricLabel[shown]}, by day</h2>
        <AnalyticsChart
          days={data.days}
          values={data.series[shown] ?? []}
          name={metricLabel[shown]}
        />
      </section>
      <div className="an-cols">
        <section className="mg-card" aria-labelledby="an-top-h">
          <h2 id="an-top-h">{one ? "This collection" : "Top collections"}</h2>
          <div className="mg-scroll">
            <table className="mg-table an-table">
              <thead>
                <tr>
                  <th scope="col">Collection</th>
                  <th scope="col">Views</th>
                  <th scope="col">Clicks</th>
                  <th scope="col">Saves</th>
                </tr>
              </thead>
              <tbody>
                {data.top.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <a href={`/manage/analytics/${row.id}`}>{row.title}</a>
                    </td>
                    <td>{readerNumber(row.views)}</td>
                    <td>{readerNumber(row.clicks)}</td>
                    <td>{readerNumber(row.saves)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="mg-card" aria-labelledby="an-src-h">
          <h2 id="an-src-h">Where readers come from</h2>
          {data.sources ? (
            <ul className="an-bars">
              {data.sources.map((row) => (
                <li key={row.source}>
                  <span className="an-bl">{sourceLabel[row.source]}</span>
                  <span className="an-bar" aria-hidden="true">
                    <span style={{ width: `${row.percent}%` }} />
                  </span>
                  <span className="an-bv">{row.percent}%</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="set-hint">No views in this period.</p>
          )}
          <p className="set-hint">Shared links count WhatsApp, email and copied links together.</p>
        </section>
      </div>
      <section className="mg-card" aria-labelledby="an-ln-h">
        <h2 id="an-ln-h">Links readers open most</h2>
        {data.links.length ? (
          <div className="mg-scroll">
            <table className="mg-table an-table">
              <thead>
                <tr>
                  <th scope="col">Link</th>
                  <th scope="col">In</th>
                  <th scope="col">Clicks</th>
                </tr>
              </thead>
              <tbody>
                {data.links.map((row) => (
                  <tr key={row.resourceId}>
                    <td>
                      <b>{row.title}</b>
                      <small className="an-site">{row.site}</small>
                    </td>
                    <td>{row.collection.title}</td>
                    <td>{readerNumber(row.clicks)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="set-hint">No links yet.</p>
        )}
      </section>
      {data.subscribers && (
        <section className="mg-card" aria-labelledby="an-sb-h">
          <h2 id="an-sb-h">Subscribers</h2>
          <div className="an-subs">
            <div>
              <b>{data.subscribers.now.toLocaleString("en")}</b>
              <span>now</span>
            </div>
            <div>
              <b>+{data.subscribers.gained.toLocaleString("en")}</b>
              <span>gained</span>
            </div>
            <div>
              <b>−{data.subscribers.lost.toLocaleString("en")}</b>
              <span>lost</span>
            </div>
            <div>
              <b>
                {data.subscribers.gained >= data.subscribers.lost ? "+" : "−"}
                {Math.abs(data.subscribers.gained - data.subscribers.lost).toLocaleString("en")}
              </b>
              <span>net, {periodLabel[data.period].toLowerCase()}</span>
            </div>
          </div>
          <p className="set-hint">
            Who subscribes is in <a href="/manage/access">Access</a>. Who saves is never shown:
            saves are private.
          </p>
        </section>
      )}
    </>
  );
}

function ServiceView({ data, here }: { data: ShareAnalytics; here: string }) {
  const n = (v: number) => v.toLocaleString("en");
  const share = (v: number) => (data.total ? `${Math.round((v / data.total) * 100)}%` : "0%");
  const table = (title: string, head: string, rows: [string, string, number][]) => (
    <section className="mg-card" aria-labelledby={`an-${head}`}>
      <h2 id={`an-${head}`}>{title}</h2>
      <div className="mg-scroll">
        <table className="mg-table an-table">
          <thead>
            <tr>
              <th scope="col">{head}</th>
              <th scope="col">Shares</th>
              <th scope="col">Share of all</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([key, label, count]) => (
              <tr key={key}>
                <td>{label}</td>
                <td>{n(count)}</td>
                <td>{share(count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
  return (
    <>
      <form className="set-hint an-updated" method="get" action={here}>
        Shares across the service, all time. Counts only: no messages, people or contents. Updated{" "}
        <LocalTime at={new Date().toISOString()} />{" "}
        <button className="btn quiet sm" type="submit">
          Refresh
        </button>
      </form>
      <div className="an-tiles static">
        {(
          [
            ["Shares", n(data.total)],
            ["Opened", n(data.opens)],
            ["Opened, of shares", share(data.opens)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="an-tile">
            <span className="an-tl">{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <div className="an-cols">
        {table(
          "By what",
          "Shared",
          data.byKind.map((row) => [row.kind, kindLabel[row.kind], row.count]),
        )}
        {table(
          "By where",
          "Where",
          data.byDestination.map((row) => [
            row.destination,
            destinationLabel[row.destination],
            row.count,
          ]),
        )}
      </div>
    </>
  );
}
