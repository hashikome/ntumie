"use client";
import { useMemo, useState } from "react";
import { zoneCountries } from "../lib/zone-countries";
import { Icon } from "./icon";

/** A zone's offset now, as the board writes it ("UTC+3", "UTC−5", "UTC+5:30"). */
export function zoneOffset(zone: string) {
  try {
    const gmt = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    return `UTC${(gmt ?? "GMT").replace("GMT", "").replace("-", "−") || "+0"}`;
  } catch {
    return "UTC";
  }
}
export const zoneCity = (zone: string) => zone.replace(/^.*\//, "").replaceAll("_", " ");

type City = { zone: string; city: string; country: string };

// Find a city (prototype tzBlock): a search box, then up to six cities that match the city or the
// country, "City, Country · UTC+3", the current one checked; arrows and Enter pick, Escape clears.
export function TimeZoneFinder({
  id,
  current,
  onPick,
}: {
  id: string;
  current: string | null;
  onPick: (zone: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const cities = useMemo<City[]>(() => {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    return Object.entries(zoneCountries).map(([zone, code]) => ({
      zone,
      city: zoneCity(zone),
      country: names.of(code) ?? code,
    }));
  }, []);
  const typed = query.trim().toLowerCase();
  const matches = typed
    ? cities
        .filter(
          (c) => c.city.toLowerCase().includes(typed) || c.country.toLowerCase().includes(typed),
        )
        .slice(0, 6)
    : [];
  const at = Math.min(active, Math.max(matches.length - 1, 0));
  const pick = (zone: string) => {
    setQuery("");
    onPick(zone);
  };
  return (
    <div className="sv-pickwrap">
      <label htmlFor={`${id}-tz`}>Find a city</label>
      <div className="sv-box sv-find">
        <Icon name="search" />
        <input
          id={`${id}-tz`}
          role="combobox"
          aria-expanded={Boolean(typed)}
          aria-controls={`${id}-tz-list`}
          aria-activedescendant={matches.length ? `${id}-tz-o${at}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="Type a city or country"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive(
                Math.max(
                  0,
                  Math.min(matches.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)),
                ),
              );
            } else if (event.key === "Enter" && matches[at]) {
              event.preventDefault();
              pick(matches[at].zone);
            } else if (event.key === "Escape") setQuery("");
          }}
        />
      </div>
      {typed && (
        <div className="sv-pop">
          {matches.length ? (
            <div className="sv-list" role="listbox" id={`${id}-tz-list`} aria-label="Cities">
              {matches.map((c, i) => (
                // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox's arrows and Enter pick.
                <div
                  key={c.zone}
                  role="option"
                  tabIndex={-1}
                  id={`${id}-tz-o${i}`}
                  className={`sv-opt${i === at ? " active" : ""}`}
                  aria-selected={c.zone === current}
                  onClick={() => pick(c.zone)}
                >
                  <span>
                    <b>{c.city}</b>
                    <small>
                      {c.country} · {zoneOffset(c.zone)}
                    </small>
                  </span>
                  {c.zone === current && <Icon name="check" />}
                </div>
              ))}
            </div>
          ) : (
            <p className="sv-none">No city matches “{query.trim()}”. Try a nearby capital.</p>
          )}
        </div>
      )}
    </div>
  );
}
