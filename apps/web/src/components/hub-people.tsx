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
import { hubRoleDoes, hubRoleLabel } from "../lib/hub-roles";
import type { ListFilters } from "../lib/list-filters";
import { navigateInApp } from "../lib/navigation";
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
 * Manage › Hub › People (prototype settings.js hubPeople): the filter row, the hub's owner, managers
 * and editors as rows that open into the person and their part in the hub, then its invitations
 * (waiting, or expired or revoked within 30 days). The owner invites anyone, changes roles and
 * removes anyone; a manager invites, resends, revokes and removes for editors; managers and editors
 * can leave; the owner transfers the hub to a manager of at least 7 days, or cancels it. Every action
 * is a plain form to /forms/hub-people; with a script it answers in place, after Confirm it's you
 * when the sign-in is older than 10 minutes.
 */
export function HubPeopleList({
  people,
  viewerId,
  initial,
}: {
  people: HubPeople;
  viewerId: string;
  initial: ListFilters;
}) {
  const { hubId, name, role } = people;
  const owner = role === "owner";
  const canInvite = owner || role === "manager";
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const filters = useListFilters(initial);
  const { role: roleFilter, status } = filters.values;
  const ownerRow = people.people.find((p) => p.role === "owner");
  const managers = people.people.filter((p) => p.role === "manager");

  const send = async (fields: Record<string, string>, confirmed: Confirmed) => {
    const result = await confirmed(() =>
      submitForm<unknown>("/forms/hub-people", new URLSearchParams({ hubId, ...fields })),
    );
    if (!result.ok && result.status === 401) {
      navigateInApp(`/sign-in?returnTo=${encodeURIComponent("/manage/people")}`);
      return null;
    }
    return result;
  };
  // A confirmation's verb: the answer shows here or the page comes back with it, and words said to
  // screen readers that name who or what (`done`). A role chosen in the form goes with it.
  const act =
    (fields: Record<string, string>, done: string | ((data: FormData) => string)) =>
    async (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => {
      if (!enhanced) return;
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const chosen = data.get("role");
      const all = typeof chosen === "string" ? { ...fields, role: chosen } : fields;
      const result = await send(all, confirmed);
      if (!result) return;
      if (result.ok) {
        flashSay(typeof done === "string" ? done : done(data));
        closePopup(form);
        return navigateInApp(
          fields.op === "leave" ? "/home" : `/manage/people${window.location.search}`,
          true,
        );
      }
      if (result.code !== "confirm_cancelled") sayInPopup(form, failure(result.code));
    };

  const changeRole = (p: HubPersonView) => (
    <ChangeRole
      id={`hp-role-${p.userId}`}
      name={p.name}
      current={p.role}
      choices={(["editor", "manager"] as const).map((value) => ({
        value,
        label: hubRoleLabel[value],
        does: hubRoleDoes[value],
      }))}
      action="/forms/hub-people"
      fields={{ hubId, op: "role", userId: p.userId }}
      onSubmit={act({ op: "role", userId: p.userId }, (data) =>
        data.get("role") === "manager"
          ? `${p.name} is now a manager`
          : `${p.name} is now an editor`,
      )}
    />
  );
  const remove = (p: HubPersonView) => (
    <Confirm
      id={`hp-remove-${p.userId}`}
      opener="Remove"
      question={`Remove ${p.name}?`}
      text={
        p.role === "manager"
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
  // What the reader may do on a person's row: the owner on managers and editors, a manager on
  // editors; anyone but the owner on their own row, Leave.
  const actsFor = (p: HubPersonView): ReactNode => {
    if (p.role === "owner") return null;
    if (p.userId === viewerId) return leave;
    if (p.role === "manager" && owner)
      return (
        <>
          {/* Someone the hub is being handed to stays a manager meanwhile. */}
          {people.ownership?.transferTo?.userId !== p.userId && changeRole(p)}
          {remove(p)}
        </>
      );
    if (p.role === "editor" && canInvite)
      return (
        <>
          {owner && changeRole(p)}
          {remove(p)}
        </>
      );
    return null;
  };
  const invitationActs = (v: HubInvitationView) => (
    <>
      {v.actions.includes("resend") && (
        <Confirm
          id={`hp-resend-${v.id}`}
          opener="Resend"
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
      )}
      {v.actions.includes("revoke") && (
        <Confirm
          id={`hp-revoke-${v.id}`}
          opener="Revoke"
          question={`Revoke the invitation to ${v.email}?`}
          text="The link in their email stops working. It stays on the list as revoked; Resend sends a new one."
          verb="Revoke"
          danger
          fields={{ op: "revoke", invitationId: v.id }}
          hubId={hubId}
          onSubmit={act(
            { op: "revoke", invitationId: v.id },
            `Invitation to ${v.email} revoked. The link in their email no longer works.`,
          )}
        />
      )}
    </>
  );

  const shown = people.people.filter(
    (p) =>
      status !== "invited" &&
      (!roleFilter || p.role === roleFilter) &&
      filters.matches(p.name, p.username),
  );
  const invitations = people.invitations.filter(
    (v) =>
      status !== "active" && (!roleFilter || v.role === roleFilter) && filters.matches(v.email),
  );
  const count = countLine(
    { shown: shown.length, total: people.people.length },
    { shown: invitations.length, total: people.invitations.length },
    filters.filtered,
  );
  const day = (at: string) => <LocalTime at={at} variant="day" />;

  return (
    <>
      <div className="op-head">
        <div>
          <h1 id="mg-h">People</h1>
          <p className="set-hint" aria-live="polite">
            {count}
          </p>
        </div>
        {canInvite && <Invite hubId={hubId} owner={owner} enhanced={enhanced} send={send} />}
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
              ["owner", "Owner"],
              ["manager", "Manager"],
              ["editor", "Editor"],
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
      {!shown.length && !invitations.length && <NoMatch />}
      {shown.length > 0 && (
        <ul className="au-list op-list pp-list" aria-label="People">
          {shown.map((p) => (
            <OpenRow
              key={p.userId}
              group="people"
              label={`${p.name}, ${hubRoleLabel[p.role]}${p.active ? "" : ", inactive"}`}
              face={<Avatar userId={p.userId} />}
              name={
                <>
                  {p.name}
                  {p.userId === viewerId && " (you)"}
                </>
              }
              line={
                <>
                  {hubRoleLabel[p.role]} since {day(p.since)} · @{p.username}
                </>
              }
              end={!p.active && <span className="mg-pill op-inactive">Inactive</span>}
              actions={actsFor(p)}
            >
              <Facts
                title="Person"
                items={[
                  ["Name", p.name],
                  ["Username", `@${p.username}`],
                  [
                    "Role",
                    <>
                      {hubRoleLabel[p.role]} since {day(p.since)}
                    </>,
                  ],
                  !p.active && ["Status", "Inactive"],
                  canInvite && [
                    "Audit log",
                    <a key="log" href={`/manage/audit?actor=${p.userId}`}>
                      What they did in this hub
                    </a>,
                  ],
                ]}
              />
              <Facts
                title="In this hub"
                items={[
                  p.invitedBy && [
                    "Invited by",
                    <>
                      {p.invitedBy.name}, on {day(p.invitedBy.at)}
                    </>,
                  ],
                  [
                    "Collections",
                    p.collections ? (
                      <a key="made" href="/manage/content">
                        {p.collections} collection{p.collections === 1 ? "" : "s"}
                      </a>
                    ) : (
                      "None yet"
                    ),
                  ],
                  ["Last active", p.lastActiveAt ? day(p.lastActiveAt) : "Nothing added yet"],
                ]}
              />
            </OpenRow>
          ))}
        </ul>
      )}
      <InvitationList
        rows={invitations.map((v) => ({
          ...v,
          role: hubRoleLabel[v.role],
          does: hubRoleDoes[v.role],
          actions: v.actions.length > 0 && invitationActs(v),
        }))}
      />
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
    done: string | ((data: FormData) => string),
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
  quiet = false,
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
    confirmed: Confirmed,
  ) => Promise<{ ok: boolean; code?: string } | null>;
}) {
  const id = "hp-invite";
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
      // The list refreshes in place, so the dialog closes itself, emptied, back on Invite people.
      form.reset();
      closePopup(form);
      document.getElementById("mgr-invite")?.focus();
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
                  <small>{hubRoleDoes.editor}</small>
                </span>
              </label>
              <label>
                <input type="radio" name="role" value="manager" />
                <span>
                  <b>Manager</b>
                  <small>{hubRoleDoes.manager}</small>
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
