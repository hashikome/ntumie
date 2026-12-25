"use client";
import type { InvitationState } from "@ntumie/types";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import type { ListFilters } from "../lib/list-filters";
import { AppForm } from "./app-form";
import { ConfirmPopup } from "./confirm-popup";
import type { Confirmed } from "./confirm-step";
import { Icon } from "./icon";
import { LocalTime } from "./local-time";

/*
 * The pieces every list of people in Manage is made of (prototype filterBar, personRow, inviteList,
 * roleField): a filter row, rows that open (one at a time) into two columns of facts then the
 * actions, the invitations under them, and Change role as a dialog of choices.
 */

/**
 * A list's filters, kept in the page's address so a reload or a shared link keeps them. The page
 * reads them first (`initial`), so the list is filtered without a script too.
 */
export function useListFilters(initial: ListFilters) {
  const [values, setValues] = useState(initial);
  const write = (next: ListFilters) => {
    setValues(next);
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(next))
      value ? url.searchParams.set(key, value) : url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", url);
  };
  const filtered = Object.values(values).some(Boolean);
  const words = values.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return {
    values,
    filtered,
    set: (name: string, value: string) => write({ ...values, [name]: value }),
    clear: () => write(Object.fromEntries(Object.keys(values).map((k) => [k, ""])) as ListFilters),
    /** Every word of the search is in one of these. */
    matches: (...texts: string[]) => {
      const text = texts.join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    },
  };
}

export type FilterSelect = {
  name: string;
  label: string;
  options: [value: string, label: string][];
};

/**
 * The filter row above a list: a labelled search, then a labelled select per filter; Clear filters
 * once one is set. Without a script it is a form sent to the page's own address.
 */
