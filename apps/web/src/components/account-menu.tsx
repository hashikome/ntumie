"use client";
import type { SessionView } from "@ntumie/types";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { hubRoleLabel } from "../lib/hub-roles";
import { teamRoleLabel } from "../lib/team-roles";
import { plural } from "../lib/words";
import { AppForm } from "./app-form";
import { Avatar, type ProfileUpdated } from "./avatar";
import { HubMark } from "./hub-mark";
import { Icon } from "./icon";

// Your picture in the bar opens the account menu (the locked prototype's openAccount): who you are,
// Your hubs (choosing one makes it the current hub and opens Your home), Start a hub, Notifications,
// Your account, Manage for the service's staff, Sign out, then Privacy, Terms and Help. People in a
// hub reach its Manage from Your home.
export function AccountMenu({ session }: { session: SessionView }) {
  const menu = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [name, setName] = useState(session.name);
  const [seed, setSeed] = useState(session.pictureSeed);
  const [unread, setUnread] = useState(session.unreadNotifications);
  useEffect(() => setName(session.name), [session.name]);
  useEffect(() => setSeed(session.pictureSeed), [session.pictureSeed]);
  useEffect(() => setUnread(session.unreadNotifications), [session.unreadNotifications]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: close the menu after a route change.
  useEffect(() => {
    menu.current?.hidePopover();
  }, [pathname, search]);
  useEffect(() => {
    const updated = (event: Event) => {
      const detail = (event as CustomEvent<ProfileUpdated>).detail;
      if (typeof detail?.name === "string") setName(detail.name);
      if (typeof detail?.pictureSeed === "number") setSeed(detail.pictureSeed);
    };
    const seen = () => setUnread(0);
    window.addEventListener("profile:updated", updated);
    window.addEventListener("notifications:seen", seen);
    return () => {
      window.removeEventListener("profile:updated", updated);
      window.removeEventListener("notifications:seen", seen);
    };
  }, []);
  return (
    <>
      <button
        className="me-btn"
        type="button"
        popoverTarget="account-menu"
        aria-label={`Your account: ${name}${unread ? `, ${plural(unread, "new notification")}` : ""}`}
        title={name}
      >
        <Avatar userId={session.userId} version={seed} />
        {unread > 0 && (
          <span className="me-badge" aria-hidden="true">
            {unread}
          </span>
        )}
      </button>
      {/* A popover opens, closes on Escape or a click outside, and returns focus without a script. */}
      <div
        ref={menu}
        id="account-menu"
        className="account"
        popover="auto"
        role="dialog"
        aria-label="Your account"
      >
        <div className="card">
          <div className="acct-head">
            <button
              className="btn quiet icon"
              type="button"
              aria-label="Close"
              popoverTarget="account-menu"
              popoverTargetAction="hide"
            >
              <Icon name="x" />
            </button>
          </div>
          <div className="acct-me">
            <Avatar userId={session.userId} large version={seed} />
            <div>
              <b>{name}</b>
              <small>{session.email}</small>
            </div>
          </div>
          <nav className="acct-list" aria-label="Account navigation">
            {session.hubs.length > 0 && (
              <p className="acct-group" role="presentation">
                Your hubs
              </p>
            )}
            {session.hubs.map((hub) => {
              const current = hub.id === session.currentHubId;
              return (
                <AppForm
                  key={hub.id}
                  action="/forms/current-hub"
                  method="post"
                  // Choosing the hub you're on while on Your home changes no address: close here.
                  onSubmit={() => menu.current?.hidePopover()}
                >
                  <input type="hidden" name="hubId" value={hub.id} />
                  <button
                    className="acct-row acct-hub"
                    type="submit"
                    aria-current={current ? "true" : undefined}
                  >
                    <span className="acct-hubpic" aria-hidden="true">
                      <HubMark hubId={hub.id} seed={hub.pictureSeed} size={28} />
                    </span>
                    <span>
                      {hub.name}
                      <small>{hubRoleLabel[hub.role]}</small>
                    </span>
                    {current && (
                      <span className="acct-on">
                        <Icon name="check" />
                        <span className="sr-only">(current)</span>
                      </span>
                    )}
                  </button>
                </AppForm>
              );
            })}
            <a className="acct-row" href="/hubs/new">
              <Icon name="plus" />
              <span>{session.hubs.length ? "Start a new hub" : "Start a hub"}</span>
            </a>
            <hr className="acct-sep" />
            <a
              className="acct-row"
              href="/notifications"
              aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}
            >
              <Icon name="bell" />
              <span>Notifications</span>
              {unread > 0 && <span className="acct-count">{unread}</span>}
            </a>
            <a className="acct-row" href="/settings">
              <Icon name="person" />
              <span>Your account</span>
            </a>
            {session.teamRole && (
              <a className="acct-row" href="/manage">
                <Icon name="shield" />
                <span>Manage</span>
                <span className="mg-pill staff">{teamRoleLabel[session.teamRole]}</span>
              </a>
            )}
            <AppForm action="/forms/sign-out" method="post">
              <button className="acct-row" type="submit">
                <Icon name="signout" />
                <span>Sign out</span>
              </button>
            </AppForm>
          </nav>
          <p className="acct-legal">
            <a href="/privacy">Privacy</a>
            <span aria-hidden="true">·</span>
            <a href="/terms">Terms</a>
            <span aria-hidden="true">·</span>
            <a href="/help">Help</a>
          </p>
        </div>
      </div>
    </>
  );
}
