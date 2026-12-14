"use client";
import { type AuditKind, auditKinds } from "@ntumie/types";
import { useEffect, useRef, useState } from "react";
import { type AuditRange, auditRanges } from "../lib/audit-ranges";
import { AppForm } from "./app-form";
import { AuditDates } from "./audit-dates";
import { useTimeZone } from "./time-zone";

/**
 * The Audit log's filters (prototype manage.js auditLog): Search, Kind (the kinds this reader's log
 * can hold) and When, with two dates for Custom. A choice applies at once; Search applies on Enter.
 * The form posts to /forms/manage-search, which resolves days in the reader's time zone, so it works
 * without a script (with Apply).
 */
export function AuditFilters({
  q,
  kind,
  kinds,
  range,
  from,
  to,
  failed,
}: {
  q: string;
  kind: string;
  kinds: AuditKind[];
  range: AuditRange;
  from?: string;
  to?: string;
  failed: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const { timeZone, ready } = useTimeZone();
  const [when, setWhen] = useState<AuditRange>(range);
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  useEffect(() => setWhen(range), [range]);
  const apply = () => form.current?.requestSubmit();
  return (
    <>
      <AppForm
        ref={form}
        key={`${q}&${kind}&${range}&${from}&${to}`}
        method="post"
        action="/forms/manage-search"
        className="mg-filters"
      >
        <input type="hidden" name="page" value="audit" />
        <input type="hidden" name="zone" value={ready ? (timeZone ?? "") : ""} />
        <label className="sr-only" htmlFor="au-q">
          Search
        </label>
        <input
          id="au-q"
          type="search"
          name="q"
          placeholder="Search"
          defaultValue={q}
          maxLength={200}
          autoComplete="off"
        />
        <label className="sr-only" htmlFor="au-kind">
          Kind
        </label>
        <select id="au-kind" name="kind" defaultValue={kind} onChange={() => enhanced && apply()}>
          <option value="">All actions</option>
          {kinds.map((key) => (
            <option key={key} value={key}>
              {auditKinds[key].label}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="au-range">
          When
        </label>
        <select
          id="au-range"
          name="range"
          value={when}
          onChange={(event) => {
            const value = event.target.value as AuditRange;
            setWhen(value);
            // Custom waits for its two dates.
            if (enhanced && value !== "custom") setTimeout(apply);
          }}
        >
          {auditRanges.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        {when === "custom" && (
          <AuditDates from={from} to={to} onChange={() => enhanced && setTimeout(apply)} />
        )}
        <noscript>
          <button type="submit" className="btn">
            Apply
          </button>
        </noscript>
      </AppForm>
      {failed && (
        <p role="alert">
          Couldn't apply these filters. Check the search text and date range, then try again.
        </p>
      )}
    </>
  );
}
