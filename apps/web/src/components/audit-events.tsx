"use client";

import { type AuditLogEntry, auditOutcomeLabels, teamAuditKinds } from "@ntumie/types";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { auditActionLabel, auditFactRows, auditState } from "../lib/audit-presentation";
import { readAuditPage } from "../lib/browser-api";
import type { Failure } from "../lib/http";
import { hubRoleLabel } from "../lib/hub-roles";
import { refreshInApp } from "../lib/navigation";
import { teamRoleLabel } from "../lib/team-roles";
import { calendarDate } from "../lib/time";
import { Retry } from "./feedback";
import { Icon, type IconName } from "./icon";
import { useTimeZone } from "./time-zone";

const kindIcon: Record<string, IconName> = {
  signin: "lock",
  security: "lock",
  access: "people",
  collections: "pencil",
  hub: "grid",
  import: "stack",
  account: "people",
  hold: "eye",
  hubs: "grid",
  reports: "flag",
  staff: "gear",
};
const countries = new Intl.DisplayNames(["en"], { type: "region" });
// Why a reader outside the team sees one of its actions.
const why = (event: AuditLogEntry) =>
  event.kind === "account"
    ? "It was your account"
    : event.action.startsWith("hub.")
      ? "It was your hub"
      : "It was your collection";
/** A team action's own wording where its shared label names no one to replace. */
const teamLabels: Partial<Record<string, string>> = {
  "sessions.revoke": "Signed an account out of Ntumie",
  "team.remove": "Removed an account from the team",
  "team.role": "Changed an account's role on the team",
};
/** Words in an action's label that the row replaces with what it names, longest first. */
const named = ["an account's", "an account", "a hub", "a collection"];
const refused = (event: AuditLogEntry) =>
  event.outcome === "denied" || event.outcome === "rejected";
// A change's field, as the row's detail names it.
const field = (event: AuditLogEntry) =>
  event.action.startsWith("collection.transferred_")
    ? "Hub"
    : event.action.startsWith("share.")
      ? "Access"
      : event.action.startsWith("hub.member")
        ? "Role"
        : event.action.startsWith("collection.") && event.kind !== "hold"
          ? "General access"
          : event.action.startsWith("link.")
            ? "Link"
            : event.kind === "account" ||
                event.kind === "hold" ||
                event.kind === "hubs" ||
                event.kind === "staff"
              ? "Status"
              : "Value";

/**
 * The Audit log's events (prototype manage.js auditLog): days as headings, one sentence a row with
 * an icon for its kind (sign-ins and security stand out, a refused attempt is marked), who did it,
 * what it acted on, and its time; a row opens in place to what happened, what changed, who, when and
 * its reference. One row is open at a time, and the address follows it (/manage/audit/<id>, kept
 * with the filters, without a page change); Escape closes it. Load more continues the same filters. Addresses, devices and sessions aren't recorded; the team's own actions keep a rough
 * country. The team's actions on what's the reader's are the Ntumie team's, never who on it acted.
 */
