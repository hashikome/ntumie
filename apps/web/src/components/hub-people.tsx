"use client";
import {
  type HubInvitationView,
  type HubOwnership,
  type HubPeople,
  type HubPersonView,
  invitationDays,
} from "@ntumie/types";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { hubRoleLabel } from "../lib/hub-roles";
import { navigateInApp } from "../lib/navigation";
import { Avatar } from "./avatar";
import { ConfirmPopup, sayInPopup } from "./confirm-popup";
import { type Confirmed, popupName, useConfirm } from "./confirm-step";
import { flashSay } from "./flash-toast";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";
import { LocalTime } from "./local-time";
import { PersonRow, useOpenRow } from "./person-row";

const failures: Partial<Record<string, string>> = {
  already_in_hub: "They're already in this hub.",
  already_invited: "That address already has an invitation waiting.",
  invitation_limit: "You've sent today's invitations. Try again tomorrow.",
  person_blocked: "They're blocked in this hub. Unblock them in Access first.",
  forbidden: "That isn't part of your role here.",
  not_found: "They're no longer in this hub. Reload the page.",
  transfer_unavailable: "Only a manager of at least 7 days can be given the hub.",
};
const failure = (code = "") => failures[code] ?? "That didn't work. Try again in a moment.";

/**
 * Manage › Hub › People (prototype settings.js hubPeople): the hub's owner, managers and editors, its
 * invitations waiting, and what the reader's role lets them do. The owner invites anyone, changes
 * roles and removes anyone; a manager invites, resends, revokes and removes for editors; managers and
 * editors can leave; the owner transfers the hub to a manager of at least 7 days, or cancels it.
 * Every action is a plain form to /forms/hub-people, so it works without a script; with one, it
 * answers in place.
 */
