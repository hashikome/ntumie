"use client";
import type { SessionView } from "@ntumie/types";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppForm } from "./app-form";
import { Avatar } from "./avatar";
import { Icon } from "./icon";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Your picture in the bar opens the account menu (the locked prototype's openAccount): who you are,
// your hub, Notifications, Your account, Manage, Sign out, then Privacy, Terms and Help.
export function AccountMenu({ session }: { session: SessionView }) {
  const menu = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [name, setName] = useState(session.name);
  const [unread, setUnread] = useState(session.unreadNotifications);
  useEffect(() => setName(session.name), [session.name]);
  useEffect(() => setUnread(session.unreadNotifications), [session.unreadNotifications]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: close the menu after a route change.
  useEffect(() => {
    menu.current?.hidePopover();
  }, [pathname, search]);
  useEffect(() => {
    const updated = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: string }>).detail;
      if (typeof detail?.name === "string") setName(detail.name);
    };
    const seen = () => setUnread(0);
    window.addEventListener("profile:updated", updated);
    window.addEventListener("notifications:seen", seen);
    return () => {
      window.removeEventListener("profile:updated", updated);
      window.removeEventListener("notifications:seen", seen);
    };
  }, []);
  const manage = session.operator || session.admin || !!session.hubId;
  return (
    <>
      <button
        className="me-btn"
        type="button"
        popoverTarget="account-menu"
        aria-label={`Your account: ${name}${unread ? `, ${plural(unread, "new notification")}` : ""}`}
        title={name}
      >
        <Avatar userId={session.userId} />
        {unread > 0 && <span className="me-dot" aria-hidden="true" />}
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
            <Avatar userId={session.userId} large />
            <div>
              <b>{name}</b>
              <small>{session.email}</small>
            </div>
          </div>
          <nav className="acct-list" aria-label="Account navigation">
            {session.hubId && (
              <a className="acct-row" href={`/h/${session.hubId}`}>
                <Icon name="home" />
                <span>Your hub</span>
              </a>
            )}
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
            {manage && (
              <a className="acct-row" href="/manage">
                <Icon name="grid" />
                <span>Manage</span>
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
