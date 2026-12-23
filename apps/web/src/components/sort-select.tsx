"use client";

import type { HubSort } from "@ntumie/types";
import { AppForm } from "./app-form";

// A hub's list order: Last updated or Name. Choosing one reloads the list in that order (without a
// script, its button does).
export function SortSelect({ path, value, q }: { path: string; value: HubSort; q?: string }) {
  return (
    <AppForm action={path} method="get" className="home-sort">
      {/* A new order keeps what Find narrowed the list to. */}
      {q && <input type="hidden" name="q" value={q} />}
      <label className="sr-only" htmlFor="home-sort">
        Sort
      </label>
      <select
        id="home-sort"
        name="sort"
        className="quiet-select"
        defaultValue={value}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
      >
        <option value="updated">Last updated</option>
        <option value="name">Name</option>
      </select>
      <noscript>
        <button className="btn quiet" type="submit">
          Sort
        </button>
      </noscript>
    </AppForm>
  );
}