export function HubPeopleList({ people, viewerId }: { people: HubPeople; viewerId: string }) {
  const { hubId, name, role } = people;
  const owner = role === "owner";
  const canInvite = owner || role === "manager";
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  // Why a role didn't change, on the row it was changed on.
  const [roleError, setRoleError] = useState<{ userId: string; text: string } | null>(null);
  const rows = useOpenRow();
  const ownerRow = people.people.find((p) => p.role === "owner");
  const managers = people.people.filter((p) => p.role === "manager");
  const editors = people.people.filter((p) => p.role === "editor");

  // `confirmed` for an action that asks Confirm it's you first (all but a role's change).
  const send = async (fields: Record<string, string>, confirmed?: Confirmed) => {
    const attempt = () =>
      submitForm<unknown>("/forms/hub-people", new URLSearchParams({ hubId, ...fields }));
    const result = await (confirmed ? confirmed(attempt) : attempt());
    if (!result.ok && result.status === 401) {
      navigateInApp(`/sign-in?returnTo=${encodeURIComponent("/manage/people")}`);
      return null;
    }
    return result;
  };
  // A confirmation's verb: with a script, the answer shows here or the page comes back with it,
  // and words said to screen readers that name who or what (`done`).
  const act =
    (fields: Record<string, string>, done: string) =>
    async (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => {
      if (!enhanced) return;
      event.preventDefault();
      const form = event.currentTarget;
      const result = await send(fields, confirmed);
      if (!result) return;
      if (result.ok) {
        flashSay(done);
        return navigateInApp(fields.op === "leave" ? "/home" : "/manage/people", true);
      }
      sayInPopup(form, failure(result.code));
    };

  // The role first, then the handle: "Manager since 3 Dec 2026 · @amina".
  const row = (p: HubPersonView, acts: ReactNode = null) => {
    const since = p.role !== "owner" && <LocalTime at={p.since} variant="day" />;
    return (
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
            {hubRoleLabel[p.role]}
            {since && <> since {since}</>} · @{p.username}
            {!p.active && " · Inactive"}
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
          ["Role", hubRoleLabel[p.role]],
          ...(since ? [["Since", since] as [string, ReactNode]] : []),
          ["Username", `@${p.username}`],
          ...(p.active ? [] : [["Status", "Inactive"] as [string, ReactNode]]),
        ]}
        actions={acts}
        open={rows.isOpen(p.userId)}
        onToggle={() => rows.toggle(p.userId)}
      />
    );
  };
  // The owner changes a role in place, as Manage access does: at once, no confirmation.
  const roleMenu = (p: HubPersonView) => (
    <form action="/forms/hub-people" method="post" className="hp-role">
      <input type="hidden" name="op" value="role" />
      <input type="hidden" name="hubId" value={hubId} />
      <input type="hidden" name="userId" value={p.userId} />
      <label className="sr-only" htmlFor={`hr-${p.userId}`}>
        Role for {p.name}
      </label>
      <select
        className="quiet-select"
        id={`hr-${p.userId}`}
        name="role"
        defaultValue={p.role}
        onChange={async (event) => {
          if (!enhanced) return;
          const chosen = event.target.value;
          event.target.value = p.role;
          setRoleError(null);
          const result = await send({ op: "role", userId: p.userId, role: chosen });
          if (!result) return;
          if (result.ok) {
            flashSay(`${p.name} is now ${chosen === "manager" ? "a manager" : "an editor"}`);
            return navigateInApp("/manage/people", true);
          }
          setRoleError({ userId: p.userId, text: failure(result.code) });
        }}
      >
        <option value="manager">Manager</option>
        <option value="editor">Editor</option>
      </select>
    </form>
  );
  const remove = (p: HubPersonView) => {
    const manager = p.role === "manager";
    return (
      <Confirm
        id={`hp-remove-${p.userId}`}
        opener="Remove"
        question={`Remove ${p.name}?`}
        text={
          manager
            ? "They stop running this hub at once. What they added stays."
            : "They stop editing this hub's collections at once. What they made stays."
        }
        verb="Remove"
        danger
        fields={{ op: "remove", userId: p.userId }}
        hubId={hubId}
        onSubmit={act(
          { op: "remove", userId: p.userId },
          `${p.role === "manager" ? "Manager" : "Editor"} removed. What they added stays.`,
        )}
      />
    );
  };
  const leave = (
    <Confirm
      id="hp-leave"
      opener="Leave this hub"
      question={`Leave ${name}?`}
      text="You can't undo this yourself: you'd have to be invited again."
      verb="Leave"
      danger
      fields={{ op: "leave" }}
      hubId={hubId}
      onSubmit={act({ op: "leave" }, `You left ${name}`)}
    />
  );
  const managesInvitation = (v: HubInvitationView) =>
    owner || (role === "manager" && v.role === "editor");
  const lapsed = (v: HubInvitationView) => new Date(v.expiresAt).getTime() < Date.now();
  const count = people.people.filter((p) => p.active).length;

  return (
    <>
      <div className="op-head">
        <div>
          <h1 id="mg-h">People</h1>
          <p className="set-hint">
            {count} {count === 1 ? "person works" : "people work"} on {name}. Managers run it with
            the owner: its people, profile and every collection. Editors make and edit every
            collection, and delete only their own. Only the owner adds or removes managers,
            transfers the hub or deletes it.
          </p>
        </div>
        {canInvite && <Invite hubId={hubId} owner={owner} enhanced={enhanced} send={send} />}
      </div>
      <section className="mg-card" aria-labelledby="hp-h">
        <h2 id="hp-h">People</h2>
        <ul className="mg-rows">
          {ownerRow && row(ownerRow)}
          {managers.map((p) =>
            row(
              p,
              owner ? (
                <>
                  {/* Someone the hub is being handed to stays a manager meanwhile. */}
                  {people.ownership?.transferTo?.userId !== p.userId && roleMenu(p)}
                  {remove(p)}
                </>
              ) : p.userId === viewerId ? (
                leave
              ) : null,
            ),
          )}
          {editors.map((p) =>
            row(
              p,
              canInvite ? (
                <>
                  {owner && roleMenu(p)}
                  {remove(p)}
                </>
              ) : p.userId === viewerId ? (
                leave
              ) : null,
            ),
          )}
        </ul>
      </section>
      {people.invitations.length > 0 && (
        <section className="mg-card" aria-labelledby="hi-h">
          <h2 id="hi-h">Pending invitations</h2>
          <ul className="mg-rows">
            {people.invitations.map((v) => (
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
                    {hubRoleLabel[v.role]} · sent <LocalTime at={v.sentAt} variant="day" /> ·{" "}
                    {lapsed(v) ? "lapsed" : "expires"} <LocalTime at={v.expiresAt} variant="day" />
                  </>
                }
                details={[
                  ["Role", hubRoleLabel[v.role]],
                  ["Sent", <LocalTime key="sent" at={v.sentAt} variant="day" />],
                  [
                    lapsed(v) ? "Lapsed" : "Expires",
                    <LocalTime key="ends" at={v.expiresAt} variant="day" />,
                  ],
                ]}
                open={rows.isOpen(v.id)}
                onToggle={() => rows.toggle(v.id)}
                actions={
                  managesInvitation(v) && (
                    <>
                      <Confirm
                        id={`hp-resend-${v.id}`}
                        opener="Resend"
                        quiet={false}
                        question={`Send ${v.email} a new invitation?`}
                        text={`It lasts ${invitationDays} days from now. The link in the earlier email stops working.`}
                        verb="Resend"
                        fields={{ op: "resend", invitationId: v.id }}
                        hubId={hubId}
                        onSubmit={act(
                          { op: "resend", invitationId: v.id },
                          `Sent again to ${v.email}. The invitation lasts ${invitationDays} days from now.`,
                        )}
                      />
                      <Confirm
                        id={`hp-revoke-${v.id}`}
                        opener="Revoke"
                        question={`Revoke the invitation to ${v.email}?`}
                        text={
                          lapsed(v)
                            ? "It has already lapsed; this takes it off the list. You can invite them again later."
                            : "The link in their email stops working. You can invite them again later."
                        }
                        verb="Revoke"
                        danger
                        fields={{ op: "revoke", invitationId: v.id }}
                        hubId={hubId}
                        onSubmit={act(
                          { op: "revoke", invitationId: v.id },
                          `Invitation to ${v.email} revoked. The link in their email no longer works.`,
                        )}
                      />
                    </>
                  )
                }
              />
            ))}
          </ul>
          <p className="set-hint">
            An invitation lasts {invitationDays} days. They accept from the email and take the role
            it names.
          </p>
        </section>
      )}
      {owner && people.ownership && (
        <Ownership
          hubId={hubId}
          name={name}
          ownership={people.ownership}
          managers={managers}
          act={act}
        />
      )}
      {!owner && ownerRow && (
        <p className="set-hint">
          {ownerRow.name} owns this hub. Only they can add managers or transfer it.
        </p>
      )}
    </>
  );
}

