"use client";
import { useState } from "react";
import { submitForm } from "../lib/http";
import { useResourceNavigation } from "./resource-navigation";
export type Theme = "light" | "dark" | "system";

const themes: [Theme, string][] = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["system", "System"],
];

// Settings › On this device (prototype deviceSection): choices kept in this browser only.
// Appearance applies at once; the same-tab switch saves as it changes, "Saved" beside it.
export default function SettingsDevice({ theme }: { theme: Theme }) {
  const { newTab, setNewTab } = useResourceNavigation();
  const [selected, setSelected] = useState(theme);
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState("");
  const pick = async (next: Theme, label: string) => {
    const previous = selected;
    setSelected(next);
    document.documentElement.dataset.theme = next;
    const result = await submitForm("/forms/theme", new URLSearchParams({ theme: next }));
    if (result.ok) return setStatus(`Appearance: ${label}`);
    setSelected(previous);
    document.documentElement.dataset.theme = previous;
    setStatus("Couldn't save. Try again.");
  };
  const sameTab = async (on: boolean) => {
    setSaved(false);
    const result = await submitForm<{ resourceSameTab: boolean }>(
      "/forms/device-preferences",
      new URLSearchParams(on ? { resourceSameTab: "on" } : {}),
    );
    if (!result.ok) return setStatus("Couldn't save. Try again.");
    setNewTab(!result.data.resourceSameTab);
    setSaved(true);
    setStatus(
      result.data.resourceSameTab
        ? "Links to other sites open in this tab"
        : "Links to other sites open in a new tab",
    );
  };
  return (
    <section className="card set-card" aria-label="On this device">
      <p className="set-hint">
        These choices are kept in this browser only, so your phone and your laptop can differ.
      </p>
      <div className="sw-row">
        <div>
          <span className="sw-l" id="ap-l">
            Appearance
          </span>
          <span className="set-hint">Light is the default. System follows your device.</span>
        </div>
        <fieldset className="segm" aria-labelledby="ap-l">
          {themes.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={selected === value}
              onClick={() => pick(value, label)}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </div>
      <div className="sw-row">
        <label htmlFor="same-tab">
          <span className="sw-l">
            Open links to other sites in this tab
            {saved && (
              <span className="set-saved" aria-hidden="true">
                Saved
              </span>
            )}
          </span>
          <span className="set-hint">
            Off: they open in a new tab, so your collection stays open. ntumie. links always stay in
            this tab.
          </span>
        </label>
        <input
          type="checkbox"
          // biome-ignore lint/a11y/useAriaPropsForRole: Native checkbox exposes checked state.
          role="switch"
          className="sw"
          id="same-tab"
          defaultChecked={!newTab}
          onChange={(event) => sameTab(event.currentTarget.checked)}
        />
      </div>
      <p className="sr-only" role="status">
        {status}
      </p>
    </section>
  );
}
