import type { OperatorHub } from "@ntumie/types";
import type { ReactNode } from "react";
import { FormNotice } from "../../../components/form-notice";
import { HubActions } from "../../../components/hub-actions";
import { HubMark } from "../../../components/hub-mark";
import { Icon } from "../../../components/icon";
import { LocalTime } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { type ApiPath, failure, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
import { isUuid } from "../../../lib/validation";
import { plural } from "../../../lib/words";

const ownerState: Record<OperatorHub["owner"]["state"], string> = {
  active: "",
  suspended: "Suspended from Ntumie",
  deactivated: "Deactivated",
  leaving: "Leaving Ntumie",
};

/**
 * Manage › Service › Hubs (prototype service.js hubsPage), for managers and the admin: find a hub
 * by name, handle, owner or ID; a row opens in place at its own address (`/manage/hubs/<id>`) with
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
  const params = new URLSearchParams();
  if (q) params.set("q", q);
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
  const search = q ? `?${new URLSearchParams({ q })}` : "";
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
        Find a hub by name, handle, owner or ID. A hold hides its page and every collection from
        everyone outside the hub until it's released; nothing is deleted.
      </p>
      <FormNotice code={queryValue(query.notice, 64)} />
      <form method="get" action="/manage/hubs" className="mg-filters">
        <label className="sr-only" htmlFor="hb-q">
          Find a hub
        </label>
        <input
          id="hb-q"
          type="search"
          name="q"
          defaultValue={q}
          maxLength={200}
          placeholder="Find a hub"
          autoComplete="off"
          spellCheck={false}
        />
      </form>
      {rows.length ? (
        <ul className="au-list op-list">{rows.map(row)}</ul>
      ) : (
        <section className="card mg-card">
          <p className="set-hint">
            {q ? `No hub matches “${q}”. Try a handle, an owner or a hub ID.` : "No hubs yet."}
          </p>
        </section>
      )}
      {next && (
        <p className="au-more">
          <a
            className="btn"
            href={`/manage/hubs?${new URLSearchParams({ ...(q ? { q } : {}), cursor: next })}`}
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
  return (
    <section className="au-exp" id={`hb-exp-${h.id}`} aria-label={`Hub: ${h.name}`}>
      <div className="au-exp-head">
        <p className={`au-outcome ${h.hold || h.closed ? "bad" : "ok"}`}>
          <Icon name={h.hold || h.closed ? "x" : "check"} />
          {h.closed ? "Closed" : h.hold ? "Held" : "Public"}
        </p>
      </div>
      {h.closed && h.deleteAfter ? (
        <p className="set-hint">
          Closed by {h.closed.by ?? "a former team member"}: {h.closed.reason}. It's deleted with
          its collections on <LocalTime at={h.deleteAfter} variant="day" /> unless it's reopened.
        </p>
      ) : (
        h.hold && (
          <p className="set-hint">
            Held <LocalTime at={h.hold.heldAt} variant="day" /> by{" "}
            {h.hold.heldBy ?? "a former team member"}: {h.hold.reason}
          </p>
        )
      )}
      {/* The panel's pill is the team's view; what its owner did is said here. */}
      {h.closed ? null : h.deleteAfter ? (
        <p className="set-hint">
          Deleted by its owner: it goes for good on <LocalTime at={h.deleteAfter} variant="day" />{" "}
          unless they restore it.
        </p>
      ) : (
        h.hidden && <p className="set-hint">Hidden by its owner.</p>
      )}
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
              {item("Subscribers", h.subscribers.toLocaleString("en"))}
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
              {item(
                "Public collections",
                `${h.publicCollections}${h.heldCollections ? ` · ${h.heldCollections} held` : ""}`,
              )}
            </dl>
          </section>
        </div>
      </div>
      {/* The team's own hubs and @ntumie offer none. */}
      {h.availableActions.length > 0 && (
        <section className="au-sec">
          <h3>Actions</h3>
          <HubActions hub={h} href={href} />
          <p className="set-hint">
            The team never opens a hub's private collections or edits its profile. Only the admin
            hands over or closes a held hub.
          </p>
        </section>
      )}
    </section>
  );
}
