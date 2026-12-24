"use client";
import { type HubSearchResult, maxSearchLength } from "@ntumie/types";
import { useRouter } from "next/navigation";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { browserRead } from "../lib/browser-api";
import { plural } from "../lib/words";
import { Marked } from "./collection-card";
import { Icon } from "./icon";
import { isSlash } from "./slash-key";

type Option = { href: string; title: ReactNode; sub: ReactNode };

/** A result's line: its parts, " · " between those present. */
const dotted = (parts: ReactNode[]) =>
  parts
    .filter(Boolean)
    // biome-ignore lint/suspicious/noArrayIndexKey: A fixed list of parts, in order.
    .map((part, i) => <Fragment key={i}>{i ? <> · {part}</> : part}</Fragment>);

/**
 * Search this hub, in the collection's side list (prototype searchField): results as you type in a
 * list under the field, a count, then Collections, Sections and Links with the matched words marked;
 * the arrow keys walk them and Enter opens the chosen one, or the first. "/" focuses it. When nothing
 * matches, the same words can be tried on Discover.
 */
export function HubSearch({ hubId, hubName }: { hubId: string; hubName: string }) {
  const router = useRouter();
  const list = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState<HubSearchResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => {
    const focus = (event: globalThis.KeyboardEvent) => {
      if (!isSlash(event) || input.current?.offsetParent === null) return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, []);
  useEffect(() => {
    const q = text.trim();
    setFailed(false);
    setActive(-1);
    if (!q) return setFound(null);
    const controller = new AbortController();
    // Waits for a pause in typing, and a newer search replaces this one.
    const wait = setTimeout(async () => {
      const read = await browserRead<HubSearchResult>(
        `/api/v1/hubs/${encodeURIComponent(hubId)}/search?${new URLSearchParams({ q })}`,
        controller.signal,
      ).catch(() => null);
      if (controller.signal.aborted) return;
      // Punctuation alone is not a search.
      if (!read?.ok && read?.status !== 400) return setFailed(true);
      setFound(read.ok ? read.data : { query: q, collections: [], sections: [], links: [] });
      setOpen(true);
    }, 200);
    return () => {
      clearTimeout(wait);
      controller.abort();
    };
  }, [text, hubId]);
  const groups: [string, Option[]][] = found
    ? [
        [
          "Collections",
          found.collections.map((collection) => ({
            href: `/c/${collection.id}`,
            title: <Marked text={collection.title} />,
            sub: collection.description && <Marked text={collection.description} />,
          })),
        ],
        [
          "Sections",
          found.sections.map((section) => ({
            href: `/c/${section.collectionId}#section-${section.id}`,
            title: <Marked text={section.title || "Untitled section"} />,
            sub: `${section.why.kind === "title" ? "" : "In its description · "}In ${section.collectionTitle}`,
          })),
        ],
        [
          "Links",
          found.links.map((link) => ({
            href: `/c/${link.collectionId}#item-${link.id}`,
            title: <Marked text={link.title} />,
            // Why it matched when the words aren't in its title or site (prototype).
            sub: dotted([
              link.site && <Marked text={link.site} />,
              link.why.kind === "tag" && (
                <>
                  Tagged <Marked text={link.why.tag} />
                </>
              ),
              link.why.kind === "note" && "In its note",
              link.why.kind === "description" && "In its description",
              `In ${link.collectionTitle}`,
            ]),
          })),
        ],
      ]
    : [];
  const options = groups.flatMap(([, rows]) => rows);
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" && open && found) {
      event.preventDefault();
      return setOpen(false);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((at) =>
        at < 0
          ? step > 0
            ? 0
            : options.length - 1
          : (at + step + options.length) % Math.max(1, options.length),
      );
    } else if (event.key === "Enter" && open && options.length) {
      // Nothing looks chosen until the arrow keys move; Enter alone opens the first result.
      event.preventDefault();
      router.push(options[Math.max(active, 0)].href);
    }
  };
  let index = 0;
  const option = (row: Option) => {
    const at = index++;
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: the search field handles the keys (combobox).
      <div
        key={row.href}
        id={`${list}-${at}`}
        role="option"
        aria-selected={at === active}
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => router.push(row.href)}
      >
        <span className="r-t">{row.title}</span>
        {row.sub && <small>{row.sub}</small>}
      </div>
    );
  };
  return (
    <search className="menu-search">
      <label className="bar-q">
        <Icon name="search" />
        <span className="sr-only">Search {hubName}</span>
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={open && Boolean(found)}
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${list}-${active}` : undefined}
          autoComplete="off"
          placeholder="Search this hub"
          maxLength={maxSearchLength}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={keys}
        />
        <kbd>/</kbd>
      </label>
      <div
        className="results card pop"
        id={list}
        role="listbox"
        hidden={!open || !(found || failed)}
      >
        {failed ? (
          <p className="empty" role="status">
            Search isn't available right now. Try again.
          </p>
        ) : options.length ? (
          <>
            <p className="r-count" role="status">
              {plural(options.length, "result")} in {hubName}
            </p>
            {groups.map(
              ([label, rows]) =>
                rows.length > 0 && (
                  <div key={label} role="presentation">
                    <div className="r-group" role="presentation">
                      {label}
                    </div>
                    {rows.map(option)}
                  </div>
                ),
            )}
          </>
        ) : (
          found && (
            <div className="empty" role="status">
              <p>
                Nothing in {hubName} matches “{found.query}”.
              </p>
              <a
                className="btn pill sm"
                href={`/discover?${new URLSearchParams({ q: found.query })}`}
                onMouseDown={(event) => event.preventDefault()}
              >
                Search Discover
              </a>
            </div>
          )
        )}
      </div>
    </search>
  );
}
