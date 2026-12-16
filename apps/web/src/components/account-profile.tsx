"use client";

import type { Profile } from "@ntumie/types";
import { useEffect, useId, useState } from "react";
import { submitForm } from "../lib/http";
import { AppForm } from "./app-form";
import { Avatar } from "./avatar";
import { FakeDoor } from "./fake-door";

type Field = "displayName" | "username" | "timeZone";
const usernameRule = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const failed = (code: string) =>
  code === "username_unavailable"
    ? "That username is taken."
    : code === "username_reserved"
      ? "That username is reserved."
      : code === "username_invalid" || code === "validation_failed"
        ? "Use 3 to 20 lowercase letters and numbers, with single hyphens between them."
        : code === "unauthorized"
          ? "Your session ended. Sign in again to save."
          : "Couldn't save. Try again.";
/** A zone as the board names it: its city, then its offset now ("Nairobi (UTC+3)"). */
const zoneName = (zone: string) => {
  const city = zone.replaceAll("_", " ").replace(/^.*\//, "");
  try {
    const gmt = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    const offset = (gmt ?? "GMT").replace("GMT", "") || "+0";
    return `${city} (UTC${offset.replace("-", "−")})`;
  } catch {
    return city;
  }
};

/**
 * Settings › Account's profile card (prototype settings.js account()), as Manage › Profile's: the
 * picture, then the display name and username, each saved as it is left, the time zone (set from the
 * device, or a city found by typing) and when the account began. Without a script, Save sends all.
 */
export function AccountProfile({ profile, since }: { profile: Profile; since: string }) {
  const [saved, setSaved] = useState(profile);
  const [state, setState] = useState<{ saved?: Field; error?: [Field, string] }>({});
  const [said, setSaid] = useState("");
  const [auto, setAuto] = useState(profile.timeZone === null);
  const [zones, setZones] = useState<string[]>([]);
  const id = useId().replace(/:/g, "");
  useEffect(() => setZones(Intl.supportedValuesOf("timeZone")), []);
  const device = typeof Intl === "object" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";

  async function save(key: Field, value: string | null) {
    const next = { ...saved, [key]: value };
    if (
      key === "username" &&
      (!usernameRule.test(value ?? "") || (value ?? "").length < 3 || (value ?? "").length > 20)
    )
      return fail(key, failed("username_invalid"));
    if ((saved[key] ?? null) === value) return;
    setState({});
    const body = new URLSearchParams({
      displayName: next.displayName,
      username: next.username,
      timeZone: next.timeZone ?? "",
    });
    const result = await submitForm<Profile>("/forms/profile-save", body);
    if (!result.ok) return fail(key, failed(result.code));
    setSaved(result.data);
    setState({ saved: key });
    setSaid("Saved");
  }
  function fail(key: Field, text: string) {
    setState({ error: [key, text] });
    setSaid(text);
  }
  const error = (key: Field) => (state.error?.[0] === key ? state.error[1] : "");
  const field = (key: "displayName" | "username", label: string, hint: string) => (
    <div className="set-field" data-field={key}>
      <label htmlFor={`${id}-${key}`}>
        {label}
        {state.saved === key && (
          <span className="set-saved" aria-hidden="true">
            Saved
          </span>
        )}
      </label>
      {key === "username" ? (
        <div className="set-at">
          <span aria-hidden="true">@</span>
          <input
            id={`${id}-${key}`}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            defaultValue={saved.username}
            aria-describedby={error(key) ? `${id}-${key}-err` : `${id}-${key}-hint`}
            aria-invalid={Boolean(error(key)) || undefined}
            onBlur={(event) => void save(key, event.currentTarget.value.trim().toLowerCase())}
          />
        </div>
      ) : (
        <input
          id={`${id}-${key}`}
          name="displayName"
          autoComplete="nickname"
          maxLength={255}
          defaultValue={saved.displayName}
          aria-describedby={error(key) ? `${id}-${key}-err` : `${id}-${key}-hint`}
          aria-invalid={Boolean(error(key)) || undefined}
          onBlur={(event) => void save(key, event.currentTarget.value.trim())}
        />
      )}
      <p className="set-hint" id={`${id}-${key}-hint`} hidden={Boolean(error(key))}>
        {hint}
      </p>
      <p className="set-err" id={`${id}-${key}-err`} hidden={!error(key)}>
        {error(key)}
      </p>
    </div>
  );
  return (
    <section className="card set-card" aria-label="Profile">
      <p className="sr-only" role="status">
        {said}
      </p>
      <div className="set-pic">
        <Avatar userId={saved.id} large />
        <div>
          <b>Your picture</b>
          <p className="set-hint">
            Your Gravatar, for the email you sign in with. Without one, Ntumie draws a portrait for
            you.
          </p>
          <div className="set-pic-acts">
            <FakeDoor feature="person_picture" returnTo="/settings/account" className="btn">
              Shuffle
            </FakeDoor>
            <a className="linkish" href="/help/profile-picture">
              How to change your picture
            </a>
          </div>
        </div>
      </div>
      <AppForm
        action="/forms/profile-save"
        method="post"
        onSubmit={(event) => event.preventDefault()}
      >
        {field(
          "displayName",
          "Display name",
          "Shown beside what you write, and to people you share with.",
        )}
        {field(
          "username",
          "Username",
          "Shown beside your comments. 3 to 20 lowercase letters and numbers, with single hyphens between them.",
        )}
        <div className="set-tz" data-field="timeZone">
          <div className="sw-row">
            <label htmlFor={`${id}-tz-auto`}>
              <span className="sw-l">Set time zone automatically</span>
              <span className="set-hint">
                {auto
                  ? `${zoneName(device)}, from this device.`
                  : `${zoneName(saved.timeZone ?? device)}. Dates and times are shown in it on every device.`}
              </span>
            </label>
            <input
              type="checkbox"
              role="switch"
              aria-checked={auto}
              className="sw"
              id={`${id}-tz-auto`}
              checked={auto}
              onChange={(event) => {
                const on = event.currentTarget.checked;
                setAuto(on);
                void save("timeZone", on ? null : device || "UTC");
              }}
            />
          </div>
          {auto ? (
            <input type="hidden" name="timeZone" value="" />
          ) : (
            <div className="sv-pickwrap">
              <label htmlFor={`${id}-tz`}>Find a city</label>
              <input
                id={`${id}-tz`}
                name="timeZone"
                list={`${id}-zones`}
                autoComplete="off"
                placeholder="Type a city or country"
                defaultValue={saved.timeZone ?? ""}
                aria-describedby={error("timeZone") ? `${id}-tz-err` : undefined}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (zones.includes(value)) void save("timeZone", value);
                }}
              />
              <datalist id={`${id}-zones`}>
                {zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zoneName(zone)}
                  </option>
                ))}
              </datalist>
              <p className="set-err" id={`${id}-tz-err`} hidden={!error("timeZone")}>
                {error("timeZone")}
              </p>
            </div>
          )}
        </div>
        <noscript>
          <button className="btn" type="submit">
            Save
          </button>
        </noscript>
      </AppForm>
      <p className="set-hint">Member since {since}</p>
    </section>
  );
}
