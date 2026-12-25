"use client";
import {
  auditActionLabels,
  maxReasonLength,
  type TeamInvitationView,
  type TeamPersonView,
  type TeamView,
} from "@ntumie/types";
import { type FormEvent, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import type { ListFilters } from "../lib/list-filters";
import { navigateInApp } from "../lib/navigation";
import { looksLikeEmail } from "../lib/support";
import { teamRoleDoes, teamRoleLabel } from "../lib/team-roles";
import { Avatar } from "./avatar";
import { ConfirmPopup, closePopup, sayInPopup } from "./confirm-popup";
import { type Confirmed, popupName, useConfirm } from "./confirm-step";
import { flashSay } from "./flash-toast";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";
import { LocalTime } from "./local-time";
import {
  ChangeRole,
  countLine,
  Facts,
  FilterBar,
  InvitationList,
  NoMatch,
  OpenRow,
  useListFilters,
} from "./people-list";

const failures: Partial<Record<string, string>> = {
  conflict: "That address can't be invited. Check it and try again.",
  forbidden: "Only someone above them on the team can do that.",
  not_found: "That changed since you opened Team. Reload the page.",
  version_conflict: "That changed since you opened Team. Reload the page.",
};
const failure = (code = "", email = "") =>
  code === "already_on_team"
    ? `${email} is already on the team.`
    : code === "already_invited"
      ? `${email} already has an invitation waiting.`
      : (failures[code] ?? "That didn't work. Try again in a moment.");

/**
 * Manage › Team (prototype service.js staff): the filter row, the team as rows that open into the
 * person and their time on the team, then its invitations (waiting, or expired or revoked within 30
 * days), with what the reader may do on each (the API says which, and checks again). Each action is
 * a plain form to /forms/team; with a script it answers in place, after Confirm it's you when the
 * sign-in is older than 10 minutes.
 */
export function TeamList({
  team,
  viewerId,
  initial,
}: {
  team: TeamView;
  viewerId: string;
  initial: ListFilters;
}) {
  const admin = team.role === "admin";
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const filters = useListFilters(initial);
  const { role: roleFilter, status } = filters.values;

  const send = async (fields: Record<string, string>, done: string, confirmed: Confirmed) => {
    const result = await confirmed(() =>
      submitForm<unknown>("/forms/team", new URLSearchParams(fields)),
    );
    // Done: undefined. Closed, or signed out (sign in again, back to the team): "", nothing to say.
    if (result.ok) {
      flashSay(done);
      navigateInApp(`/manage/team${window.location.search}`, true);
      return undefined;
    }
    if (result.status === 401) {
      navigateInApp(`/sign-in?returnTo=${encodeURIComponent("/manage/team")}`);
      return "";
    }
    return result.code === "confirm_cancelled" ? "" : failure(result.code);
  };
  // The form's own fields (a reason, a role) go with the action's.
  const act =
    (fields: Record<string, string>, done: (data: FormData) => string) =>
    async (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => {
      if (!enhanced) return;
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const all = { ...fields };
      for (const key of ["reason", "role"]) {
        const value = data.get(key);
        if (typeof value === "string") all[key] = value;
      }
      if ("reason" in all && !all.reason.trim())
        return sayInPopup(form, "Write the reason: it's kept with the action in the Audit log.");
      const error = await send(all, done(data), confirmed);
      if (error) sayInPopup(form, error);
      else if (error === undefined) closePopup(form);
    };

  const changeRole = (p: TeamPersonView) => (
    <ChangeRole
      id={`st-role-${p.userId}`}
      name={p.name}
      current={p.role}
      choices={(["moderator", "manager"] as const).map((value) => ({
        value,
        label: teamRoleLabel[value],
        does: teamRoleDoes[value],
      }))}
      action="/forms/team"
      fields={{ op: "role", id: p.userId, version: String(p.version) }}
      onSubmit={act({ op: "role", id: p.userId, version: String(p.version) }, (data) => {
        const role = String(data.get("role"));
        return `${p.name} is ${role === "manager" ? "a manager" : "a moderator"} now`;
      })}
    />
  );
  const remove = (p: TeamPersonView) => (
    <ConfirmPopup
      id={`st-remove-${p.userId}`}
      opener="Remove"
      openerClass="btn sm mg-danger"
      action="/forms/team"
      question={`Remove ${p.name} from the team?`}
      text="They keep their account, but lose the team's pages and audit events at once. Inviting them again is the only way back."
      verb="Remove"
      danger
      fields={{ op: "remove", id: p.userId, version: String(p.version) }}
      focus="textarea[name=reason]"
      onSubmit={act(
        { op: "remove", id: p.userId, version: String(p.version) },
        () => `${p.name} is no longer on the team. They keep their account.`,
      )}
    >
      <ReasonField />
    </ConfirmPopup>
  );
  const invitationActs = (v: TeamInvitationView) => {
    const fields = { id: v.id, version: String(v.version) };
    return (
      <>
        {v.actions.includes("resend") && (
          <ConfirmPopup
            id={`st-resend-${v.id}`}
            opener="Resend"
            openerClass="btn sm"
            action="/forms/team"
            question={`Send ${v.email} a new invitation?`}
            text="It lasts 7 days from now. The link in the earlier email stops working."
            verb="Resend"
            fields={{ op: "resend", ...fields }}
            onSubmit={act(
              { op: "resend", ...fields },
              () => `Sent again to ${v.email}. The invitation lasts 7 days from now.`,
            )}
          />
        )}
        {v.actions.includes("revoke") && (
          <ConfirmPopup
            id={`st-revoke-${v.id}`}
            opener="Revoke"
            openerClass="btn sm mg-danger"
            action="/forms/team"
            question={`Revoke the invitation to ${v.email}?`}
            text="The link in their email stops working. It stays on the list as revoked; Resend sends a new one."
            verb="Revoke"
            danger
            fields={{ op: "revoke", ...fields }}
            onSubmit={act(
              { op: "revoke", ...fields },
              () => `Invitation to ${v.email} revoked. The link in their email no longer works.`,
            )}
          />
        )}
      </>
    );
  };

  const people = team.people.filter(
    (p) =>
      status !== "invited" &&
      (!roleFilter || p.role === roleFilter) &&
      filters.matches(p.name, p.username, p.email),
  );
  const invitations = team.invitations.filter(
    (v) =>
      status !== "active" && (!roleFilter || v.role === roleFilter) && filters.matches(v.email),
  );
  const count = countLine(
    { shown: people.length, total: team.people.length },
    { shown: invitations.length, total: team.invitations.length },
    filters.filtered,
  );
  const day = (at: string) => <LocalTime at={at} variant="day" />;

  return (
    <>
      <div className="op-head">
        <div>
          <h1 id="mg-h">Team</h1>
          <p className="set-hint" aria-live="polite">
            {count}
          </p>
        </div>
        <Invite admin={admin} enhanced={enhanced} />
      </div>
      <FilterBar
        placeholder="Name or email"
        filters={filters}
        selects={[
          {
            name: "role",
            label: "Role",
            options: [
              ["", "All roles"],
              ["admin", "Admin"],
              ["manager", "Manager"],
              ["moderator", "Moderator"],
            ],
          },
          {
            name: "status",
            label: "Status",
            options: [
              ["", "Everyone"],
              ["active", "Active"],
              ["invited", "Invitations"],
            ],
          },
        ]}
      />
      {!people.length && !invitations.length && <NoMatch />}
      {people.length > 0 && (
        <ul className="au-list op-list pp-list" aria-label="People">
          {people.map((p) => {
            const acts = (p.actions.includes("role") || p.actions.includes("remove")) && (
              <>
                {p.actions.includes("role") && changeRole(p)}
                {p.actions.includes("remove") && remove(p)}
              </>
            );
            return (
              <OpenRow
                key={p.userId}
                group="team"
                label={`${p.name}, ${teamRoleLabel[p.role]}`}
                face={<Avatar userId={p.userId} />}
                name={
                  <>
                    {p.name}
                    {p.userId === viewerId && " (you)"}
                  </>
                }
                line={
                  <>
                    {teamRoleLabel[p.role]} since {day(p.since)} · @{p.username}
                  </>
                }
                actions={acts}
              >
                <Facts
                  title="Person"
                  items={[
                    ["Name", p.name],
                    ["Username", `@${p.username}`],
                    ["Email", p.email],
                    [
                      "Role",
                      <>
                        {teamRoleLabel[p.role]} since {day(p.since)}
                      </>,
                    ],
                    [
                      "Audit log",
                      <a key="log" href={`/manage/audit?actor=${p.userId}`}>
                        What they did on the team
                      </a>,
                    ],
                  ]}
                />
                <Facts
                  title="On the team"
                  items={[
                    p.invitedBy && [
                      "Invited by",
                      <>
                        {p.invitedBy.name}, on {day(p.invitedBy.at)}
                      </>,
                    ],
                    [
                      "Last action",
                      p.lastAction ? (
                        <>
                          {actionLabel(p.lastAction.action)}
                          <span className="set-hint au-note">
                            {" "}
                            <LocalTime at={p.lastAction.at} variant="day-recent" />
                          </span>
                        </>
                      ) : (
                        "None yet"
                      ),
                    ],
                    [
                      "Last 30 days",
                      `${p.actionsLast30Days} action${p.actionsLast30Days === 1 ? "" : "s"}`,
                    ],
                  ]}
                />
              </OpenRow>
            );
          })}
        </ul>
      )}
      <InvitationList
        rows={invitations.map((v) => ({
          ...v,
          role: teamRoleLabel[v.role],
          does: teamRoleDoes[v.role],
          actions: v.actions.length > 0 && invitationActs(v),
        }))}
      />
    </>
  );
}

// An audit action as the Audit log words it.
const actionLabel = (action: string) =>
  (auditActionLabels as Record<string, string>)[action] ?? action;

// The reason a team action is taken (prototype reasonField): required, kept with the action.
function ReasonField() {
  return (
    <label className="act-field">
      <span>
        Reason <small>(kept in the Audit log)</small>
      </span>
      <textarea name="reason" rows={3} required maxLength={maxReasonLength} />
    </label>
  );
}

// Invite people (an admin: Moderator or Manager) or Invite a moderator (a manager): an email only;
// an address already on the team or invited is said so in place.
function Invite({ admin, enhanced }: { admin: boolean; enhanced: boolean }) {
  const id = "st-invite";
  const title = admin ? "Invite people" : "Invite a moderator";
  const confirm = useConfirm();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    if (!enhanced) return;
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "")
      .trim()
      .toLowerCase();
    if (!looksLikeEmail(email)) return setError("Enter an email address.");
    setBusy(true);
    setError("");
    const role = String(data.get("role") ?? "moderator");
    const result = await confirm.confirmed(() =>
      submitForm<unknown>("/forms/team", new URLSearchParams({ op: "invite", email, role })),
    );
    setBusy(false);
    if (result.ok) {
      flashSay(`Invitation sent to ${email}. It lasts 7 days.`);
      return navigateInApp("/manage/team", true);
    }
    if (result.status === 401)
      return navigateInApp(`/sign-in?returnTo=${encodeURIComponent("/manage/team")}`);
    if (result.code !== "confirm_cancelled") setError(failure(result.code, email));
  };
  return (
    <>
      <button className="btn primary" type="button" id="st-invite-open" popoverTarget={id}>
        {title}
      </button>
      <div
        id={id}
        className="share-pop access-pop"
        popover="auto"
        role="dialog"
        {...popupName(confirm.asking, `${id}-h`)}
        onToggle={(event) => {
          setError("");
          if ((event.nativeEvent as ToggleEvent).newState === "closed") confirm.cancel();
        }}
      >
        <form
          className="act-form"
          action="/forms/team"
          method="post"
          hidden={confirm.asking}
          onSubmit={submit}
        >
          <input type="hidden" name="op" value="invite" />
          <div className="share-head">
            <h2 id={`${id}-h`}>{title}</h2>
            <button
              className="btn quiet icon"
              type="button"
              popoverTarget={id}
              popoverTargetAction="hide"
              aria-label="Close"
            >
              <Icon name="x" />
            </button>
          </div>
          <p className="act-t">
            They accept from the link in the email. The invitation lasts 7 days, as the sign-in
            service sets.
          </p>
          <label className="act-field">
            <span>Email</span>
            <input
              name="email"
              type="email"
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={254}
              aria-invalid={error ? true : undefined}
            />
          </label>
          {admin ? (
            <fieldset className="tf-radios">
              <legend>Role</legend>
              <label>
                <input type="radio" name="role" value="moderator" defaultChecked />
                <span>
                  <b>Moderator</b>
                  <small>{teamRoleDoes.moderator}</small>
                </span>
              </label>
              <label>
                <input type="radio" name="role" value="manager" />
                <span>
                  <b>Manager</b>
                  <small>{teamRoleDoes.manager}</small>
                </span>
              </label>
            </fieldset>
          ) : (
            <>
              <input type="hidden" name="role" value="moderator" />
              <p className="set-hint">
                Moderators work reports, and hold collections that break the rules. Only admins add
                managers.
              </p>
            </>
          )}
          {error && (
            <p className="share-error act-err" role="alert">
              {error}
            </p>
          )}
          <div className="share-foot act-foot">
            <span />
            <span className="foot-end">
              <button
                className="btn quiet"
                type="button"
                popoverTarget={id}
                popoverTargetAction="hide"
              >
                Cancel
              </button>
              <button className="btn primary" type="submit" disabled={busy}>
                Send invitation
              </button>
            </span>
          </div>
        </form>
        {confirm.step}
      </div>
      <FocusOnOpen popover={id} target="input[name=email]" />
    </>
  );
}
