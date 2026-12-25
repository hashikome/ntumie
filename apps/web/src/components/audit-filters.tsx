"use client";
import { type AuditKind, auditKinds } from "@ntumie/types";
import { useEffect, useRef, useState } from "react";
import { type AuditRange, auditRanges } from "../lib/audit-ranges";
import { AppForm } from "./app-form";
import { AuditDates } from "./audit-dates";
import { Field } from "./people-list";
import { useTimeZone } from "./time-zone";

/**
 * The Audit log's filters (prototype manage.js auditLog), the shared labelled filter row: Search, Kind
 * (the kinds this reader's log can hold) and When, with Custom's two dates on a row of their own, and
 * Clear filters once any is set. A choice applies at once; Search applies on Enter.
 * The form posts to /forms/manage-search, which resolves days in the reader's time zone.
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
      <search className="pf-wrap" aria-label="Filter the list">
        <AppForm
          ref={form}
          key={`${q}&${kind}&${range}&${from}&${to}`}
          method="post"
          action="/forms/manage-search"
          className="mg-filters pf pf-n2"
        >
          <input type="hidden" name="page" value="audit" />
          <input type="hidden" name="zone" value={ready ? (timeZone ?? "") : ""} />
          <Field className="pf-field pf-q" label="Search">
            {(id) => (
              <input
                id={id}
                type="search"
                name="q"
                placeholder="Name, action or reason"
                defaultValue={q}
                maxLength={200}
                autoComplete="off"
                spellCheck={false}
              />
            )}
          </Field>
          <Field className="pf-field" label="Kind">
            {(id) => (
              <select id={id} name="kind" defaultValue={kind} onChange={() => enhanced && apply()}>
                <option value="">All actions</option>
                {kinds.map((key) => (
                  <option key={key} value={key}>
                    {auditKinds[key].label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field className="pf-field" label="When">
            {(id) => (
              <select
                id={id}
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
            )}
          </Field>
          {when === "custom" && (
            <AuditDates from={from} to={to} onChange={() => enhanced && setTimeout(apply)} />
          )}
          {Boolean(q || kind || range !== "all") && (
            <a className="linkish pf-clear" href="/manage/audit">
              Clear filters
            </a>
          )}
        </AppForm>
      </search>
      {failed && (
        <p role="alert">
          Couldn't apply these filters. Check the search text and date range, then try again.
        </p>
      )}
    </>
  );
}
