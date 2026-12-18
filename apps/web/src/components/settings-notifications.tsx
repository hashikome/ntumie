"use client";
import type { NotificationSettings, NotificationSwitch } from "@ntumie/types";
import { type FormEvent, useRef, useState } from "react";
import { submitForm } from "../lib/http";
import { AppForm } from "./app-form";
import { HubMark } from "./hub-mark";

const kinds: [NotificationSwitch, string, string][] = [
  [
    "comments",
    "Questions and comments",
    "On collections you keep or contribute to, and replies to you.",
  ],
  ["sharing", "Shared with you", "When someone shares a collection with you."],
  [
    "subscriptions",
    "New from hubs you subscribe to",
    "When a hub you subscribe to publishes a collection. Choose hubs below.",
  ],
];
const hubKinds: [NotificationSwitch, string, string][] = [
  [
    "subscribers",
    "New subscribers",
    "When someone subscribes to your hub. Saves are private: your hub counts them, without names.",
  ],
  ["imports", "Imports", "When an import is ready to review."],
];

// Settings › Notifications: what reaches Notifications and the badge. Each switch saves as it
// changes; without a script, each card's Save posts it.
export function SettingsNotifications({ settings }: { settings: NotificationSettings }) {
  const [off, setOff] = useState(new Set(settings.off));
  const [status, setStatus] = useState("");
  const busy = useRef(Promise.resolve());
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = new URLSearchParams(
      [...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value)]),
    );
    setStatus("Saving…");
    // One save at a time, in the order the switches changed.
    busy.current = busy.current.then(async () => {
      const result = await submitForm<NotificationSettings>("/forms/notification-settings", body);
      if (result.ok) setOff(new Set(result.data.off));
      setStatus(result.ok ? "Saved" : "Couldn't save. Try again.");
    });
  };
  const submit = (event: FormEvent<HTMLInputElement>) => event.currentTarget.form?.requestSubmit();
  const subscriptionsOff = off.has("subscriptions");
  const shown = [...kinds, ...(settings.runsHub ? hubKinds : [])];
  return (
    <>
      <section className="card set-card" aria-labelledby="nk-h">
        <h2 id="nk-h">What reaches you</h2>
        <p className="set-hint">
          What shows in <a href="/notifications">Notifications</a> and counts on your picture.
          Changes save as you make them.
        </p>
        <AppForm action="/forms/notification-settings" method="post" onSubmit={save}>
          <input type="hidden" name="card" value="kinds" />
          <div className="sw-list">
            {shown.map(([group, label, hint]) => (
              <div className="sw-row" key={group}>
                <input type="hidden" name={`shown-${group}`} value="1" />
                <label htmlFor={`nk-${group}`}>
                  <span className="sw-l">{label}</span>
                  <span className="set-hint">{hint}</span>
                </label>
                <input
                  type="checkbox"
                  // biome-ignore lint/a11y/useAriaPropsForRole: Native checkbox exposes checked state without JavaScript.
                  role="switch"
                  className="sw"
                  id={`nk-${group}`}
                  name="on"
                  value={group}
                  defaultChecked={!off.has(group)}
                  onChange={(event) => {
                    const next = new Set(off);
                    if (event.currentTarget.checked) next.delete(group);
                    else next.add(group);
                    setOff(next);
                    submit(event);
                  }}
                />
              </div>
            ))}
            <div className="sw-row sw-fixed">
              <div>
                <span className="sw-l">Security and invitations</span>
                <span className="set-hint">
                  Sign-ins, changes to your account and invitations sent to you always reach you.
                </span>
              </div>
              <span className="set-hint">Always on</span>
            </div>
          </div>
          <noscript>
            <button className="btn" type="submit">
              Save
            </button>
          </noscript>
        </AppForm>
      </section>
      <section className="card set-card" aria-labelledby="nh-h">
        <h2 id="nh-h">Hubs you subscribe to</h2>
        {settings.hubs.length ? (
          <AppForm action="/forms/notification-settings" method="post" onSubmit={save}>
            <input type="hidden" name="card" value="hubs" />
            <p className="set-hint">
              {subscriptionsOff
                ? "“New from hubs you subscribe to” is off, so no hub notifies you."
                : "Turn a hub off to stop hearing about its new collections. It stays in your subscriptions."}
            </p>
            <div className="sw-list">
              {settings.hubs.map((hub) => (
                <div className="sw-row" key={hub.id}>
                  <input type="hidden" name="hub" value={hub.id} />
                  <label htmlFor={`nh-${hub.id}`}>
                    <span className="sw-hub">
                      <span className="sw-mark" aria-hidden="true">
                        <HubMark hubId={hub.id} seed={hub.pictureSeed} size={28} />
                      </span>
                      {hub.name}
                    </span>
                  </label>
                  <input
                    type="checkbox"
                    // biome-ignore lint/a11y/useAriaPropsForRole: Native checkbox exposes checked state without JavaScript.
                    role="switch"
                    className="sw"
                    id={`nh-${hub.id}`}
                    name="on"
                    value={hub.id}
                    aria-label={`New collections from ${hub.name}`}
                    defaultChecked={!hub.muted}
                    disabled={subscriptionsOff}
                    onChange={submit}
                  />
                </div>
              ))}
            </div>
            {/* Disabled switches post nothing, so Save would turn every hub off. */}
            {!subscriptionsOff && (
              <noscript>
                <button className="btn" type="submit">
                  Save
                </button>
              </noscript>
            )}
          </AppForm>
        ) : (
          <p className="set-hint">
            You don't subscribe to any hubs yet. When you do, each one is listed here with its own
            switch.
          </p>
        )}
      </section>
      <p className="set-hint">
        Email only confirms your address, resets your password and brings invitations. Everything
        else stays in Notifications.
      </p>
      <p className="sr-only" role="status">
        {status}
      </p>
    </>
  );
}