export function FilterBar({
  placeholder,
  selects,
  filters,
}: {
  placeholder: string;
  selects: FilterSelect[];
  filters: ReturnType<typeof useListFilters>;
}) {
  return (
    <search className="pf-wrap" aria-label="Filter the list">
      <form
        className={`mg-filters pf pf-n${selects.length}`}
        method="get"
        onSubmit={(event) => event.preventDefault()}
      >
        <Field className="pf-field pf-q" label="Search">
          {(id) => (
            <input
              id={id}
              type="search"
              name="q"
              placeholder={placeholder}
              value={filters.values.q}
              onChange={(event) => filters.set("q", event.target.value)}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
            />
          )}
        </Field>
        {selects.map((s) => (
          <Field key={s.name} className="pf-field" label={s.label}>
            {(id) => (
              <select
                id={id}
                name={s.name}
                value={filters.values[s.name] ?? ""}
                onChange={(event) => filters.set(s.name, event.target.value)}
              >
                {s.options.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ))}
        {filters.filtered && (
          <button className="linkish pf-clear" type="button" onClick={filters.clear}>
            Clear filters
          </button>
        )}
      </form>
    </search>
  );
}

/** An empty result: no one matches. The filter row above it has Clear filters, so it isn't repeated. */
export function NoMatch() {
  return (
    <section className="card mg-card">
      <p className="set-hint pf-none">No one matches these filters.</p>
    </section>
  );
}

/** "4 people · 1 invitation", or "1 of 4 people · 1 invitation" while filtered. */
export function countLine(
  people: { shown: number; total: number },
  invitations: { shown: number; total: number },
  filtered: boolean,
) {
  const of = (part: { shown: number; total: number }) =>
    filtered && part.shown !== part.total ? `${part.shown} of ${part.total}` : `${part.total}`;
  const head = `${of(people)} ${people.total === 1 ? "person" : "people"}`;
  return invitations.total
    ? `${head} · ${of(invitations)} invitation${invitations.total === 1 ? "" : "s"}`
    : head;
}

/**
 * A row that opens in place (one open at a time in its list, by `group`): the face, the name in
 * bold and one quiet line, any mark at the right, then the chevron. Opened: its facts in two
 * columns, then its actions flat under both.
 */
export function OpenRow({
  group,
  label,
  face,
  name,
  line,
  end,
  children,
  actions,
}: {
  group: string;
  /** Who or what the row is, with its state, for screen readers. */
  label: string;
  face: ReactNode;
  name: ReactNode;
  line: ReactNode;
  end?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li>
      <details className="au-row" name={group}>
        <summary className="au-line op-line" aria-label={label}>
          {face}
          <span className="op-who">
            <b>{name}</b>
            <span />
            <small>{line}</small>
          </span>
          <span className="op-end">
            {end}
            <span className="au-chev" aria-hidden="true">
              <Icon name="down" />
            </span>
          </span>
        </summary>
        <div className="au-exp">
          <div className="au-cols">{children}</div>
          {actions && <div className="au-acts or-acts">{actions}</div>}
        </div>
      </details>
    </li>
  );
}

/** One column of an opened row: a plain heading over label-beside-value facts. */
export function Facts({
  title,
  items,
}: {
  title?: string;
  items: (false | "" | null | undefined | [term: string, value: ReactNode])[];
}) {
  return (
    <div>
      <section className="au-sec">
        {title && <h3>{title}</h3>}
        <dl className="au-dl">
          {items
            .filter((item): item is [string, ReactNode] => Boolean(item))
            .map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
      </section>
    </div>
  );
}

export interface InvitationRow {
  id: string;
  email: string;
  /** The role's name, and what it does. */
  role: string;
  does: string;
  sentAt: string;
  expiresAt: string;
  state: InvitationState;
  revokedAt: string | null;
  actions?: ReactNode;
}

/**
 * The invitations under a list of people, under "Invitations": the email, the role under it, and at
 * the right "Expires {date}", or in red "Expired {date}" or "Revoked {date}". Accepted ones are
 * gone; expired and revoked ones stay 30 days (the API decides which are listed).
 */
export function InvitationList({ rows }: { rows: InvitationRow[] }) {
  if (!rows.length) return null;
  const when = (r: InvitationRow) => (
    <>
      {r.state === "revoked" ? "Revoked" : r.state === "expired" ? "Expired" : "Expires"}{" "}
      <LocalTime
        at={r.state === "revoked" && r.revokedAt ? r.revokedAt : r.expiresAt}
        variant="day"
      />
    </>
  );
  return (
    <>
      <h2 className="inv-h" id="inv-h">
        Invitations
      </h2>
      <ul className="au-list op-list inv-list" aria-labelledby="inv-h">
        {rows.map((r) => {
          const gone = r.state !== "waiting";
          return (
            <OpenRow
              key={r.id}
              group="invitations"
              label={`${r.email}, ${r.role}, ${r.state}`}
              face={
                <span className="avatar guest" aria-hidden="true">
                  {r.email.charAt(0).toUpperCase()}
                </span>
              }
              name={r.email}
              line={
                <>
                  {r.role}
                  <span className={gone ? "inv-when gone" : "inv-when"}> · {when(r)}</span>
                </>
              }
              end={
                <span className={`mg-pill inv-pill${gone ? " op-suspended" : ""}`}>{when(r)}</span>
              }
              actions={r.actions}
            >
              <Facts
                items={[
                  ["Role", `${r.role}: ${r.does}`],
                  ["Sent", <LocalTime key="s" at={r.sentAt} variant="day" />],
                  [
                    r.state === "expired" ? "Expired" : "Expires",
                    <LocalTime key="e" at={r.expiresAt} variant="day" />,
                  ],
                  r.state === "revoked" &&
                    r.revokedAt && [
                      "Revoked",
                      <LocalTime key="r" at={r.revokedAt} variant="day" />,
                    ],
                ]}
              />
            </OpenRow>
          );
        })}
      </ul>
    </>
  );
}

export type RoleChoice = { value: string; label: string; does: string };

/**
 * Change role (prototype roleField): a dialog listing the roles as choices, each with what it does,
 * the current one chosen; it takes effect at once, after Confirm it's you where the action asks it.
 */
export function ChangeRole({
  id,
  name,
  current,
  choices,
  action,
  fields,
  onSubmit,
}: {
  id: string;
  name: string;
  current: string;
  choices: RoleChoice[];
  action: string;
  fields: Record<string, string>;
  onSubmit: (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => void;
}) {
  return (
    <ConfirmPopup
      id={id}
      opener="Change role"
      openerClass="btn sm"
      action={action}
      question={`Change ${name}'s role`}
      text="It takes effect straight away."
      verb="Change role"
      fields={fields}
      focus="input[name=role]:checked"
      onSubmit={onSubmit}
    >
      <fieldset className="tf-radios">
        <legend>Role</legend>
        {choices.map((c) => (
          <label key={c.value}>
            <input type="radio" name="role" value={c.value} defaultChecked={c.value === current} />
            <span>
              <b>{c.label}</b>
              <small>{c.does}</small>
            </span>
          </label>
        ))}
      </fieldset>
    </ConfirmPopup>
  );
}

/**
 * The same filter row for a list the server filters (Accounts, Comments, Collections, Hubs, Holds,
 * Reports): a form sent to `action` (posted where the search is sealed, otherwise the page's own
 * address), a choice applying at once and the search on Enter; Clear filters goes back to `clearHref`.
 */
export function SentFilterBar({
  action,
  method = "post",
  hidden = {},
  placeholder,
  maxLength = 200,
  q,
  selects,
  values,
  clearHref,
}: {
  action: string;
  method?: "get" | "post";
  hidden?: Record<string, string>;
  placeholder: string;
  /** As long as the page reads its search: an email (254) or a pasted link (2048) needs more. */
  maxLength?: number;
  q: string;
  selects: FilterSelect[];
  values: Record<string, string>;
  clearHref: string;
}) {
  const filtered = Boolean(q || Object.values(values).some(Boolean));
  return (
    <search className="pf-wrap" aria-label="Filter the list">
      <AppForm
        method={method}
        action={action}
        data-drop-empty={method === "get" ? "" : undefined}
        className={`mg-filters pf pf-n${selects.length}`}
        key={`${q}&${Object.values(values).join("&")}`}
      >
        {Object.entries(hidden).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <Field className="pf-field pf-q" label="Search">
          {(id) => (
            <input
              id={id}
              type="search"
              name="q"
              defaultValue={q}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
              maxLength={maxLength}
            />
          )}
        </Field>
        {selects.map((s) => (
          <Field key={s.name} className="pf-field" label={s.label}>
            {(id) => (
              <select
                id={id}
                name={s.name}
                defaultValue={values[s.name] ?? ""}
                onChange={(event) => event.currentTarget.form?.requestSubmit()}
              >
                {s.options.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ))}
        {filtered && (
          <a className="linkish pf-clear" href={clearHref}>
            Clear filters
          </a>
        )}
      </AppForm>
    </search>
  );
}

/**
 * A filter's field: its caption as a label beside the control, never around it, so the control is
 * named by the caption alone ("Kind", not "Kind All actions").
 */
export function Field({
  label,
  className = "pf-field",
  children,
}: {
  label: ReactNode;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}