// A manager of at least 7 days, counted from when they became one (prototype WEEK_OK).
const transferAfter = 7 * 86_400_000;
const mayOwn = (p: HubPersonView) => Date.now() - new Date(p.since).getTime() >= transferAfter;

// Ownership (the owner's): Transfer to a manager of at least 7 days, or the transfer waiting for
// them with Cancel transfer. The popup warns about the free plan only when the hub has private
// collections, without saying anything of any manager's plan.
function Ownership({
  hubId,
  name,
  ownership,
  managers,
  act,
}: {
  hubId: string;
  name: string;
  ownership: HubOwnership;
  managers: HubPersonView[];
  act: (
    fields: Record<string, string>,
    done: string,
  ) => (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => Promise<void>;
}) {
  const pending = ownership.transferTo;
  const candidates = managers.filter((p) => p.active && mayOwn(p));
  const [to, setTo] = useState("");
  // Without a script the browser asks for a choice; with one, the popup says it in place.
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  return (
    <section className="mg-card" aria-labelledby="ho-h">
      <h2 id="ho-h">Ownership</h2>
      <div className="sec-line">
        <div>
          <b>{pending ? `Waiting for ${pending.name} to accept` : "Transfer this hub"}</b>
          <span className="set-hint">
            {pending
              ? "They become the owner when they accept; you stay on as a manager."
              : "Make a manager of at least 7 days the owner. They accept it; you stay on as a manager."}
          </span>
        </div>
        {pending ? (
          <span className="hp-acts">
            <Confirm
              id="hp-xfer-cancel"
              opener="Cancel transfer"
              question={`Cancel the transfer to ${pending.name}?`}
              text="The link in their email stops working. You stay the owner."
              verb="Cancel transfer"
              danger
              quiet
              fields={{ op: "transfer-cancel" }}
              hubId={hubId}
              onSubmit={act({ op: "transfer-cancel" }, "Transfer cancelled")}
            />
          </span>
        ) : candidates.length ? (
          <ConfirmPopup
            id="hp-xfer"
            opener="Transfer"
            openerClass="btn sm"
            action="/forms/hub-people"
            question={`Who should own ${name}?`}
            text={`They get an email and become the owner when they accept. You stay on as a manager. Only managers of at least 7 days can be chosen.${ownership.hasPrivate ? " Private collections are premium: if the new owner is on the free plan, this hub's private collections become read-only until they upgrade or make them public or link-only." : ""}`}
            verb="Send transfer"
            fields={{ hubId, op: "transfer" }}
            focus="input[name=to]"
            onSubmit={(event, confirmed) => {
              if (!to) {
                event.preventDefault();
                sayInPopup(event.currentTarget, "Choose who should own it.");
                return;
              }
              void act(
                { op: "transfer", to },
                `Waiting for ${managers.find((m) => m.userId === to)?.name ?? "them"} to accept`,
              )(event, confirmed);
            }}
          >
            <fieldset className="hp-pick">
              <legend className="sr-only">New owner</legend>
              <ul className="share-people">
                {candidates.map((p) => (
                  <li key={p.userId}>
                    <label className="share-row hp-opt">
                      <Avatar userId={p.userId} />
                      <span className="who-n">
                        <b>{p.name}</b>
                        <small>
                          @{p.username} · Manager since <LocalTime at={p.since} variant="day" />
                        </small>
                      </span>
                      <input
                        type="radio"
                        name="to"
                        value={p.userId}
                        required={!enhanced}
                        onChange={() => setTo(p.userId)}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          </ConfirmPopup>
        ) : (
          <button className="btn sm" type="button" disabled>
            Transfer
          </button>
        )}
      </div>
    </section>
  );
}

// A confirmation of a change to the hub's people, its opener a small button.
function Confirm({
  quiet = true,
  danger = false,
  hubId,
  fields,
  ...rest
}: Omit<Parameters<typeof ConfirmPopup>[0], "openerClass" | "action"> & {
  quiet?: boolean;
  hubId: string;
}) {
  return (
    <ConfirmPopup
      {...rest}
      danger={danger}
      openerClass={`btn sm${quiet ? " quiet" : ""}${danger ? " mg-danger" : ""}`}
      action="/forms/hub-people"
      fields={{ hubId, ...fields }}
    />
  );
}

// Invite people (prototype mgr-invite): an email, then the role for the owner (Editor first); a
// manager invites editors only. A refusal (already in the hub, already invited) shows in place.
function Invite({
  hubId,
  owner,
  enhanced,
  send,
}: {
  hubId: string;
  owner: boolean;
  enhanced: boolean;
  send: (
    fields: Record<string, string>,
    confirmed?: Confirmed,
  ) => Promise<{ ok: boolean; code?: string } | null>;
}) {
  const id = "hp-invite";
  const confirm = useConfirm();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    if (!enhanced) return;
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "")
      .trim()
      .toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError("Enter an email address.");
    setBusy(true);
    setError("");
    const result = await send(
      { op: "invite", email, role: String(data.get("role") ?? "editor") },
      confirm.confirmed,
    );
    setBusy(false);
    if (!result) return;
    if (result.ok) {
      flashSay(`Invitation sent to ${email}`);
      return navigateInApp("/manage/people", true);
    }
    setError(failure(result.code));
  };
  return (
    <>
      <button className="btn primary" type="button" id="mgr-invite" popoverTarget={id}>
        Invite people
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
          action="/forms/hub-people"
          method="post"
          hidden={confirm.asking}
          onSubmit={submit}
        >
          <input type="hidden" name="op" value="invite" />
          <input type="hidden" name="hubId" value={hubId} />
          <div className="share-head">
            <h2 id={`${id}-h`}>Invite people</h2>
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
            They take the role when they accept. The invitation lasts {invitationDays} days.
          </p>
          <label className="act-field">
            <span>Email</span>
            <input
              name="email"
              type="email"
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={255}
              aria-invalid={error ? true : undefined}
            />
          </label>
          {owner ? (
            <fieldset className="tf-radios">
              <legend>Role</legend>
              <label>
                <input type="radio" name="role" value="editor" defaultChecked />
                <span>
                  <b>Editor</b>
                  <small>Makes and edits every collection in the hub, and deletes their own.</small>
                </span>
              </label>
              <label>
                <input type="radio" name="role" value="manager" />
                <span>
                  <b>Manager</b>
                  <small>Runs the hub with you: its people, profile and every collection.</small>
                </span>
              </label>
            </fieldset>
          ) : (
            <>
              <input type="hidden" name="role" value="editor" />
              <p className="set-hint">
                They join as an editor: they make and edit every collection in the hub, and delete
                their own. Only the owner adds managers.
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
