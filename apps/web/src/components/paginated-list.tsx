"use client";

import type { Collection, HubPage } from "@ntumie/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { type ApiPath, type Failure, withCursor } from "../lib/http";
import { refreshInApp } from "../lib/navigation";
import { CollectionCard, HubCollectionRow, OwnedCollectionRow } from "./collection-card";
import { Retry } from "./feedback";

type Props = {
  path: ApiPath;
  nextCursor?: string | null;
  token?: string;
  publicHub?: { handle: string; preview?: boolean };
  /** The page's own query (a tab or tag) that its no-JavaScript links keep. */
  pageParams?: Record<string, string>;
  initial: Collection[];
  /** Cards (Discover), a hub's rows to visitors, or the owner's rows. */
  layout: "cards" | "hub" | "rows";
  /** Cards name each collection's hub except on that hub's own page. */
  showHub?: boolean;
};
export function PaginatedList(props: Props) {
  const [items, setItems] = useState<Collection[]>(props.initial);
  const [cursor, setCursor] = useState(props.nextCursor);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Failure>();
  const [announcement, setAnnouncement] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current?.abort();
    active.current = null;
    setItems(props.initial);
    setCursor(props.nextCursor);
    setPending(false);
    setError(undefined);
  }, [props.initial, props.nextCursor]);
  const continuation = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!restoreFocus.current) return;
    continuation.current?.querySelector<HTMLElement>("a,button")?.focus({ preventScroll: true });
    if (!pending) restoreFocus.current = false;
  }, [pending]);
  useEffect(() => {
    const stop = () => {
      active.current?.abort();
      active.current = null;
      setPending(false);
    };
    window.addEventListener("reader:suspend", stop);
    return () => {
      stop();
      window.removeEventListener("reader:suspend", stop);
    };
  }, []);
  const more = useCallback(async () => {
    if (!cursor || active.current) return;
    restoreFocus.current = continuation.current?.contains(document.activeElement) ?? false;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError(undefined);
    const result = await browserRead<Collection[] | HubPage>(
      withCursor(props.path, cursor),
      controller.signal,
      props.token,
    );
    if (controller.signal.aborted) return;
    active.current = null;
    setPending(false);
    if (!result.ok) {
      if ([401, 403, 404].includes(result.status)) {
        document.documentElement.dataset.revalidating = "true";
        refreshInApp();
        return;
      }
      setError(result);
      return;
    }
    const data = props.publicHub
      ? (result.data as HubPage).collections
      : (result.data as Collection[]);
    const seen = new Set(items.map((item) => item.id));
    const additions = data.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    setItems((current) => [...current, ...additions]);
    setCursor(result.meta?.nextCursor);
    setAnnouncement(`${additions.length} more collections loaded.`);
  }, [cursor, items, props.path, props.publicHub, props.token]);
  const viewParams = {
    ...props.pageParams,
    ...(props.token ? { s: props.token } : {}),
    ...(props.publicHub?.preview ? { view: "public" } : {}),
  };
  const fallback = `?${new URLSearchParams({ cursor: cursor ?? "", ...viewParams })}`;
  return (
    <>
      <ul
        className={
          props.layout === "cards"
            ? "collection-cards"
            : props.layout === "hub"
              ? "hlist"
              : "collection-rows"
        }
      >
        {items.map((item) =>
          props.layout === "cards" ? (
            <CollectionCard key={item.id} item={item} showHub={props.showHub} />
          ) : props.layout === "hub" ? (
            <HubCollectionRow key={item.id} item={item} />
          ) : (
            <OwnedCollectionRow key={item.id} item={item} />
          ),
        )}
      </ul>
      {!items.length && (
        <p className="empty">
          {props.publicHub ? "No public collections here yet." : "No public collections yet."}
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <div className="continuation" aria-busy={pending} ref={continuation}>
        {error && (
          <p role="status">
            {error.code === "invalid_cursor"
              ? "This list has changed. Reload to see the latest results."
              : "Couldn't load more. Your current results are still here."}
          </p>
        )}
        {error?.code === "invalid_cursor" ? (
          <a className="button" href={`?${new URLSearchParams(viewParams)}`}>
            Reload list
          </a>
        ) : error ? (
          <Retry seconds={error.retryAfter} action={() => more()} />
        ) : cursor || announcement ? (
          <a
            className="button"
            href={fallback}
            aria-disabled={pending || !cursor}
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              void more();
            }}
          >
            {pending ? "Loading…" : cursor ? "Show more collections" : "All collections loaded"}
          </a>
        ) : null}
      </div>
    </>
  );
}
