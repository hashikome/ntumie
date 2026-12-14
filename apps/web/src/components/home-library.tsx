"use client";

import type { HubSort, SavedCollection, SharedCollection } from "@ntumie/types";
import { useEffect, useState } from "react";
import { permalink } from "../lib/http";
import { plural } from "../lib/words";
import { AppForm } from "./app-form";
import { Icon } from "./icon";
import { Updated } from "./local-time";
import { NativeForm } from "./native-form";
import { SlashFocus } from "./slash-key";

type Props = { q: string; sort: HubSort; path: string } & (
  | { kind: "shared"; items: SharedCollection[] }
  | { kind: "saved"; items: SavedCollection[] }
);
type Row = { id: string; title: string; about: string; updated: string };

const titles = { shared: "Shared with me", saved: "Saved" } as const;
const empty = {
  shared: "Nothing is shared with you yet. When someone adds you to a collection, it shows here.",
  saved: "Nothing saved yet. Press Save on a collection to keep it here.",
} as const;

// Shared with me and Saved on Your home (prototype home.js library): Find narrows the list as you
// type and Sort orders it, Last updated or Name. Without a script the same form reloads the page.
export function HomeLibrary(props: Props) {
  const [q, setQ] = useState(props.q);
  const [sort, setSort] = useState(props.sort);
  // The address keeps what was found and the order, so a reload shows the same list.
  useEffect(() => {
    const url = new URL(window.location.href);
    for (const [key, value] of [
      ["q", q.trim()],
      ["sort", sort === "updated" ? "" : sort],
    ] as const)
      value ? url.searchParams.set(key, value) : url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", url);
  }, [q, sort]);
  const title = titles[props.kind];
  const row = (item: SharedCollection | SavedCollection): Row =>
    "available" in item && !item.available
      ? { id: item.id, title: item.title, about: "", updated: item.savedAt }
      : {
          id: item.id,
          title: item.title,
          about: (item as SharedCollection).description ?? "",
          updated: (item as SharedCollection).updatedAt,
        };
  const typed = q.trim().toLowerCase();
  const list = (props.items as (SharedCollection | SavedCollection)[])
    .filter((item) => {
      const r = row(item);
      return !typed || `${r.title} ${r.about}`.toLowerCase().includes(typed);
    })
    .sort((a, b) =>
      sort === "name"
        ? row(a).title.localeCompare(row(b).title)
        : row(b).updated.localeCompare(row(a).updated),
    );
  return (
    <>
      <AppForm action={props.path} method="get" className="home-tools">
        <div className="home-q">
          <Icon name="search" />
          <label className="sr-only" htmlFor="home-q">
            Find in {title}
          </label>
          <input
            id="home-q"
            name="q"
            type="search"
            placeholder={`Find in ${title}`}
            autoComplete="off"
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
          <kbd>/</kbd>
        </div>
        <SlashFocus target="#home-q" />
        <label className="sr-only" htmlFor="home-sort">
          Sort
        </label>
        <select
          id="home-sort"
          name="sort"
          className="quiet-select"
          value={sort}
          onChange={(event) => setSort(event.target.value === "name" ? "name" : "updated")}
        >
          <option value="updated">Last updated</option>
          <option value="name">Name</option>
        </select>
        <noscript>
          <button className="btn quiet" type="submit">
            Find
          </button>
        </noscript>
      </AppForm>
      {typed && (
        <p className="home-n" role="status">
          {list.length ? plural(list.length, "collection") : "Nothing matches."} matching “
          {q.trim()}”
        </p>
      )}
      {!props.items.length ? (
        <p className="home-empty">{empty[props.kind]}</p>
      ) : (
        <ul className={`hlist cols-${props.kind}`}>
          {props.kind === "shared"
            ? (list as SharedCollection[]).map((item) => (
                <li key={item.id} className="hrow">
                  <RowMain item={item} />
                  <div className="hrow-cols">
                    <span className="hpill">
                      <Icon name={item.shareRole === "contributor" ? "pencil" : "eye"} />
                      {item.shareRole === "contributor" ? "Contributor" : "Reader"}
                    </span>
                    <span className="hcell">{item.hub?.name}</span>
                    <span className="hcell muted">
                      <Updated at={item.updatedAt} />
                    </span>
                  </div>
                </li>
              ))
            : (list as SavedCollection[]).map((item) =>
                item.available ? (
                  <li key={item.id} className="hrow">
                    <RowMain item={item} />
                    <div className="hrow-cols">
                      <span className="hcell">{item.hub?.name}</span>
                      <span className="hcell muted">
                        <Updated at={item.updatedAt} />
                      </span>
                    </div>
                    <Unsave id={item.id} returnTo={props.path}>
                      <button
                        className="btn quiet icon hrow-x"
                        type="submit"
                        aria-label={`Remove ${item.title} from Saved`}
                        title="Remove from Saved"
                      >
                        <Icon name="x" />
                      </button>
                    </Unsave>
                  </li>
                ) : (
                  <li key={item.id} className="hrow gone">
                    <div className="hrow-main">
                      <span className="hrow-t">{item.title}</span>
                      <p className="hrow-d">
                        Currently unavailable · saved <Updated at={item.savedAt} />
                      </p>
                    </div>
                    <div className="hrow-cols" />
                    <Unsave id={item.id} returnTo={props.path}>
                      <button className="btn sm quiet" type="submit">
                        Remove
                      </button>
                    </Unsave>
                  </li>
                ),
              )}
        </ul>
      )}
    </>
  );
}

function RowMain({ item }: { item: SharedCollection | (SavedCollection & { available: true }) }) {
  return (
    <div className="hrow-main">
      <a className="hrow-t" href={permalink(item.id, item.linkKey)}>
        {item.title}
      </a>
      {item.description && <p className="hrow-d">{item.description}</p>}
    </div>
  );
}

function Unsave({
  id,
  returnTo,
  children,
}: {
  id: string;
  returnTo: string;
  children: React.ReactNode;
}) {
  return (
    <NativeForm action="/forms/collection-unsave" className="hrow-act">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {children}
    </NativeForm>
  );
}
