"use client";
import {
  type CollectionSearchHit,
  type DiscoverSearchResult,
  maxSearchLength,
  type PopularTag,
} from "@ntumie/types";
import { useRouter } from "next/navigation";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { permalink } from "../lib/http";
import { plural } from "../lib/words";
import { Marked } from "./collection-card";
import { Icon } from "./icon";

type Option = { href: string; title: ReactNode; sub?: ReactNode; all?: boolean };

// Why a collection matched, under its title: its hub when the title says it; the tag; the
// description; or the link inside it.
function why({ collection, highlight, why }: CollectionSearchHit): ReactNode {
  const hub = collection.hub?.name ?? "";
  if (why.kind === "tag")
    return (
      <>
        Tagged <mark>{why.tag}</mark> · {hub}
      </>
    );
  if (why.kind === "description" && highlight.description)
    return <Marked text={highlight.description} />;
  if (why.kind === "link")
    return (
      <>
        Has <Marked text={why.title} /> · {hub}
      </>
    );
  return hub;
}

/**
 * Discover's search, in the bar (prototype discover.js, as YouTube's): suggestions as you type, the
 * hubs then the collections that match, why each matched, and "See all results". Enter with nothing
 * highlighted opens the results page; without a script the field is a plain GET form to it. Emptying
 * the field on the results page goes back to Discover, the focus kept.
 */
export function DiscoverField({ q }: { q: string }) {
  const router = useRouter();
  const list = useId();
  const [text, setText] = useState(q);
  const [found, setFound] = useState<DiscoverSearchResult | null>(null);
  const [tags, setTags] = useState<PopularTag[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => {
    const words = text.trim();
    setFailed(false);
    setActive(-1);
    if (!words || words === q) return setFound(null);
    const controller = new AbortController();
    // Waits for a pause in typing, and a newer search replaces this one.
    const wait = setTimeout(async () => {
      const read = await browserRead<DiscoverSearchResult>(
        `/api/v1/discover/search?${new URLSearchParams({ q: words, limit: "5" })}`,
        controller.signal,
      ).catch(() => null);
      if (controller.signal.aborted) return;
      // Punctuation alone is not a search.
      if (!read?.ok && read?.status !== 400) return setFailed(true);
      const result = read.ok
        ? read.data
        : { query: words, hubs: [], hubTotal: 0, collections: [], collectionTotal: 0 };
      setFound(result);
      setOpen(true);
      if (!result.hubTotal && !result.collectionTotal && !tags.length) {
        const popular = await browserRead<PopularTag[]>(
          "/api/v1/discover/tags?limit=6",
          controller.signal,
        ).catch(() => null);
        if (popular?.ok && !controller.signal.aborted) setTags(popular.data);
      }
    }, 200);
    return () => {
      clearTimeout(wait);
      controller.abort();
    };
  }, [text, q, tags.length]);
  const results = (words: string) => `/discover?${new URLSearchParams({ q: words })}`;
  const options: Option[] = found
    ? [
        ...found.hubs.slice(0, 3).map((hub) => ({
          href: `/h/${hub.id}`,
          title: hub.name,
          sub: `@${hub.handle} · ${plural(hub.subscriberCount, "subscriber")}`,
        })),
        ...found.collections.slice(0, 5).map((hit) => ({
          href: permalink(hit.collection.id),
          title: hit.highlight.title ? <Marked text={hit.highlight.title} /> : hit.collection.title,
          sub: why(hit),
        })),
        ...(found.hubTotal || found.collectionTotal
          ? [
              {
                href: results(text.trim()),
                title: `See all results for “${text.trim()}”`,
                all: true,
              },
            ]
          : []),
      ]
    : [];
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    // With the list open, Escape closes it and keeps the words (a search field would clear them).
    if (event.key === "Escape" && open && found) {
      event.preventDefault();
      return setOpen(false);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((at) => Math.max(-1, Math.min(options.length - 1, at + step)));
    } else if (event.key === "Enter" && open && active >= 0 && options[active]) {
      event.preventDefault();
      router.push(options[active].href);
    }
  };
  const hubCount = Math.min(found?.hubs.length ?? 0, 3);
  const option = (row: Option, index: number) => (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search field handles the keys (combobox).
    <div
      key={row.href}
      id={`${list}-${index}`}
      role="option"
      aria-selected={index === active}
      tabIndex={-1}
      className={row.all ? "r-all" : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => router.push(row.href)}
    >
      <span className="r-t">{row.title}</span>
      {row.sub && <small>{row.sub}</small>}
    </div>
  );
  return (
    <search className="bar-search d-searchbox">
      <form className="field bar-q" action="/discover" method="get">
        <Icon name="search" />
        <input
          type="search"
          name="q"
          role="combobox"
          aria-label="Search collections and hubs"
          aria-expanded={open && Boolean(found)}
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${list}-${active}` : undefined}
          autoComplete="off"
          placeholder="Search"
          maxLength={maxSearchLength}
          value={text}
          onChange={(event) => {
            const typed = event.target.value;
            setText(typed);
            // Emptied on a results page: back to Discover, still typing.
            if (!typed.trim() && q) router.push("/discover");
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={keys}
        />
        <kbd>/</kbd>
      </form>
      <div className="results card pop" id={list} role="listbox" hidden={!open || !found}>
        {failed ? (
          <p className="empty" role="status">
            Search isn't available right now. Try again.
          </p>
        ) : found && options.length ? (
          <>
            <p className="r-count" role="status">
              {plural(found.hubTotal + found.collectionTotal, "result")} on Discover
            </p>
            {hubCount > 0 && (
              <div className="r-group" role="presentation">
                Hubs
              </div>
            )}
            {options.slice(0, hubCount).map((row, index) => option(row, index))}
            {found.collections.length > 0 && (
              <div className="r-group" role="presentation">
                Collections
              </div>
            )}
            {options.slice(hubCount).map((row, index) => option(row, index + hubCount))}
          </>
        ) : (
          found && (
            <div className="empty" role="status">
              <p>Nothing on Discover matches “{text.trim()}”.</p>
              {tags.length > 0 && (
                <p className="dc-tags">
                  {tags.map(({ name }) => (
                    <a
                      className="tag"
                      key={name}
                      href={`/discover?${new URLSearchParams({ tag: name })}`}
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      {name}
                    </a>
                  ))}
                </p>
              )}
            </div>
          )
        )}
      </div>
    </search>
  );
}