export function AuditEvents({
  initial,
  nextCursor,
  filters,
  hub,
  operator,
  open,
}: {
  initial: AuditLogEntry[];
  nextCursor?: string | null;
  filters: string;
  hub: { id: string; name: string } | null;
  operator: boolean;
  /** The event the address names, opened in place. */
  open?: string;
}) {
  const [opened, setOpened] = useState(open);
  useEffect(() => setOpened(open), [open]);
  // The address follows the open event, the filters kept, without a page change.
  const follow = (id: string | undefined) => {
    setOpened(id);
    window.history.replaceState(
      window.history.state,
      "",
      `/manage/audit${id ? `/${id}` : ""}${window.location.search}`,
    );
  };
  useEffect(() => {
    if (open) document.getElementById(`au-row-${open}`)?.scrollIntoView({ block: "center" });
  }, [open]);
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(nextCursor);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Failure>();
  const [announcement, setAnnouncement] = useState("");
  const active = useRef<AbortController | null>(null);
  const { timeZone, ready } = useTimeZone();
  const zone = ready && timeZone ? timeZone : "UTC";
  useEffect(() => {
    active.current?.abort();
    active.current = null;
    setItems(initial);
    setCursor(nextCursor);
    setPending(false);
    setError(undefined);
  }, [initial, nextCursor]);
  const params = new URLSearchParams(filters);
  if (cursor) params.set("cursor", cursor);
  const href = `/manage/audit?${params}`;
  useEffect(() => {
    const stop = () => {
      active.current?.abort();
      active.current = null;
      setPending(false);
    };
    window.addEventListener("reader:suspend", stop);
    return () => {
      stop();
      window.removeEventListener("reader:suspend", stop);
    };
  }, []);
  async function more() {
    if (!cursor || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError(undefined);
    const result = await readAuditPage<AuditLogEntry[]>(params, controller.signal);
    if (controller.signal.aborted) return;
    active.current = null;
    setPending(false);
    if (!result.ok) {
      if ([401, 403].includes(result.status)) {
        refreshInApp();
        return;
      }
      setError(result);
      return;
    }
    const seen = new Set(items.map((item) => item.id));
    const additions = result.data.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    setItems((current) => [...current, ...additions]);
    setCursor(result.meta?.nextCursor);
    setAnnouncement(
      `${additions.length} more events loaded.${result.meta?.nextCursor ? "" : " All events loaded."}`,
    );
  }

  const today = calendarDate(new Date().toISOString(), zone);
  const yesterday = calendarDate(new Date(Date.now() - 86_400_000).toISOString(), zone);
  const dayLabel = (day: string) =>
    day === today
      ? "Today"
      : day === yesterday
        ? "Yesterday"
        : new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
            timeZone: "UTC",
          });
  const clock = (at: string, seconds = false) =>
    new Date(at).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" } : {}),
      hourCycle: "h23",
      timeZone: zone,
    });
  const days = [...new Set(items.map((event) => calendarDate(event.createdAt, zone)))];

  // What the event acted on: a collection still in this hub (linked), the hub, or the account.
  const target = (event: AuditLogEntry): ReactNode => {
    if (event.collectionTitle)
      return <a href={`/c/${event.collectionId}`}>{event.collectionTitle}</a>;
    if (event.action.startsWith("hub.") && hub && event.hubId === hub.id) return hub.name;
    if (event.action.startsWith("hub.") && event.hubName)
      return operator ? <a href={`/manage/hubs/${event.hubId}`}>{event.hubName}</a> : event.hubName;
    if (event.byTeam && event.kind === "account") return "your account";
    if (
      (event.kind === "account" || event.kind === "staff") &&
      event.targetUserId &&
      event.targetUsername
    )
      return operator ? (
        <a href={`/manage/accounts/${event.targetUserId}`}>{event.targetUsername}</a>
      ) : (
        event.targetUsername
      );
    return null;
  };
  const actor = (event: AuditLogEntry) =>
    (event.byTeam ? "The Ntumie team" : event.actorUsername) ??
    event.authority ??
    (event.actorKind === "user" ? "Deleted account" : event.actorKind);

  const row = (term: string, value: ReactNode) => (
    <div key={term}>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </div>
  );
  const section = (title: string, rows: ReactNode[]) =>
    rows.some(Boolean) ? (
      <section className="au-sec">
        <h3>{title}</h3>
        <dl className="au-dl">{rows}</dl>
      </section>
    ) : null;

  const detail = (event: AuditLogEntry) => {
    const on = target(event);
    // An event recorded without an outcome is one that happened.
    const outcome = auditOutcomeLabels[event.outcome ?? "success"] ?? event.outcome;
    const person =
      event.targetUsername && event.targetUserId !== event.actorUserId && event.kind !== "account"
        ? event.targetUsername
        : null;
    const changed = event.beforeState || event.afterState;
    return (
      <div className="au-exp">
        <div className="au-exp-head">
          <p className={`au-outcome ${refused(event) ? "bad" : "ok"}`}>
            <Icon name={refused(event) ? "x" : "check"} />
            {outcome}
          </p>
        </div>
        <div className="au-cols">
          <div>
            {/* Read as a sentence: event y, an event z, happened on w, then its details. */}
            {section("What happened", [
              row("Event ID", <code>{event.id}</code>),
              row("Event", <code>{event.action}</code>),
              on && row("On", on),
              person && row("Person", person),
              event.reason && row("Reason", event.reason),
              ...(event.facts
                ? auditFactRows(event.action, event.facts).map(([term, value]) => row(term, value))
                : []),
            ])}
            {changed && event.action !== "sessions.revoke" && (
              <section className="au-sec">
                <h3>What changed</h3>
                <table className="au-changes">
                  <thead>
                    <tr>
                      <th scope="col">Field</th>
                      <th scope="col">Before</th>
                      <th scope="col">After</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{field(event)}</td>
                      <td>{event.beforeState ? auditState(event.beforeState) : "—"}</td>
                      <td>{event.afterState ? auditState(event.afterState) : "—"}</td>
                    </tr>
                  </tbody>
                </table>
              </section>
            )}
          </div>
          <div>
            {section(
              "Who",
              event.byTeam
                ? [row("By", "The Ntumie team"), row("Why you see this", why(event))]
                : [
                    row("Person", actor(event)),
                    // The team's own events name the role on the team then; a hub's, the hub role now.
                    event.actorTeamRole
                      ? row("Role", teamRoleLabel[event.actorTeamRole])
                      : event.actorRole && row("Role", hubRoleLabel[event.actorRole]),
                  ],
            )}
            {section("When", [
              row(
                "Local time",
                `${dayLabel(calendarDate(event.createdAt, zone))}, ${clock(event.createdAt, true)} (${zone})`,
              ),
              row("UTC", <code>{event.createdAt.replace(/\.\d+Z$/, "Z")}</code>),
            ])}
            {/* The team's own actions keep a rough country only, never an address or device. */}
            {event.country &&
              section("Where from", [
                row(
                  "Country",
                  `${countries.of(event.country) ?? event.country} (approximate, from the network)`,
                ),
              ])}
          </div>
        </div>
        {!event.outcome && !changed && !event.facts && !event.reason && (
          <p className="set-hint">No more details were recorded for this event.</p>
        )}
      </div>
    );
  };

  return (
    <section className="au-events" aria-label="Audit events" aria-busy={pending}>
      {items.length ? (
        days.map((day) => (
          <section key={day} className="au-day" aria-labelledby={`au-${day}`}>
            <h2 className="au-date" id={`au-${day}`}>
              {dayLabel(day)}
            </h2>
            <ul className="au-list">
              {items
                .filter((event) => calendarDate(event.createdAt, zone) === day)
                .map((event) => {
                  const on = target(event);
                  // A team action's sentence names what it acted on in place of "an account", "a hub"
                  // or "a collection" ("suspended deals254"); every sentence ends with the reason
                  // when there is one, else with what it was about.
                  const team = (teamAuditKinds.admin as readonly string[]).includes(
                    event.kind ?? "",
                  );
                  const label =
                    (team && teamLabels[event.action]) || auditActionLabel(event.action);
                  const text = label.charAt(0).toLowerCase() + label.slice(1);
                  const phrase = on && team ? named.find((p) => text.includes(p)) : undefined;
                  const at = phrase ? text.indexOf(phrase) : -1;
                  const security = event.kind === "signin" || event.kind === "security";
                  return (
                    <li key={event.id}>
                      <details
                        id={`au-row-${event.id}`}
                        name="au-row"
                        open={opened === event.id}
                        onToggle={(toggled) => {
                          const now = toggled.currentTarget.open;
                          if (now && opened !== event.id) follow(event.id);
                          else if (!now && opened === event.id) follow(undefined);
                        }}
                        onKeyDown={(key) => {
                          if (key.key !== "Escape" || opened !== event.id) return;
                          follow(undefined);
                          key.currentTarget.querySelector("summary")?.focus();
                        }}
                        className={`au-row${security || refused(event) ? " sec" : ""}${refused(event) ? " denied" : ""}`}
                      >
                        <summary className="au-line">
                          <span className="au-ic" aria-hidden="true">
                            <Icon
                              name={refused(event) ? "x" : (kindIcon[event.kind ?? ""] ?? "pencil")}
                            />
                          </span>
                          <span className="au-s">
                            <b>{actor(event)}</b>{" "}
                            {phrase ? (
                              <>
                                {text.slice(0, at)}
                                {phrase === "a collection" ? <>“{on}”</> : on}
                                {phrase === "an account's" && "'s"}
                                {text.slice(at + phrase.length)}
                              </>
                            ) : (
                              text
                            )}
                            {refused(event) && <span className="op-denied"> · denied</span>}
                            {event.reason ? (
                              <span className="au-target"> · {event.reason}</span>
                            ) : (
                              on && !phrase && <span className="au-target"> · {on}</span>
                            )}
                          </span>
                          <span className="op-end">
                            <time className="au-t" dateTime={event.createdAt}>
                              {clock(event.createdAt)}
                            </time>
                            <span className="au-chev" aria-hidden="true">
                              <Icon name="down" />
                            </span>
                          </span>
                        </summary>
                        {detail(event)}
                      </details>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))
      ) : (
        <section className="mg-card">
          <p className="set-hint">Nothing matches.</p>
        </section>
      )}
      <p className="sr-only" role="status">
        {announcement}
      </p>
      {(cursor || error) && (
        <div className="continuation">
          {error && (
            <p role="status">
              {error.code === "invalid_cursor"
                ? "These results have changed. Reload to see the latest events."
                : "Couldn't load more. Your current events are still here."}
            </p>
          )}
          {error?.code === "invalid_cursor" ? (
            <a className="btn" href={`/manage/audit?${filters}`}>
              Reload events
            </a>
          ) : error ? (
            <Retry seconds={error.retryAfter} action={() => void more()} />
          ) : (
            <a
              className="btn"
              href={href}
              aria-disabled={pending}
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                void more();
              }}
            >
              {pending ? "Loading…" : "Load more"}
            </a>
          )}
        </div>
      )}
    </section>
  );
}
