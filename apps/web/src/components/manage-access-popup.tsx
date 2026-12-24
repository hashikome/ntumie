"use client";
import type { Collection, CollectionAccessList, Visibility } from "@ntumie/types";
import { maxShareEmails, maxShareMessageLength } from "@ntumie/types";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { submitForm } from "../lib/http";
import { hubRoleLabel } from "../lib/hub-roles";
import { navigateInApp, refreshInApp } from "../lib/navigation";
import {
  premiumLine,
  premiumSetting,
  readOnlyLine,
  readSettings,
  settingOption,
  visibilityOrder,
} from "../lib/read-settings";
import { popupName, useConfirm } from "./confirm-step";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";
import { Toast } from "./toast";

const isEmail = (value: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
type Role = "viewer" | "contributor";
type Target = { kind: "user" | "invitation"; key: string; name: string };

const failure = (code?: string) =>
  code === "premium_required"
    ? premiumLine
    : code === "collection_read_only"
      ? readOnlyLine
      : code === "invitation_limit"
        ? "You've sent today's invitations. Try again tomorrow."
        : code === "person_blocked"
          ? "They're blocked in this hub. Unblock them in Access first."
          : code === "collection_held"
            ? "Sharing is on hold. Contact support for review."
            : code === "version_conflict"
              ? "This collection changed since you opened it. Reload and try again."
              : "That didn't work. Check the details and try again.";

const settingNotice = (value: Visibility, was: Visibility) =>
  value === "public"
    ? "Public: it now shows on Discover and your hub."
    : value === "link"
      ? was === "public"
        ? "Anyone with the link: it's no longer listed on Discover or your hub."
        : "Anyone with the link can now read it."
      : was === "link"
        ? "Only people with access: people with the link can no longer open it."
        : "Only people with access: it's no longer on Discover or your hub.";

// Manage access, as the prototype's shareHtml: Add people by email (an email opens the send step, with
// more addresses as chips, Reader or Contributor and a message), People with access (each with a role
// select; Remove asks first, in the same card), General access (the read setting, with Undo) and Copy
// link. Each control is also a plain form to /forms/…, so it works without a script. On the free plan
// Only people with access is premium: choosing it is the Upgrade fake door, and a private collection
// already there is read-only (no one new is added; people, roles and General access stay).
export function ManageAccessPopup({
  collection,
  viewerId,
  free,
  access,
  link,
  returnTo,
  acrossHub,
}: {
  collection: {
    id: string;
    title: string;
    visibility: Visibility;
    version: number;
    held: boolean;
    readOnly: boolean;
  };
  viewerId: string;
  free: boolean;
  access: CollectionAccessList;
  link: string;
  returnTo: string;
  acrossHub: boolean;
}) {
  const popover = `access-${useId().replace(/:/g, "")}`;
  const [enhanced, setEnhanced] = useState(false);
  const [step, setStep] = useState<"list" | "send" | "remove">("list");
  const [emails, setEmails] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [message, setMessage] = useState("");
  const [removing, setRemoving] = useState<Target | null>(null);
  const [toast, setToast] = useState<{ n: number; text: string; undo?: Visibility } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setEnhanced(true), []);
  // Removing someone's access asks Confirm it's you first, in this popup.
  const confirm = useConfirm();

  const say = (text: string, undo?: Visibility) =>
    setToast((was) => ({ n: (was?.n ?? 0) + 1, text, undo }));
  const read = readSettings[collection.visibility];

  const send = async (path: `/forms/${string}`, fields: Record<string, string>) => {
    setBusy(true);
    setError("");
    const body = new URLSearchParams({ id: collection.id, returnTo, ...fields });
    const result = await confirm.confirmed(() => submitForm<unknown>(path, body));
    setBusy(false);
    if (!result.ok && result.status === 401) {
      // The session ended: sign in again and come back to the collection.
      navigateInApp(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
      return false;
    }
    if (!result.ok) {
      if (result.code !== "confirm_cancelled") setError(failure(result.code));
      return false;
    }
    refreshInApp();
    return true;
  };
  const reset = () => {
    setStep("list");
    setEmails([]);
    setDraft("");
    setMessage("");
    setRole("viewer");
    setRemoving(null);
    setError("");
  };
  // A typed address becomes a chip; a private collection takes only as many as are left.
  const addChip = (value: string) => {
    const email = value.trim().toLowerCase();
    if (!isEmail(email)) {
      setError("That isn't a full email address.");
      return false;
    }
    if (!emails.includes(email) && emails.length >= maxShareEmails) {
      setError(`Add up to ${maxShareEmails} people at a time.`);
      return false;
    }
    if (!emails.includes(email)) setEmails([...emails, email]);
    setDraft("");
    setError("");
    return true;
  };
  const toSend = (value: string) => {
    if (addChip(value)) setStep("send");
  };
  const start = (event: FormEvent<HTMLFormElement>) => {
    if (!enhanced) return; // without a script, the form posts as it is
    event.preventDefault();
    toSend(draft);
  };
  const invite = async () => {
    const all = [...emails];
    if (draft.trim()) {
      if (!addChip(draft)) return;
      all.push(draft.trim().toLowerCase());
    }
    const unique = [...new Set(all)];
    if (!unique.length) return;
    if (!(await send("/forms/access-add", { emails: unique.join(","), role, message }))) return;
    const n = unique.length;
    const contributor = role === "contributor";
    const as =
      n === 1
        ? contributor
          ? "a contributor"
          : "a reader"
        : contributor
          ? "contributors"
          : "readers";
    say(`Invited ${n === 1 ? unique[0] : `${n} people`} as ${as}`);
    reset();
  };
  const field = (target: Target) => ({
    [target.kind === "user" ? "userId" : "invitationId"]: target.key,
  });
  const changeRole = async (target: Target, value: string) => {
    if (value === "remove") {
      setRemoving(target);
      setStep("remove");
      return;
    }
    if (await send("/forms/access-role", { ...field(target), role: value }))
      say(`${target.name}: ${value === "contributor" ? "Contributor" : "Reader"}`);
  };
  const remove = async () => {
    if (!removing) return;
    if (await send("/forms/access-role", { ...field(removing), role: "remove" }))
      say(`${removing.name} removed`);
    setRemoving(null);
    setStep("list");
  };
  // The Upgrade fake door: the interest is recorded, the page says plans are coming.
  const upgrade = () => {
    void submitForm(
      "/forms/interest",
      new URLSearchParams({ feature: "private_collections", returnTo }),
    );
    say(premiumLine);
  };
  const changeSetting = async (value: Visibility, undo = false) => {
    const was = collection.visibility;
    if (free && premiumSetting(value) && value !== was) return upgrade();
    // The editor saves on the same page and moves the version on: read the current one first.
    const current = await browserRead<Collection>(
      `/api/v1/collections/${collection.id}`,
      AbortSignal.timeout(10000),
    );
    const version = String(current.ok ? current.data.version : collection.version);
    if (!(await send("/forms/access-visibility", { visibility: value, version }))) return;
    if (undo) say("Undone");
    // Leaving private on the free plan can't be undone: going back is premium.
    else say(settingNotice(value, was), free && premiumSetting(was) ? undefined : was);
  };
  // A comma or space after a full address makes it a chip (an email field drops a trailing space, so
  // the space is caught as a key).
  const chipKeys = (done: (value: string) => void) => ({
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      if (enhanced && value.endsWith(",") && isEmail(value.slice(0, -1).trim()))
        done(value.slice(0, -1));
      else setDraft(value);
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (enhanced && (event.key === "," || event.key === " ") && isEmail(draft.trim())) {
        event.preventDefault();
        done(draft);
      }
    },
  });

  const roleSelect = (target: Target, value: Role) => (
    <form action="/forms/access-role" method="post">
      <input type="hidden" name="id" value={collection.id} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <input
        type="hidden"
        name={target.kind === "user" ? "userId" : "invitationId"}
        value={target.key}
      />
      <label className="sr-only" htmlFor={`${popover}-role-${target.key}`}>
        Access for {target.name}
      </label>
      <select
        className="quiet-select"
        id={`${popover}-role-${target.key}`}
        name="role"
        defaultValue={value}
        key={value}
        disabled={busy}
        onChange={(event) => {
          if (!enhanced) return;
          const chosen = event.target.value;
          event.target.value = value;
          void changeRole(target, chosen);
        }}
      >
        <option value="viewer">Reader</option>
        <option value="contributor">Contributor</option>
        <option value="remove">Remove</option>
      </select>
      <noscript>
        <button className="btn quiet" type="submit">
          Save
        </button>
      </noscript>
    </form>
  );
  const person = (initial: string, name: string, sub: string, end: ReactNode, key?: string) => (
    <li key={key} className="share-row">
      <span className="avatar guest" aria-hidden="true">
        {initial.trim().charAt(0).toUpperCase() || "?"}
      </span>
      <span className="who-n">
        <b>{name}</b>
        <small>{sub}</small>
      </span>
      {end}
    </li>
  );
  const head = (title: string) => (
    <div className="share-head">
      <h2 id={`${popover}-h`}>{title}</h2>
      <button
        className="btn quiet icon"
        type="button"
        popoverTarget={popover}
        popoverTargetAction="hide"
        aria-label="Close"
      >
        <Icon name="x" />
      </button>
    </div>
  );
  const errorLine = error && (
    <p className="share-error" role="alert">
      {error}
    </p>
  );

  let body: ReactNode;
  if (confirm.asking) body = confirm.step;
  else if (step === "remove" && removing) {
    body = (
      <>
        {head("Remove access")}
        <h3 className="act-q">Remove {removing.name}?</h3>
        <p className="act-t">
          They can no longer open “{collection.title}”. You can share it with them again.
        </p>
        {errorLine}
        <div className="share-foot act-foot">
          <span />
          <span className="foot-end">
            <button
              className="btn quiet"
              type="button"
              onClick={() => {
                setRemoving(null);
                setStep("list");
              }}
            >
              Cancel
            </button>
            <button className="btn danger" type="button" disabled={busy} onClick={remove}>
              Remove
            </button>
          </span>
        </div>
      </>
    );
  } else if (step === "send" && enhanced) {
    body = (
      <>
        {head("Manage access")}
        <p className="sheet-lead">Sharing “{collection.title}”</p>
        <div className="send-to">
          <form
            className="chips-field"
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.trim()) addChip(draft);
            }}
          >
            {emails.map((email) => (
              <span key={email} className="chip">
                <span className="chip-av">
                  <Icon name="person" />
                </span>
                <span className="chip-t">{email}</span>
                <button
                  type="button"
                  aria-label={`Remove ${email}`}
                  onClick={() => setEmails(emails.filter((x) => x !== email))}
                >
                  <Icon name="x" />
                </button>
              </span>
            ))}
            <label className="sr-only" htmlFor={`${popover}-email`}>
              Add people
            </label>
            <input
              id={`${popover}-email`}
              type="email"
              value={draft}
              placeholder={emails.length ? "" : "Add people by email"}
              autoComplete="off"
              {...chipKeys(addChip)}
            />
          </form>
          <label className="sr-only" htmlFor={`${popover}-send-role`}>
            Access
          </label>
          <select
            id={`${popover}-send-role`}
            className="role-box"
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
          >
            <option value="viewer">Reader</option>
            <option value="contributor">Contributor</option>
          </select>
        </div>
        <label className="sr-only" htmlFor={`${popover}-msg`}>
          Message
        </label>
        <textarea
          id={`${popover}-msg`}
          className="send-msg"
          rows={4}
          maxLength={maxShareMessageLength}
          placeholder="Message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        {errorLine}
        <div className="share-foot">
          <span />
          <span className="foot-end">
            <button className="btn quiet" type="button" onClick={reset}>
              Cancel
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={busy || (!emails.length && !draft.trim())}
              onClick={invite}
            >
              {emails.length > 1 ? "Send invitations" : "Send invitation"}
            </button>
          </span>
        </div>
      </>
    );
  } else {
    body = (
      <>
        {head("Manage access")}
        <p className="sheet-lead">Sharing “{collection.title}”</p>
        {collection.held ? (
          <p className="share-limit">Sharing is on hold. Contact support for review.</p>
        ) : collection.readOnly ? (
          <form className="share-limit" action="/forms/interest" method="post">
            <p>{readOnlyLine}</p>
            <input type="hidden" name="feature" value="private_collections" />
            <input type="hidden" name="returnTo" value={returnTo} />
            <input type="hidden" name="notice" value="1" />
            <button
              className="btn"
              type="submit"
              onClick={(event) => {
                if (!enhanced) return;
                event.preventDefault();
                upgrade();
              }}
            >
              Upgrade
            </button>
          </form>
        ) : (
          <form className="share-add" action="/forms/access-add" method="post" onSubmit={start}>
            <input type="hidden" name="id" value={collection.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <label className="sr-only" htmlFor={`${popover}-email`}>
              Add people
            </label>
            <input
              id={`${popover}-email`}
              className="field-in"
              name="emails"
              type="email"
              placeholder="Add people by email"
              autoComplete="off"
              required
              value={draft}
              {...chipKeys(toSend)}
            />
            {/* As in Docs: a full address shows itself as a suggestion; choosing it opens the send step. */}
            {enhanced && isEmail(draft.trim()) && (
              <button className="suggest" type="submit">
                <span className="suggest-av">
                  <Icon name="person" />
                </span>
                <span className="suggest-t">
                  <b>{draft.trim()}</b>
                  <small>{draft.trim()}</small>
                </span>
              </button>
            )}
            <noscript>
              <label htmlFor={`${popover}-role-plain`}>Access</label>
              <select id={`${popover}-role-plain`} name="role" defaultValue="viewer">
                <option value="viewer">Reader</option>
                <option value="contributor">Contributor</option>
              </select>
              <label htmlFor={`${popover}-msg-plain`}>Message</label>
              <textarea
                id={`${popover}-msg-plain`}
                name="message"
                rows={3}
                maxLength={maxShareMessageLength}
              />
              <button className="btn primary" type="submit">
                Send invitation
              </button>
            </noscript>
          </form>
        )}
        {errorLine}
        <h3 className="share-sub">People with access</h3>
        <ul className="share-people">
          {/* The hub's people first, their roles fixed here (prototype shareHtml); then those added
              who aren't in the hub. */}
          {access.hubPeople.map((p) =>
            person(
              p.displayName,
              p.userId === viewerId ? `${p.displayName} (you)` : p.displayName,
              `@${p.username}`,
              <span className="share-role">{hubRoleLabel[p.role]}</span>,
              p.userId,
            ),
          )}
          {access.people.map((p) =>
            person(
              p.displayName,
              p.displayName,
              `@${p.username}`,
              roleSelect({ kind: "user", key: p.userId, name: p.displayName }, p.role),
              p.userId,
            ),
          )}
          {access.invitations.map((invitation) =>
            person(
              invitation.email,
              invitation.email,
              "Invitation sent",
              roleSelect(
                { kind: "invitation", key: invitation.id, name: invitation.email },
                invitation.role,
              ),
              invitation.id,
            ),
          )}
        </ul>
        {acrossHub && (
          <p className="share-more">
            <a href={`/manage/access/${collection.id}`}>Everyone with access across your hub</a>
          </p>
        )}
        <h3 className="share-sub">General access</h3>
        <form className="share-general" action="/forms/access-visibility" method="post">
          <input type="hidden" name="id" value={collection.id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="version" value={collection.version} />
          <span className="ga-icon">
            <Icon name={read.icon} />
          </span>
          <span>
            <label className="sr-only" htmlFor={`${popover}-read`}>
              Who can read it
            </label>
            <select
              className="quiet-select strong"
              id={`${popover}-read`}
              name="visibility"
              defaultValue={collection.visibility}
              key={collection.visibility}
              disabled={busy || collection.held}
              onChange={(event) => {
                if (!enhanced) return;
                const chosen = event.target.value as Visibility;
                event.target.value = collection.visibility;
                void changeSetting(chosen);
              }}
            >
              {visibilityOrder.map((setting) => (
                <option key={setting} value={setting}>
                  {settingOption(setting, free)}
                </option>
              ))}
            </select>
            <small>{read.line}</small>
          </span>
          <noscript>
            <button className="btn quiet" type="submit">
              Save
            </button>
          </noscript>
        </form>
        <div className="share-foot">
          <button
            className="btn"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                say("Link copied");
              } catch {
                say(link);
              }
            }}
          >
            <Icon name="link" />
            Copy link
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <button
        className="btn quiet icon"
        type="button"
        popoverTarget={popover}
        aria-label="Manage access"
        title="Manage access"
      >
        <Icon name="people" />
      </button>
      <div
        id={popover}
        className="share-pop access-pop"
        popover="auto"
        role="dialog"
        {...popupName(confirm.asking, `${popover}-h`)}
        onToggle={(event) => {
          if ((event.nativeEvent as ToggleEvent).newState !== "closed") return;
          confirm.cancel();
          reset();
        }}
      >
        {body}
        {/* Inside the popover, so the toast and its Undo sit above the backdrop. */}
        {toast && (
          <Toast
            key={toast.n}
            message={toast.text}
            action={
              toast.undo
                ? { label: "Undo", run: () => void changeSetting(toast.undo as Visibility, true) }
                : undefined
            }
          />
        )}
      </div>
      <FocusOnOpen popover={popover} target={`#${popover}-email`} />
    </>
  );
}
