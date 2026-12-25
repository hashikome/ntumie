import {
  type OperatorReportGroup,
  type ReportKind,
  type ReportStatus,
  type ReportsView,
  reportReasonLabels,
} from "@ntumie/types";
import { FormNotice } from "../../../components/form-notice";
import { Icon, type IconName } from "../../../components/icon";
import { LocalTime } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperationPopup } from "../../../components/operation-popup";
import { OperatorFailure } from "../../../components/operator-failure";
import { SentFilterBar } from "../../../components/people-list";
import { queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { collectionHoldText } from "../../../lib/manage-sections";
import { operatorRead } from "../../../lib/operator-read";
import { plural } from "../../../lib/words";

const kinds = ["collection", "hub", "comment"] as const satisfies readonly ReportKind[];
const kindLabel: Record<ReportKind, string> = {
  collection: "Collection",
  hub: "Hub",
  comment: "Comment",
};
const kindIcon: Record<ReportKind, IconName> = {
  collection: "stack",
  hub: "grid",
  comment: "comment",
};
const statusLabel: Record<ReportStatus, string> = {
  open: "Open",
  manager: "With a manager",
  admin: "With an admin",
  held: "Held",
  hidden: "Comment hidden",
  dismissed: "Dismissed",
};
const hubHoldText =
  "Its page and every collection disappear for everyone outside the hub until it's released. Its owner, managers and editors are told, with your reason, and keep working on it. Nothing is deleted.";

const keyOf = (g: OperatorReportGroup) => `${g.kind}/${g.targetId}`;
const publicHref = (g: OperatorReportGroup) =>
  g.kind === "hub"
    ? `/h/${g.hubId}`
    : `/c/${g.collectionId}${g.kind === "comment" ? `#comment-${g.targetId}` : ""}`;
/** The reasons given, each once, with how many gave it. */
function reasons(g: OperatorReportGroup) {
  const counts = new Map<string, number>();
  for (const r of g.reports) {
    const label = reportReasonLabels[r.reason];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, n]) => (n > 1 ? `${label} (${n})` : label)).join(", ");
}

/**
 * Manage › Service › Reports (prototype service.js reportsPage), for the whole team: what readers
 * reported, one row for each thing reported, under the count and the filter row (Search by title or
 * reason, Kind, Status, kept in the address); waiting first, then what closed. A row opens in place
 * at its own address (`/manage/reports/<kind>/<id>`) with every report on it and what this team
 * member may do to all of them at once. The API checks every read and action again.
 */
export async function ReportsPage({
  query,
  open,
}: {
  query: Record<string, string | string[] | undefined>;
  open?: { kind: string; id: string };
}) {
  const path = open ? `/manage/reports/${open.kind}/${open.id}` : "/manage/reports";
  const access = await manageAccess("reports", path);
  if (!access.allowed) return <NotInRole />;
  const result = await operatorRead<ReportsView>("/api/v1/operations/reports", path);
  if (!result.ok) return <OperatorFailure error={result} returnTo={path} />;
  const role = access.session.teamRole;
  const openKey = open ? `${open.kind}/${open.id}` : null;
  const q = (queryValue(query.q, 200) ?? "").trim();
  const kind = kinds.find((k) => k === queryValue(query.kind)) ?? "";
  const status = (["waiting", "done"] as const).find((v) => v === queryValue(query.status)) ?? "";
  const kept = new URLSearchParams({
    ...(q ? { q } : {}),
    ...(kind ? { kind } : {}),
    ...(status ? { status } : {}),
  });
  const search = kept.size ? `?${kept}` : "";
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (g: OperatorReportGroup) => {
    if (kind && g.kind !== kind) return false;
    const text = [g.title, reasons(g), ...g.reports.map((r) => r.details ?? "")]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  };

  const row = (g: OperatorReportGroup) => {
    const key = keyOf(g);
    const on = key === openKey;
    const pill = g.closedAt
      ? statusLabel[g.status]
      : g.status === "open"
        ? null
        : statusLabel[g.status];
    return (
      <li key={key} className={`au-row${on ? " on" : ""}`}>
        <a
          className="au-line op-line"
          href={on ? `/manage/reports${search}` : `/manage/reports/${key}${search}`}
          aria-expanded={on}
          aria-label={`${g.title}, ${plural(g.reports.length, "report")}`}
          {...(on ? { "aria-controls": `rp-exp-${g.targetId}` } : {})}
        >
          <span className="au-ic" aria-hidden="true">
            <Icon name={kindIcon[g.kind]} />
          </span>
          <span className="op-who">
            <b>{g.title}</b>
            <small>
              {kindLabel[g.kind]} · {plural(g.reports.length, "report")} · {reasons(g)}
            </small>
          </span>
          <span className="op-end">
            {pill && <span className="mg-pill">{pill}</span>}
            <span className="au-chev" aria-hidden="true">
              <Icon name="down" />
            </span>
          </span>
        </a>
        {on && <Panel g={g} href={`/manage/reports/${key}${search}`} hubs={role !== "moderator"} />}
      </li>
    );
  };

  const total = result.data.open.length + result.data.done.length;
  const waiting = status === "done" ? [] : result.data.open.filter(matches);
  const done = status === "waiting" ? [] : result.data.done.filter(matches);
  const shown = waiting.length + done.length;
  return (
    <div className="mg-page">
      <h1 id="mg-h">Reports</h1>
      <p className="set-hint mg-sub">
        {shown !== total ? `${shown} of ` : ""}
        {total} reported {total === 1 ? "thing" : "things"}
      </p>
      <FormNotice code={queryValue(query.notice, 64)} />
      {total > 0 && (
        <SentFilterBar
          action="/manage/reports"
          method="get"
          placeholder="Title, hub or reason"
          q={q}
          values={{ kind, status }}
          clearHref="/manage/reports"
          selects={[
            {
              name: "kind",
              label: "Kind",
              options: [
                ["", "All kinds"],
                ...kinds.map((k): [string, string] => [k, kindLabel[k]]),
              ],
            },
            {
              name: "status",
              label: "Status",
              options: [
                ["", "All reports"],
                ["waiting", "Waiting"],
                ["done", "Done"],
              ],
            },
          ]}
        />
      )}
      {!shown && total ? (
        <section className="card mg-card">
          <p className="set-hint pf-none">Nothing matches these filters.</p>
        </section>
      ) : waiting.length ? (
        <ul className="au-list op-list">{waiting.map(row)}</ul>
      ) : status === "done" ? null : (
        <section className="card mg-card">
          <p className="set-hint">No reports waiting.</p>
        </section>
      )}
      {done.length > 0 && (
        <>
          <h2 className="home-h2">Done</h2>
          <ul className="au-list op-list">{done.map(row)}</ul>
        </>
      )}
    </div>
  );
}

