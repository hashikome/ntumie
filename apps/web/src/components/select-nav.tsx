"use client";
import { useEffect, useState } from "react";
import { navigateInApp } from "../lib/navigation";

/**
 * A filter's select that opens its choice's address at once (Manage's collection selects). It is a
 * GET form underneath, so without a script it is chosen and sent with Show.
 */
export function SelectNav({
  id,
  label,
  name,
  value,
  options,
  action,
  hidden = {},
}: {
  id: string;
  label: string;
  name: string;
  value: string;
  options: [string, string][];
  action: string;
  hidden?: Record<string, string>;
}) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  return (
    <form action={action} method="get" className="mg-select">
      {Object.entries(hidden).map(([key, v]) => (
        <input key={key} type="hidden" name={key} value={v} />
      ))}
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={value}
        key={value}
        onChange={(event) => {
          if (!enhanced) return;
          const query = new URLSearchParams(hidden);
          if (event.target.value) query.set(name, event.target.value);
          navigateInApp(`${action}${query.size ? `?${query}` : ""}`);
        }}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <noscript>
        <button className="btn" type="submit">
          Show
        </button>
      </noscript>
    </form>
  );
}
