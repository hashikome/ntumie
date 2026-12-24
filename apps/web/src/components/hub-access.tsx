"use client";
import type { Collection, HubAccess, HubAccessPerson, ShareRole } from "@ntumie/types";
import { useEffect, useId, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { submitForm } from "../lib/http";
import { hubRoleLabel } from "../lib/hub-roles";
import { navigateInApp, refreshInApp } from "../lib/navigation";
import { premiumLine } from "../lib/read-settings";
import { Avatar } from "./avatar";
import { type Confirmed, popupName, useConfirm } from "./confirm-step";
import { HubSubscribers } from "./hub-subscribers";
import { Icon } from "./icon";
import { Toast } from "./toast";

type Grant = HubAccessPerson["grants"][number];
const roleName = (role: ShareRole) => (role === "contributor" ? "Contributor" : "Reader");

/**
 * Manage › Access (prototype manage.js access): everyone with access across the hub's collections, by
 * person, each collection with its Reader / Contributor / Remove menu (the hub's managers and
 * editors with their fixed role), then the collections shared by link with Copy link, Reset link
 * and Turn off. Filtered to one collection from its Manage access or Manage › Collections. Find a
 * person narrows the list as you type (in the browser only: what is typed never reaches an
 * address). Every change is a plain form to the collection's own share and setting forms, so it
 * works without a script. The page adds Subscribers below for the whole hub.
 */
export function HubAccessView({
  access,
  origin,
  returnTo,
  subscribers,
}: {
  access: HubAccess;
  origin: string;
  returnTo: string;
  /** The hub's Subscribers and Blocked, which Find a person narrows too. */
  subscribers?: Omit<Parameters<typeof HubSubscribers>[0], "returnTo">;
}) {
  const only = access.collection;
  const [enhanced, setEnhanced] = useState(false);
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<{ n: number; text: string; undo?: () => void } | null>(null);
  useEffect(() => setEnhanced(true), []);
  const say = (text: string, undo?: () => void) =>
    setToast((was) => ({ n: (was?.n ?? 0) + 1, text, undo }));

  // `confirmed` for Remove, which asks Confirm it's you first.
  const send = async (
    path: `/forms/${string}`,
    fields: Record<string, string>,
    confirmed?: Confirmed,
  ) => {
    const attempt = () => submitForm<unknown>(path, new URLSearchParams({ returnTo, ...fields }));
    const result = await (confirmed ? confirmed(attempt) : attempt());
    if (!result.ok && result.status === 401) {
      navigateInApp(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
      return false;
    }
    if (!result.ok && result.code === "confirm_cancelled") return false;
    if (!result.ok) {
      say(
        result.code === "premium_required"
          ? premiumLine
          : result.code === "collection_held"
            ? "Sharing is on hold. Contact support for review."
            : "That didn't work. Reload and try again.",
      );
      return false;
    }
    refreshInApp();
    return true;
  };

  const q = query.trim().toLowerCase();
  const found = (p: { name: string; username?: string | null }) =>
    !q || `${p.name} @${p.username ?? ""}`.toLowerCase().includes(q);
  const people = access.people.filter(found);
  const link = (id: string, key: string) => `${origin}/c/${id}?k=${encodeURIComponent(key)}`;
  // Turn off asks the setting for the collection's current version first (it may have changed).
  const setting = async (id: string, visibility: "private" | "link", known: number) => {
    const current = await browserRead<Collection>(
      `/api/v1/collections/${id}`,
      AbortSignal.timeout(10000),
    );
    const version = String(current.ok ? current.data.version : known);
    return send("/forms/access-visibility", { id, visibility, version });
  };

  return (
    <>
      <h1 id="mg-h">Access{only ? `: ${only.title}` : ""}</h1>
      <div className="mg-filters">
        {enhanced && (
          <>
            <label className="sr-only" htmlFor="mg-q">
              Find a person
            </label>
            <input
              id="mg-q"
              type="search"
              placeholder="Find a person"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </>
        )}
        <form action="/manage/access" method="get">
          <label className="sr-only" htmlFor="mg-col">
            Collection
          </label>
          <select
            id="mg-col"
            name="c"
            defaultValue={only?.id ?? ""}
            onChange={(event) => {
              if (!enhanced) return;
              const id = event.target.value;
              navigateInApp(`/manage/access${id ? `/${id}` : ""}`);
            }}
          >
            <option value="">All collections</option>
            {access.collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <noscript>
            <button className="btn" type="submit">
              Show
            </button>
          </noscript>
        </form>
      </div>
      <section className="mg-card" aria-labelledby="pp-h">
        <h2 id="pp-h">People with access</h2>
        {people.length ? (
          <ul className="mg-rows">
            {people.map((p) => (
              <li key={p.key} className="mg-row mg-person">
                <div className="mg-face">
                  {p.userId ? (
                    <Avatar userId={p.userId} />
                  ) : (
                    <span className="avatar guest" aria-hidden="true">
                      {p.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="mg-who">
                    <b>{p.name}</b>
                    <small>
                      {p.username
                        ? `@${p.username}${p.hubRole ? ` · ${hubRoleLabel[p.hubRole]} of this hub` : ""}`
                        : "Invitation sent"}
                    </small>
                  </span>
                </div>
                <ul className="mg-grants">
                  {p.grants.map((g) => (
                    <li key={g.collectionId}>
                      <a href={`/c/${g.collectionId}`}>{g.title}</a>
                      {p.hubRole || !g.role ? (
                        <span className="share-role">
                          {p.hubRole ? hubRoleLabel[p.hubRole] : ""}
                        </span>
                      ) : (
                        <GrantMenu
                          person={p}
                          grant={g}
                          role={g.role}
                          returnTo={returnTo}
                          enhanced={enhanced}
                          send={send}
                          say={say}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="set-hint">
            {q
              ? "No one matches."
              : only
                ? "Only you can open this collection."
                : "No one else has access to your collections yet. Share one from its Manage access."}
          </p>
        )}
      </section>
      <section className="mg-card" aria-labelledby="ln-h">
        <h2 id="ln-h">Shared by link</h2>
        {access.links.length ? (
          <>
            <p className="set-hint">
              Anyone with the link can read these. They aren't listed anywhere. Reset a link if it
              went further than you meant; the old one stops working.
            </p>
            <ul className="mg-rows">
              {access.links.map((c) => (
                <li key={c.id} className="mg-row">
                  <span className="mg-who">
                    <a href={`/c/${c.id}`}>
                      <b>{c.title}</b>
                    </a>
                    <small>{link(c.id, c.linkKey).replace(/^https?:\/\//, "")}</small>
                  </span>
                  <div className="mg-acts">
                    {enhanced && (
                      <button
                        className="btn sm"
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(link(c.id, c.linkKey));
                            say("Link copied");
                          } catch {
                            say(link(c.id, c.linkKey));
                          }
                        }}
                      >
                        Copy link
                      </button>
                    )}
                    <form
                      action="/forms/link-reset"
                      method="post"
                      onSubmit={async (event) => {
                        if (!enhanced) return;
                        event.preventDefault();
                        if (await send("/forms/link-reset", { id: c.id }))
                          say("New link made. The old link no longer works.");
                      }}
                    >
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="returnTo" value={returnTo} />
                      <button className="btn sm quiet" type="submit">
                        Reset link
                      </button>
                    </form>
                    <form
                      action="/forms/access-visibility"
                      method="post"
                      onSubmit={async (event) => {
                        if (!enhanced) return;
                        event.preventDefault();
                        if (await setting(c.id, "private", c.version))
                          say(
                            "Only people with access: people with the link can no longer open it.",
                            async () => {
                              if (await setting(c.id, "link", c.version)) say("Undone");
                            },
                          );
                      }}
                    >
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="returnTo" value={returnTo} />
                      <input type="hidden" name="visibility" value="private" />
                      <input type="hidden" name="version" value={c.version} />
                      <button className="btn sm quiet" type="submit">
                        Turn off
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="set-hint">
            {only
              ? "This collection isn't shared by link."
              : "None. Choose “Anyone with the link” in a collection's Manage access to share it without adding people."}
          </p>
        )}
      </section>
      {subscribers && (
        <HubSubscribers
          {...subscribers}
          subscribers={subscribers.subscribers.filter(found)}
          returnTo={returnTo}
        />
      )}
      {only && (
        <p>
          <a className="set-link" href="/manage/access">
            <Icon name="people" />
            <span>Everyone with access across your hub</span>
          </a>
        </p>
      )}
      {toast && (
        <Toast
          key={toast.n}
          message={toast.text}
          action={toast.undo ? { label: "Undo", run: toast.undo } : undefined}
        />
      )}
    </>
  );
}

// A person's access to one collection: Reader, Contributor or Remove, applied at once; Remove asks
// first (prototype access popup, no title band). Without a script the choice is saved with Save.
function GrantMenu({
  person,
  grant,
  role,
  returnTo,
  enhanced,
  send,
  say,
}: {
  person: HubAccessPerson;
  grant: Grant;
  role: ShareRole;
  returnTo: string;
  enhanced: boolean;
  send: (
    path: `/forms/${string}`,
    fields: Record<string, string>,
    confirmed?: Confirmed,
  ) => Promise<boolean>;
  say: (text: string) => void;
}) {
  const confirm = `ac-rm-${useId().replace(/:/g, "")}`;
  // Remove asks Confirm it's you first, in its own popup, which stays open until it's done.
  const proof = useConfirm();
  const target: Record<string, string> = grant.invitationId
    ? { invitationId: grant.invitationId }
    : { userId: person.userId ?? "" };
  const who = person.username ?? person.name;
  const apply = async (value: string) => {
    const fields = { id: grant.collectionId, ...target, role: value };
    const done = await send(
      "/forms/access-role",
      fields,
      value === "remove" ? proof.confirmed : undefined,
    );
    if (value === "remove") document.getElementById(confirm)?.hidePopover();
    if (!done) return;
    say(
      value === "remove"
        ? `${who} removed from ${grant.title}`
        : `${who}: ${roleName(value as ShareRole)} on ${grant.title}`,
    );
  };
  const field = `ac-${person.key}-${grant.collectionId}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  return (
    <>
      <form action="/forms/access-role" method="post">
        <input type="hidden" name="id" value={grant.collectionId} />
        <input type="hidden" name="returnTo" value={returnTo} />
        {Object.entries(target).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
        <label className="sr-only" htmlFor={field}>
          Access to {grant.title} for {person.name}
        </label>
        <select
          className="quiet-select"
          id={field}
          name="role"
          defaultValue={role}
          key={role}
          onChange={(event) => {
            if (!enhanced) return;
            const chosen = event.target.value;
            event.target.value = role;
            if (chosen === "remove") document.getElementById(confirm)?.showPopover();
            else void apply(chosen);
          }}
        >
          <option value="viewer">Reader</option>
          <option value="contributor">Contributor</option>
          <option value="remove">Remove</option>
        </select>
        <noscript>
          <button className="btn sm quiet" type="submit">
            Save
          </button>
        </noscript>
      </form>
      <div
        id={confirm}
        className="share-pop access-pop"
        popover="auto"
        role="dialog"
        {...popupName(proof.asking, `${confirm}-h`)}
        onToggle={(event) => {
          if ((event.nativeEvent as ToggleEvent).newState === "closed") proof.cancel();
        }}
      >
        {proof.step}
        <div hidden={proof.asking}>
          <div className="share-head act-head">
            <h2 id={`${confirm}-h`} className="act-q">
              Remove {person.name} from “{grant.title}”?
            </h2>
            <button
              className="btn quiet icon"
              type="button"
              popoverTarget={confirm}
              popoverTargetAction="hide"
              aria-label="Close"
            >
              <Icon name="x" />
            </button>
          </div>
          <p className="act-t">They can no longer open it. You can share it with them again.</p>
          <div className="share-foot act-foot">
            <span />
            <span className="foot-end">
              <button
                className="btn quiet"
                type="button"
                popoverTarget={confirm}
                popoverTargetAction="hide"
              >
                Cancel
              </button>
              <button className="btn danger" type="button" onClick={() => void apply("remove")}>
                Remove
              </button>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
