"use client";
import { useId } from "react";

/**
 * Discover's Order, at the end of the topic row (prototype discover.js): a GET form, so it works
 * without a script (its button shows only then); with one, choosing reorders at once.
 */
export function OrderSelect({
  name,
  value,
  options,
  keep = {},
}: {
  /** The address's parameter it sets. */
  name: string;
  value: string;
  options: Array<[string, string]>;
  /** The rest of the address it keeps. */
  keep?: Record<string, string>;
}) {
  const id = useId();
  return (
    <form className="d-sort" action="/discover" method="get">
      {Object.entries(keep).map(([key, kept]) => (
        <input key={key} type="hidden" name={key} value={kept} />
      ))}
      <label className="sr-only" htmlFor={id}>
        Order
      </label>
      <select
        id={id}
        name={name}
        className="quiet-select"
        defaultValue={value}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
      >
        {options.map(([option, label]) => (
          <option key={option} value={option}>
            {label}
          </option>
        ))}
      </select>
      <noscript>
        <button className="btn sm" type="submit">
          Show
        </button>
      </noscript>
    </form>
  );
}
