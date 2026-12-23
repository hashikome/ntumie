"use client";

import type { HubExportChoice, HubExportFormat } from "@ntumie/types";
import { useEffect, useId, useRef, useState } from "react";
import { ZoneInput } from "./zone-input";

// Manage › Export's form (prototype transfer.js renderExport): What to export (all the hub's
// collections, or chosen ones in one search field with chips), then Format, the Export button and,
// when the choice references other collections, "Include N referenced collections". Without a script
// the choice is a checkbox list and the counts are for all the collections.
const formats: [HubExportFormat, string, string][] = [
  [
    "xlsx",
    "Excel workbook",
    "To read, review or pass on: an overview, then a sheet per collection with its sections, links, tags and notes.",
  ],
  [
    "bookmarks",
    "Browser bookmarks (HTML)",
    "Into your browser, or for a friend to import as bookmarks; collections and sections as folders. Imports back into ntumie too.",
  ],
  [
    "markdown",
    "Markdown",
    "For notes apps: one document per collection, sections as headings; the ones that reference each other link up.",
  ],
  [
    "csv",
    "CSV",
    "Back into ntumie, or into another tool: everything you added, one file, one row per link.",
  ],
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const links = (n: number) => plural(n, "link", "links");

export function HubExportForm({
  hubId,
  collections,
}: {
  hubId: string;
  collections: HubExportChoice[];
}) {
  const [enhanced, setEnhanced] = useState(false);
  const [scope, setScope] = useState<"all" | "some">("all");
  const [picked, setPicked] = useState<string[]>([]);
  const [refs, setRefs] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const chosen =
    scope === "all" || !enhanced ? collections : collections.filter((c) => picked.includes(c.id));
  // The collections the choice references that it doesn't hold already.
  const inChoice = new Set(chosen.map((c) => c.id));
  const referenced = new Set(chosen.flatMap((c) => c.references).filter((id) => !inChoice.has(id)));
  const count = scope === "some" && enhanced ? picked.length : collections.length;
  return (
    <form className="xp-form" action="/forms/hub-export" method="post">
      <input type="hidden" name="hubId" value={hubId} />
      <ZoneInput />
      <section className="mg-card" aria-labelledby="xw-h">
        <h2 id="xw-h">What to export</h2>
        <fieldset className="tf-radios">
          <legend className="sr-only">What to export</legend>
          <label>
            <input
              type="radio"
              name="scope"
              value="all"
              checked={scope === "all"}
              onChange={() => setScope("all")}
            />
            <span>
              <b>All your collections</b>
              <small>{plural(collections.length, "collection", "collections")}</small>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="scope"
              value="some"
              checked={scope === "some"}
              onChange={() => setScope("some")}
            />
            <span>
              <b>Choose collections</b>
            </span>
          </label>
        </fieldset>
        {!enhanced ? (
          <fieldset className="tf-picks">
            <legend className="sr-only">Collections</legend>
            {collections.map((c) => (
              <label key={c.id} className="tf-check">
                <input type="checkbox" name="collectionIds" value={c.id} /> {c.title}{" "}
                <small>{links(c.links)}</small>
              </label>
            ))}
          </fieldset>
        ) : (
          scope === "some" && (
            <CollectionChooser collections={collections} picked={picked} onChange={setPicked} />
          )
        )}
      </section>
      <section className="mg-card" aria-labelledby="xf-h">
        <h2 id="xf-h">Format</h2>
        <fieldset className="tf-radios">
          <legend className="sr-only">Format</legend>
          {formats.map(([value, label, hint]) => (
            <label key={value}>
              <input type="radio" name="format" value={value} defaultChecked={value === "xlsx"} />
              <span>
                <b>{label}</b>
                <small>{hint}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="sec-acts start">
          <button className="btn primary" type="submit" disabled={!count}>
            Export {plural(count, "collection", "collections")}
          </button>
        </div>
        {referenced.size > 0 && (
          <label className="tf-check">
            <input
              type="checkbox"
              name="refs"
              value="1"
              checked={refs}
              onChange={(e) => setRefs(e.target.checked)}
            />{" "}
            Include {plural(referenced.size, "referenced collection", "referenced collections")}
          </label>
        )}
      </section>
    </form>
  );
}

// Choose collections: one search field with chips, as long lists are picked (type to filter, pick,
// remove a chip with × or Backspace), so it stays one field high however many collections there are.
// At most eight show at a time; typing narrows them.
function CollectionChooser({
  collections,
  picked,
  onChange,
}: {
  collections: HubExportChoice[];
  picked: string[];
  onChange: (ids: string[]) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [said, setSaid] = useState("");
  const words = query.trim().toLowerCase();
  const left = collections.filter(
    (c) => !picked.includes(c.id) && (!words || c.title.toLowerCase().includes(words)),
  );
  const shown = left.slice(0, 8);
  const titleOf = (cid: string) => collections.find((c) => c.id === cid)?.title ?? "";
  const add = (cid: string) => {
    onChange([...picked, cid]);
    setQuery("");
    setActive(-1);
    setSaid(`${titleOf(cid)} added`);
    input.current?.focus();
  };
  const remove = (cid: string) => {
    onChange(picked.filter((x) => x !== cid));
    setSaid("Removed");
    input.current?.focus();
  };
  const head = [
    picked.length ? `${picked.length} chosen` : "",
    left.length > shown.length
      ? `showing ${shown.length} of ${left.length}; type to find more`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="tf-combo">
      {picked.map((cid) => (
        <input key={cid} type="hidden" name="collectionIds" value={cid} />
      ))}
      <div className="tf-field">
        {picked.map((cid) => (
          <span key={cid} className="tf-chip">
            {titleOf(cid)}
            <button type="button" aria-label={`Remove ${titleOf(cid)}`} onClick={() => remove(cid)}>
              ×
            </button>
          </span>
        ))}
        <label className="sr-only" htmlFor={`${id}-q`}>
          Find a collection
        </label>
        <input
          ref={input}
          id={`${id}-q`}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && shown[active] ? `${id}-${shown[active].id}` : undefined}
          autoComplete="off"
          placeholder="Find a collection"
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 100)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((k) => Math.min(k + 1, shown.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((k) => Math.max(k - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const c = shown[active >= 0 ? active : 0];
              if (c && open) add(c.id);
            } else if (e.key === "Escape") setOpen(false);
            else if (e.key === "Backspace" && !query && picked.length)
              remove(picked[picked.length - 1]);
          }}
        />
      </div>
      {open && (
        <div className="tf-pop">
          <div className="tf-pop-head">
            <span>{head}</span>
            <button
              className="btn sm primary"
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                setSaid(`${picked.length} chosen`);
              }}
            >
              Done
            </button>
          </div>
          <div className="tf-list-pop" id={`${id}-list`} role="listbox" aria-label="Collections">
            {shown.length ? (
              shown.map((c, k) => (
                <div
                  key={c.id}
                  id={`${id}-${c.id}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={k === active}
                  className={k === active ? "on" : undefined}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    add(c.id);
                  }}
                >
                  {c.title}
                  <small>{links(c.links)}</small>
                </div>
              ))
            ) : (
              <p className="tf-none">
                {words ? "No collection matches." : "All your collections are chosen."}
              </p>
            )}
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
