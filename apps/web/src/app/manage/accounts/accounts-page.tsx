import type { OperatorAccount, OperatorAccountDetail, WaitingInvitation } from "@ntumie/types";
import type { ReactNode } from "react";
import { AccountActions } from "../../../components/account-actions";
import { Avatar } from "../../../components/avatar";
import { FormNotice } from "../../../components/form-notice";
import { Icon } from "../../../components/icon";
import { LocalTime } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { SentFilterBar } from "../../../components/people-list";
import { type ApiPath, failure, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { openSearch } from "../../../lib/manage-search";
import { operatorRead } from "../../../lib/operator-read";
import { reasonParts } from "../../../lib/reason-parts";
import { teamRoleLabel } from "../../../lib/team-roles";
import { isUuid } from "../../../lib/validation";

const status: Record<OperatorAccount["state"], string> = {
  active: "Active",
  suspended: "Suspended from Ntumie",
  deactivated: "Deactivated",
  leaving: "Leaving Ntumie",
};
const hubRole = { owner: "Owner", manager: "Manager", editor: "Editor" } as const;
// The filters (prototype service.js accounts): who is on the team, and the account's state.
const roles: [string, string][] = [
  ["", "All roles"],
  ["admin", "Admin"],
  ["manager", "Manager"],
  ["moderator", "Moderator"],
  ["none", "No team role"],
];
const states: [string, string][] = [
  ["", "Everyone"],
  ["active", "Active"],
  ["suspended", "Suspended"],
  ["deactivated", "Deactivated"],
  ["leaving", "Leaving Ntumie"],
];
const invitedAs: Record<string, string> = {
  editor: "Editor",
  manager: "Manager",
  moderator: "Moderator",
  viewer: "Reader",
  contributor: "Contributor",
};

/**
 * Manage › Platform › Accounts (prototype service.js accounts), for managers and the admin: find an
 * account; a row opens in place at its own address (`/manage/accounts/<id>`, so no script is
 * needed) with its facts, its hubs, how it signs in and one row of actions. With a search of three
 * letters or more, the invitations waiting for an address it names. The API checks every read and
 * action again.
 */
export async function AccountsPage({
  query,
  openId,
}: {
  query: Record<string, string | string[] | undefined>;
  openId?: string;
}) {
  const path = openId ? `/manage/accounts/${openId}` : "/manage/accounts";
  const { allowed, session } = await manageAccess("accounts", path);
  if (!allowed) return <NotInRole />;
  if (openId && !isUuid(openId)) return <OperatorFailure error={failure("not_found", 404)} />;
  const sealed = queryValue(query.s) ?? "";
  const q = openSearch(sealed);
  const role = roles.find(([value]) => value && value === queryValue(query.role))?.[0] ?? "";
  const state = states.find(([value]) => value && value === queryValue(query.status))?.[0] ?? "";
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (role) params.set("role", role);
  if (state) params.set("state", state);
  const cursor = queryValue(query.cursor);
  if (cursor) params.set("cursor", cursor);
  const [list, open] = await Promise.all([
    operatorRead<{ accounts: OperatorAccount[]; invitations: WaitingInvitation[] }>(
      `/api/v1/operations/accounts${params.size ? `?${params}` : ""}` as ApiPath,
      path,
    ),
    openId
      ? operatorRead<OperatorAccountDetail | null>(`/api/v1/operations/accounts/${openId}`, path)
      : null,
  ]);
  if (!list.ok) return <OperatorFailure error={list} returnTo={path} />;
  if (open && !open.ok) return <OperatorFailure error={open} returnTo={path} />;
  const opened = open?.ok ? open.data : null;
  if (openId && !opened) return <OperatorFailure error={failure("not_found", 404)} />;
  // The filters every link here keeps: the sealed search, Role and Status.
  const kept = new URLSearchParams({
    ...(sealed ? { s: sealed } : {}),
    ...(role ? { role } : {}),
    ...(state ? { status: state } : {}),
  });
  const search = kept.size ? `?${kept}` : "";
  const filtered = Boolean(q || role || state);
  const total = list.meta?.total ?? list.data.accounts.length;
  const matching = list.meta?.matching ?? total;
  const rows = opened
    ? [opened, ...list.data.accounts.filter((a) => a.id !== opened.id)]
    : list.data.accounts;
  const next = list.meta?.nextCursor;

  const face = (a: OperatorAccount) => <Avatar userId={a.id} />;
  const row = (a: OperatorAccount) => {
    const on = a.id === opened?.id;
    const firstHub = a.hubs[0];
    return (
      <li key={a.id} className={`au-row${on ? " on" : ""}`}>
        <a
          className="au-line op-line"
          href={on ? `/manage/accounts${search}` : `/manage/accounts/${a.id}${search}`}
          aria-expanded={on}
          aria-label={`${a.name}, ${status[a.state]}`}
          {...(on ? { "aria-controls": `op-exp-${a.id}` } : {})}
        >
          {face(a)}
          <span className="op-who">
            <b>{a.name}</b>
            {a.teamRole ? (
              <span className="mg-pill staff">{teamRoleLabel[a.teamRole]}</span>
            ) : (
              <span />
            )}
            <small>
              @{a.username}
              {firstHub && ` · ${firstHub.name}`} · joined{" "}
              <LocalTime at={a.createdAt} variant="day-recent" />
            </small>
          </span>
          <span className="op-end">
            {a.state !== "active" && (
              <span className={`mg-pill op-${a.state === "suspended" ? "suspended" : "inactive"}`}>
                {a.deletionOn ? "Deletion scheduled" : status[a.state]}
              </span>
            )}
            <span className="au-chev" aria-hidden="true">
              <Icon name="down" />
            </span>
          </span>
        </a>
        {on && opened && (
          <Panel account={opened} viewerId={session.userId} href={`/manage/accounts/${a.id}`} />
        )}
      </li>
    );
  };

  return (
    <div className="mg-page">
      <h1 id="mg-h">Accounts</h1>
      <p className="set-hint mg-sub">
        {filtered ? `${matching} of ` : ""}
        {total} {total === 1 ? "account" : "accounts"}
      </p>
      <FormNotice code={queryValue(query.notice, 64)} />
      <SentFilterBar
        maxLength={254}
        action="/forms/manage-search"
        hidden={{ page: "accounts" }}
        placeholder="Name or email"
        q={q}
        values={{ role, status: state }}
        clearHref="/manage/accounts"
        selects={[
          { name: "role", label: "Role", options: roles },
          { name: "status", label: "Status", options: states },
        ]}
      />
      {rows.length ? (
        <ul className="au-list op-list">{rows.map(row)}</ul>
      ) : (
        <section className="card mg-card">
          <p className="set-hint pf-none">
            {filtered ? <>No one matches these filters.</> : "No accounts yet."}
          </p>
        </section>
      )}
      {next && (
        <p className="au-more">
          <a
            className="btn"
            href={`/manage/accounts?${new URLSearchParams({ ...Object.fromEntries(kept), cursor: next })}`}
          >
            More accounts
          </a>
        </p>
      )}
      <Waiting invitations={list.data.invitations} />
    </div>
  );
}

function Panel({
  account: a,
  viewerId,
  href,
}: {
  account: OperatorAccountDetail;
  viewerId: string;
  href: string;
}) {
  const item = (term: string, value: ReactNode) => (
    <div>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </div>
  );
  const day = (at: string) => <LocalTime at={at} variant="day" />;
  const locked =
    a.id === viewerId
      ? "This is your own account: its sign-in and security are in Settings."
      : a.teamRole === "admin"
        ? "Admin accounts can't be suspended or deactivated here."
        : a.teamRole && !a.availableActions.length && a.state !== "leaving"
          ? "Only someone above them on the team can act on this account."
          : "";
  const signsIn = a.signsInWith
    ? [
        a.signsInWith.passkeys &&
          `${a.signsInWith.passkeys} passkey${a.signsInWith.passkeys === 1 ? "" : "s"}`,
        a.signsInWith.password && "Password",
        a.signsInWith.authenticator && "Authenticator app",
      ]
        .filter(Boolean)
        .join(", ") || "Nothing set up"
    : "The sign-in service didn't answer. Try again shortly.";
  return (
    <section className="au-exp" id={`op-exp-${a.id}`} aria-label={`Account: ${a.username}`}>
      <div className="au-cols">
        <div>
          <section className="au-sec">
            <h3>Account</h3>
            <dl className="au-dl">
              {item("Name", a.name)}
              {item("Username", `@${a.username}`)}
              {item(
                "Email",
                <>
                  {a.email} · {a.emailVerified ? "verified" : "not verified"}
                  <span className="set-hint au-note">Changed in the sign-in service</span>
                </>,
              )}
              {item("User ID", <code>{a.id}</code>)}
              {item("Joined", day(a.createdAt))}
              {item("Status", <StatusLine account={a} />)}
              {a.teamRole &&
                a.teamSince &&
                item(
                  "Team",
                  <>
                    {teamRoleLabel[a.teamRole]} since {day(a.teamSince)}
                  </>,
                )}
              {item(
                "Audit log",
                <a href={`/manage/audit?targetId=${a.id}`}>What the team did to this account</a>,
              )}
            </dl>
          </section>
        </div>
        <div>
          <section className="au-sec">
            <h3>Hubs and activity</h3>
            <dl className="au-dl">
              {item(
                "Hubs",
                a.hubs.length
                  ? a.hubs.map((h, i) => (
                      <span key={h.id}>
                        {i > 0 && <br />}
                        <a href={`/manage/hubs/${h.id}`}>{h.name}</a> · {hubRole[h.role]}
                      </span>
                    ))
                  : "None",
              )}
              {a.state !== "active" &&
                a.stateReason &&
                reasonParts(a.stateReason)[1] &&
                item("Reason details", reasonParts(a.stateReason)[1])}
              {item(
                "Signs in with",
                <>
                  {signsIn}
                  <span className="set-hint au-note">Reset in the sign-in service</span>
                </>,
              )}
              {item("Last sign-in", a.lastLoginAt ? day(a.lastLoginAt) : "Never")}
              {item(
                "Signed in on",
                a.sessions ? `${a.sessions} device${a.sessions === 1 ? "" : "s"}` : "No devices",
              )}
            </dl>
          </section>
        </div>
      </div>
      <div className="au-acts">
        {locked ? (
          <p className="set-hint op-locked">
            <Icon name="lock" />
            {locked}
          </p>
        ) : a.state === "leaving" ? (
          <p className="set-hint">
            They chose to leave. Their account is deleted on {a.deletionOn && day(a.deletionOn)}{" "}
            unless they sign in and cancel it.
          </p>
        ) : (
          <AccountActions account={a} href={href} />
        )}
      </div>
    </section>
  );
}

/**
 * An account's state as plain text in its details (the row's line carries the mark): "Active", or
 * one sentence with who, when and why; a deactivated or leaving account says when it is deleted.
 */
function StatusLine({ account: a }: { account: OperatorAccountDetail }) {
  const day = (at: string) => <LocalTime at={at} variant="day" />;
  if (a.state === "active") return <>Active</>;
  if (a.state === "leaving")
    return <>Leaving Ntumie: deleted on {a.deletionOn && day(a.deletionOn)}.</>;
  const change = a.stateChange;
  return (
    <>
      {a.state === "suspended" ? "Suspended" : "Deactivated"}
      {change?.by && ` by ${change.by}`}
      {change && <> on {day(change.at)}</>}.
      {a.state === "deactivated" && a.deletionOn && (
        <> Deleted on {day(a.deletionOn)} unless it's reactivated.</>
      )}
      {a.stateReason && ` Reason: ${reasonParts(a.stateReason)[0]}`}
    </>
  );
}

// Invitations waiting for an address the search names: read only, answered where they lead.
function Waiting({ invitations }: { invitations: WaitingInvitation[] }) {
  if (!invitations.length) return null;
  const what = (v: WaitingInvitation) =>
    v.kind === "team"
      ? `${invitedAs[v.role] ?? "Moderator"} on the team`
      : `${invitedAs[v.role] ?? v.role} of ${v.to?.name ?? ""}`;
  const open = (v: WaitingInvitation) =>
    v.kind === "team" ? "/manage/team" : `/manage/hubs/${v.hubId}`;
  return (
    <section className="card mg-card" aria-labelledby="ow-h">
      <h2 id="ow-h">Invitations waiting</h2>
      <ul className="mg-rows">
        {invitations.map((v) => (
          <li key={`${v.kind}-${v.email}-${v.to?.id ?? ""}`} className="mg-row">
            <span className="avatar guest" aria-hidden="true">
              {v.email[0]?.toUpperCase()}
            </span>
            <span className="mg-who">
              <b>{v.email}</b>
              <small>
                {what(v)} ·{" "}
                {v.kind === "collection" ? (
                  "waiting"
                ) : (
                  <>
                    sent <LocalTime at={v.sentAt} variant="day" />
                  </>
                )}
                {v.kind === "team" && v.expiresAt && (
                  <>
                    {" "}
                    · expires <LocalTime at={v.expiresAt} variant="day" />
                  </>
                )}
              </small>
            </span>
            <div className="mg-acts">
              <a className="linkish" href={open(v)}>
                Open
              </a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
