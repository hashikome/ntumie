"use client";
import {
  maxReasonLength,
  type TeamInvitationView,
  type TeamPersonView,
  type TeamView,
} from "@ntumie/types";
import { type FormEvent, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { navigateInApp } from "../lib/navigation";
import { looksLikeEmail } from "../lib/support";
import { teamRoleLabel } from "../lib/team-roles";
import { Avatar } from "./avatar";
import { ConfirmPopup, sayInPopup } from "./confirm-popup";
import { type Confirmed, ConfirmOnly, popupName, useConfirm } from "./confirm-step";
import { flashSay } from "./flash-toast";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";
import { LocalTime } from "./local-time";
import { PersonRow, useOpenRow } from "./person-row";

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
 * Manage › Team (prototype service.js staff, in People's form): the team, its invitations waiting or
 * lapsed in the last 30 days, and what the reader may do on each row (the API says which, and checks
 * again). Each action is a plain form to /forms/team, so it works without a script; with one it
 * answers in place. A write that needs a recent sign-in goes as a plain form, so the person signs
 * in again and the action continues.
 */
export function TeamList({ team, viewerId }: { team: TeamView; viewerId: string }) {
  const admin = team.role === "admin";
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const [roleError, setRoleError] = useState<{ userId: string; text: string } | null>(null);
  const rows = useOpenRow();

  // A role chosen from its menu confirms it's you in a popup of its own.
  const roleConfirm = useConfirm();
  // The answer here. Every team action asks Confirm it's you first when the sign-in is older than
  // 10 minutes, then goes once.
  const send = async (
    fields: Record<string, string>,
    /** Said to screen readers when it's done, naming who or what. */
    done: string,
    confirmed: Confirmed,
  ) => {
    const result = await confirmed(() =>
      submitForm<unknown>("/forms/team", new URLSearchParams(fields)),
    );
    // Done: undefined. Closed, or signed out (sign in again, back to the team): "", nothing to say.
    if (result.ok) {
      flashSay(done);
      navigateInApp("/manage/team", true);
      return undefined;
    }
    if (result.status === 401) {
      navigateInApp(`/sign-in?returnTo=${encodeURIComponent("/manage/team")}`);
      return "";
    }
    return result.code === "confirm_cancelled" ? "" : failure(result.code);
  };
  const act =
    (fields: Record<string, string>, done: string) =>
    async (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => {
      if (!enhanced) return;
      event.preventDefault();
      const form = event.currentTarget;
      const reason = new FormData(form).get("reason");
      const all = typeof reason === "string" ? { ...fields, reason } : fields;
      if (typeof reason === "string" && !reason.trim())
        return sayInPopup(form, "Write the reason: it's kept with the action in the Audit log.");
      const error = await send(all, done, confirmed);
      if (error) sayInPopup(form, error);
    };

  const roleMenu = (p: TeamPersonView) => (
    <form action="/forms/team" method="post" className="hp-role">
      <input type="hidden" name="op" value="role" />
      <input type="hidden" name="id" value={p.userId} />
      <input type="hidden" name="version" value={p.version} />
      <label className="sr-only" htmlFor={`sr-${p.userId}`}>
        Role for {p.name}
      </label>
      <select
        className="quiet-select"
        id={`sr-${p.userId}`}
        name="role"
        defaultValue={p.role}
        onChange={async (event) => {
          if (!enhanced) return;
          const select = event.target;
          const chosen = select.value;
          setRoleError(null);
          const fields = { op: "role", id: p.userId, version: String(p.version), role: chosen };
          const error = await send(fields, `${p.name} is a ${chosen} now`, roleConfirm.confirmed);
          if (error !== undefined) select.value = p.role;
          if (error) setRoleError({ userId: p.userId, text: error });
        }}
      >
        <option value="moderator">Moderator</option>
        <option value="manager">Manager</option>
      </select>
    </form>
  );
  const remove = (p: TeamPersonView) => (
    <ConfirmPopup
      id={`st-remove-${p.userId}`}
      opener="Remove"
      openerClass="btn sm quiet mg-danger"
      action="/forms/team"
      question={`Remove ${p.name} from the team?`}
      text="They keep their account, but lose the team's pages and audit events at once. Inviting them again is the only way back."
      verb="Remove"
      danger
      fields={{ op: "remove", id: p.userId, version: String(p.version) }}
      focus="textarea[name=reason]"
      onSubmit={act(
        { op: "remove", id: p.userId, version: String(p.version) },
        `${p.name} is no longer on the team. They keep their account.`,
      )}
    >
      <ReasonField />
    </ConfirmPopup>
  );
  const invitationActs = (v: TeamInvitationView) => {
    const fields = { id: v.id, version: String(v.version) };
    return (
      <>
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
            `Sent again to ${v.email}. The invitation lasts 7 days from now.`,
          )}
        />
        <ConfirmPopup
          id={`st-revoke-${v.id}`}
          opener="Revoke"
          openerClass="btn sm quiet mg-danger"
          action="/forms/team"
          question={`Revoke the invitation to ${v.email}?`}
          text={
            v.lapsed
              ? "Its link has already lapsed; this takes it off the list. You can invite them again later."
              : "The link in their email stops working. You can invite them again later."
          }
          verb="Revoke"
          danger
          fields={{ op: "revoke", ...fields }}
          onSubmit={act(
            { op: "revoke", ...fields },
            `Invitation to ${v.email} revoked. The link in their email no longer works.`,
          )}
        />
      </>
    );
  };
  const count = team.people.length;

  return (
    <>
      <div className="op-head">
        <div>
          <h1 id="mg-h">Team</h1>
          <p className="set-hint">
            {count} {count === 1 ? "person" : "people"}. Admins own the service; managers handle
            accounts and moderators; moderators work reports and holds. None can open private
            content.
          </p>
        </div>
        <Invite admin={admin} enhanced={enhanced} />
      </div>
      <ConfirmOnly id="st-role-confirm" confirm={roleConfirm} />
      <section className="mg-card" aria-labelledby="st-h">
        <h2 id="st-h">People</h2>
        <ul className="mg-rows">
          {team.people.map((p) => (
            <PersonRow
              key={p.userId}
              rowKey={p.userId}
              label={p.name}
              face={<Avatar userId={p.userId} />}
              name={
                <>
                  {p.name}
                  {p.userId === viewerId && " (you)"}
                </>
              }
              line={
                <>
                  {teamRoleLabel[p.role]} since <LocalTime at={p.since} variant="day" /> · @
                  {p.username}
                </>
              }
              notice={
                roleError?.userId === p.userId && (
                  <small className="share-error" role="alert">
                    {roleError.text}
                  </small>
                )
              }
              details={[
                ["Role", teamRoleLabel[p.role]],
                ["Since", <LocalTime key="since" at={p.since} variant="day" />],
                ["Username", `@${p.username}`],
              ]}
              actions={
                (p.actions.includes("role") || p.actions.includes("remove")) && (
                  <>
                    {p.actions.includes("role") && roleMenu(p)}
                    {p.actions.includes("remove") && remove(p)}
                  </>
                )
              }
              open={rows.isOpen(p.userId)}
              onToggle={() => rows.toggle(p.userId)}
            />
          ))}
        </ul>
      </section>
      {team.invitations.length > 0 && (
        <section className="mg-card" aria-labelledby="iv-h">
          <h2 id="iv-h">Pending invitations</h2>
          <ul className="mg-rows">
            {team.invitations.map((v) => (
              <PersonRow
                key={v.id}
                rowKey={v.id}
                label={v.email}
                face={
                  <span className="avatar guest" aria-hidden="true">
                    {v.email.charAt(0).toUpperCase()}
                  </span>
                }
                name={v.email}
                line={
                  <>
                    {teamRoleLabel[v.role]} · sent <LocalTime at={v.sentAt} variant="day" /> ·{" "}
                    {v.lapsed ? "lapsed" : "expires"} <LocalTime at={v.expiresAt} variant="day" />
                  </>
                }
                details={[
                  ["Role", teamRoleLabel[v.role]],
                  ["Sent", <LocalTime key="sent" at={v.sentAt} variant="day" />],
                  [
                    v.lapsed ? "Lapsed" : "Expires",
                    <LocalTime key="ends" at={v.expiresAt} variant="day" />,
                  ],
                ]}
                actions={v.actions.includes("resend") && invitationActs(v)}
                open={rows.isOpen(v.id)}
                onToggle={() => rows.toggle(v.id)}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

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
                  <small>Works reports, and holds collections that break the rules.</small>
                </span>
              </label>
              <label>
                <input type="radio" name="role" value="manager" />
                <span>
                  <b>Manager</b>
                  <small>Hubs, accounts and moderators too, on your behalf.</small>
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