function Panel({ g, href, hubs }: { g: OperatorReportGroup; href: string; hubs: boolean }) {
  const n = plural(g.reports.length, "report");
  const can = (action: OperatorReportGroup["availableActions"][number]) =>
    g.availableActions.includes(action);
  const op = { targetId: g.targetId, version: g.version, href };
  return (
    <section className="au-exp" id={`rp-exp-${g.targetId}`} aria-label={`Reports on ${g.title}`}>
      <ul className="mg-rows">
        {g.reports.map((r) => (
          <li key={r.id} className="mg-row">
            <span className="mg-who">
              <b>{reportReasonLabels[r.reason]}</b>
              <small>
                {r.reporter ? `@${r.reporter}` : "A former member"} · <LocalTime at={r.createdAt} />
                {r.status !== "open" && ` · ${statusLabel[r.status]}`}
              </small>
              {r.details && <small>{r.details}</small>}
            </span>
          </li>
        ))}
      </ul>
      {g.closedAt ? null : (
        <div className="op-acts mg-acts">
          <a className="btn sm" href={publicHref(g)}>
            Open as the public sees it
          </a>
          {g.kind === "hub" && hubs && (
            <a className="btn sm" href={`/manage/hubs/${g.hubId}`}>
              Open in Hubs
            </a>
          )}
          {can("comment.hide") && (
            <OperationPopup
              {...op}
              action="comment.hide"
              done="Comment hidden. Readers no longer see it; its hub's people still do."
              opener="Hide comment"
              openerClass="btn sm mg-danger"
              question={`Hide ${g.title}?`}
              text="Readers no longer see it; the hub's people still can, and can't show it again. Whoever reported is told."
              danger
            />
          )}
          {can("collection.hold") && g.holdVersion !== null && (
            <OperationPopup
              action="collection.hold"
              targetId={g.targetId}
              version={g.holdVersion}
              href={href}
              done={`“${g.title}” held. It's out of sight until released.`}
              opener="Hold"
              openerClass="btn sm mg-danger"
              question={`Hold “${g.title}”?`}
              text={collectionHoldText}
              danger
            />
          )}
          {can("hub.hold") && g.holdVersion !== null && (
            <OperationPopup
              action="hub.hold"
              targetId={g.hubId}
              version={g.holdVersion}
              href={href}
              done={`${g.title} held. The hub is out of sight until released.`}
              opener="Hold hub"
              openerClass="btn sm mg-danger"
              question={`Hold ${g.title}?`}
              text={hubHoldText}
              danger
            />
          )}
          {can("report.dismiss") && (
            <OperationPopup
              {...op}
              action="report.dismiss"
              done="Reports dismissed. Nothing changes for it."
              opener="Dismiss"
              openerClass="btn sm"
              question={`Dismiss the ${n} on ${g.title}?`}
              text="Nothing changes for it. Whoever reported is told the team found no rule broken."
            />
          )}
          {can("report.pass_manager") && (
            <OperationPopup
              {...op}
              action="report.pass_manager"
              done="Passed to a manager. It stays in Reports, marked With a manager."
              opener="Pass to a manager"
              openerClass="btn sm quiet"
              question={`Pass the ${n} on ${g.title} to a manager?`}
              text="A manager decides about a hub: holding it, or passing it to an admin. It stays in Reports, marked With a manager."
            />
          )}
          {can("report.pass_admin") && (
            <OperationPopup
              {...op}
              action="report.pass_admin"
              done="Passed to an admin. It stays in Reports, marked With an admin."
              opener="Pass to an admin"
              openerClass="btn sm quiet"
              question={`Pass the ${n} on ${g.title} to an admin?`}
              text="Only an admin hands over or closes a hub. It stays in Reports, marked With an admin, until an admin acts on it here or in Hubs."
            />
          )}
        </div>
      )}
    </section>
  );
}
