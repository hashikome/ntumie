import type { OperatorHub } from "@ntumie/types";
import type { ReactNode } from "react";
import { FormNotice } from "../../../components/form-notice";
import { HubActions } from "../../../components/hub-actions";
import { HubMark } from "../../../components/hub-mark";
import { Icon } from "../../../components/icon";
import { LocalTime } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { SentFilterBar } from "../../../components/people-list";
import { type ApiPath, failure, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
import { reasonParts } from "../../../lib/reason-parts";
import { isUuid } from "../../../lib/validation";
import { plural } from "../../../lib/words";

const hubStates: [string, string][] = [
  ["", "All hubs"],
  ["public", "Public"],
  ["held", "Held"],
  ["closed", "Closed"],
];
const ownerState: Record<OperatorHub["owner"]["state"], string> = {
  active: "",
  suspended: "Suspended from Ntumie",
  deactivated: "Deactivated",
  leaving: "Leaving Ntumie",
};

/**
 * Manage › Service › Hubs (prototype service.js hubsPage), for managers and the admin: the count,
 * the filter row (Search by name, handle, owner or ID; Status), and rows that open in place at its own address (`/manage/hubs/<id>`) with
 * its facts and actions. The team never opens a hub's private collections, edits its profile or
 * changes its people. The API checks every read and action again.
 */
export async function HubsPage({
  query,
  openId,
}: {
  query: Record<string, string | string[] | undefined>;
  openId?: string;
}) {
  const path = openId ? `/manage/hubs/${openId}` : "/manage/hubs";
  if (!(await manageAccess("hubs", path)).allowed) return <NotInRole />;
  if (openId && !isUuid(openId)) return <OperatorFailure error={failure("not_found", 404)} />;
  const q = (queryValue(query.q, 200) ?? "").trim();
  const state = hubStates.find(([value]) => value && value === queryValue(query.status))?.[0] ?? "";
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (state) params.set("state", state);
  const cursor = queryValue(query.cursor);
  if (cursor) params.set("cursor", cursor);
  const [list, open] = await Promise.all([
    operatorRead<OperatorHub[]>(
      `/api/v1/operations/hubs${params.size ? `?${params}` : ""}` as ApiPath,
      path,
    ),
    openId ? operatorRead<OperatorHub | null>(`/api/v1/operations/hubs/${openId}`, path) : null,
  ]);
  if (!list.ok) return <OperatorFailure error={list} returnTo={path} />;
  if (open && !open.ok) return <OperatorFailure error={open} returnTo={path} />;
  const opened = open?.ok ? open.data : null;
  if (openId && !opened) return <OperatorFailure error={failure("not_found", 404)} />;
  const kept = new URLSearchParams({ ...(q ? { q } : {}), ...(state ? { status: state } : {}) });
  const search = kept.size ? `?${kept}` : "";
  const total = list.meta?.total ?? list.data.length;
  const matching = list.meta?.matching ?? total;
  const rows = opened ? [opened, ...list.data.filter((h) => h.id !== opened.id)] : list.data;
  const next = list.meta?.nextCursor;

  const row = (h: OperatorHub) => {
    const on = h.id === opened?.id;
    return (
      <li key={h.id} className={`au-row${on ? " on" : ""}`}>
        <a
          className="au-line op-line"
          href={on ? `/manage/hubs${search}` : `/manage/hubs/${h.id}${search}`}
          aria-expanded={on}
          aria-label={`${h.name}${h.closed ? ", closed" : h.hold ? ", held" : ""}`}
          {...(on ? { "aria-controls": `hb-exp-${h.id}` } : {})}
        >
          <span className="acct-hubpic op-hubpic" aria-hidden="true">
            <HubMark hubId={h.id} seed={h.pictureSeed} size={40} />
          </span>
          <span className="op-who">
            <b>{h.name}</b>
            <span />
            <small>
              @{h.handle} · {h.owner.name} · {plural(h.publicCollections, "public collection")}
            </small>
          </span>
          <span className="op-end">
            {(h.closed || h.hold) && (
              <span className="mg-pill op-suspended">{h.closed ? "Closed" : "Held"}</span>
            )}
            <span className="au-chev" aria-hidden="true">
              <Icon name="down" />
            </span>
          </span>
        </a>
        {on && opened && <Panel hub={opened} href={`/manage/hubs/${h.id}`} />}
      </li>
    );
  };

  return (
    <div className="mg-page">
      <h1 id="mg-h">Hubs</h1>
      <p className="set-hint mg-sub">
        {(q || state) && matching !== total ? `${matching} of ` : ""}
        {plural(total, "hub")}
      </p>
      <FormNotice code={queryValue(query.notice, 64)} />
      <SentFilterBar
        action="/manage/hubs"
        method="get"
        placeholder="Name, handle or owner"
        q={q}
        values={{ status: state }}
        clearHref="/manage/hubs"
        selects={[{ name: "status", label: "Status", options: hubStates }]}
      />
      {rows.length ? (
        <ul className="au-list op-list">{rows.map(row)}</ul>
      ) : (
        <section className="card mg-card">
          <p className="set-hint pf-none">
            {q || state ? <>Nothing matches these filters.</> : "No hubs yet."}
          </p>
        </section>
      )}
      {next && (
        <p className="au-more">
          <a
            className="btn"
            href={`/manage/hubs?${new URLSearchParams({ ...Object.fromEntries(kept), cursor: next })}`}
          >
            More hubs
          </a>
        </p>
      )}
    </div>
  );
}

function Panel({ hub: h, href }: { hub: OperatorHub; href: string }) {
  const item = (term: string, value: ReactNode) => (
    <div>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </div>
  );
  const owner = ownerState[h.owner.state];
  const day = (at: string) => <LocalTime at={at} variant="day" />;
  const why = reasonParts(h.closed?.reason ?? h.hold?.reason ?? "");
  // The hub's state once, as a sentence (the row carries the mark): the team's hold or closing
  // first, then what its owner did.
  const status = h.closed ? (
    <>
      Closed by {h.closed.by ?? "a former team member"}.{why[0] && ` Reason: ${why[0]}.`}
      {h.deleteAfter && (
        <> Deleted with its collections on {day(h.deleteAfter)} unless it's reopened.</>
      )}
    </>
  ) : h.hold ? (
    <>
      Held by {h.hold.heldBy ?? "a former team member"} on {day(h.hold.heldAt)}.
      {why[0] && ` Reason: ${why[0]}`}
    </>
  ) : h.deleteAfter ? (
    <>Deleted by its owner: it goes for good on {day(h.deleteAfter)} unless they restore it.</>
  ) : h.hidden ? (
    "Hidden by its owner"
  ) : (
    "Public"
  );
  return (
    <section className="au-exp" id={`hb-exp-${h.id}`} aria-label={`Hub: ${h.name}`}>
      {h.openReports > 0 && (
        <p className="set-hint">
          {plural(h.openReports, "open report")} on this hub ·{" "}
          <a href={`/manage/reports/hub/${h.id}`}>Open in Reports</a>
        </p>
      )}
      <div className="au-cols">
        <div>
          <section className="au-sec">
            <h3>Hub</h3>
            <dl className="au-dl">
              {item("Name", h.name)}
              {item(
                "Handle",
                <>
                  @{h.handle}
                  {h.earlierHandles.length > 0 &&
                    ` · was ${h.earlierHandles.map((x) => `@${x}`).join(", ")}`}
                </>,
              )}
              {item("Hub ID", <code>{h.id}</code>)}
              {item("Status", status)}
            </dl>
          </section>
        </div>
        <div>
          <section className="au-sec">
            <h3>People and collections</h3>
            <dl className="au-dl">
              {item(
                "Owner",
                <>
                  <a href={`/manage/accounts/${h.owner.id}`}>{h.owner.name}</a>
                  {owner && ` · ${owner}`}
                </>,
              )}
              {item("Managers", String(h.managers))}
              {item("Editors", String(h.editors))}
              {item("Subscribers", h.subscribers.toLocaleString("en"))}
              {item(
                "Public collections",
                `${h.publicCollections}${h.heldCollections ? ` · ${h.heldCollections} held` : ""}`,
              )}
              {why[1] && item("Reason details", why[1])}
            </dl>
          </section>
        </div>
      </div>
      {/* The team's own hubs and @ntumie offer none. */}
      {h.availableActions.length > 0 && (
        <div className="au-acts">
          <HubActions hub={h} href={href} />
        </div>
      )}
    </section>
  );
}
