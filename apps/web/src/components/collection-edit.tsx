"use client";
import {
  type Collection,
  type CollectionOutline,
  maxDescriptionLength,
  maxNoteLength,
  type Resource,
} from "@ntumie/types";
import { Fragment, type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { type ApiPath, permalink, type Result, submitForm } from "../lib/http";
import {
  groupBySection,
  isLink,
  matcher,
  type ReaderView,
  readerHref,
  siteOf,
  tagCounts,
} from "../lib/reader-view";
import { captureUrl, withScheme } from "../lib/validation";
import { plural } from "../lib/words";
import { EditLine, placeEnd } from "./collection-edit-line";
import { TagField } from "./collection-edit-tags";
import { Icon, type IconName } from "./icon";
import { linkProblem } from "./link-field";
import { Updated } from "./local-time";
import { Toast } from "./toast";

// Editing in place (prototype dDoc in Editing, the D handlers): every line has a kind and its kind
// decides its format: the collection's title and description, a section's title and description, a
// link (pasted; its title, site and description come from the page), a note under a link (280), its
// tags (/tag). "/" on an empty line lists the kinds that fit there; a + beside a line opens one below
// it; a handle drags the line or opens Move up, Move down and Remove; Alt+↑/↓ moves it. A link moves
// with its note, a section with its links. Every change saves on its own; nothing says so while all
// is well, and a failure says so with Retry.

type Status = { message: string; retry?: () => void } | null;
// Where the empty line sits: after an item (a link, or a section's heading for its top), at the top
// of the links before the first section (null), or at the end.
type At = string | null | "end";
type Slash = { options: SlashKind[]; index: number };
type SlashKind = "link" | "section" | "description" | "note" | "tag";
const draftId = "draft-section";
const SLASH: Record<SlashKind, [IconName, string, string]> = {
  link: ["link", "Link", "Paste an address; the page gives its title"],
  section: ["hash", "Section", "Groups the links below it"],
  description: ["list", "Section description", "What the section is for"],
  note: ["pencil", "Note", "Why the link above is here"],
  tag: ["tag", "Tag", "A label on the link above"],
};
const linePlaceholder = "Type / for a link, section, note or tag, or paste a link";
const looksLikeLink = (text: string) =>
  /^\s*(https?:\/\/|www\.)\S+\s*$/i.test(text) || /^\s*[\w-]+(\.[\w-]+)+\/\S*\s*$/.test(text);

async function readItems(id: string): Promise<Resource[] | null> {
  const items: Resource[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const result = await browserRead<Resource[]>(
      `/api/v1/collections/${id}/resources?${new URLSearchParams({ limit: "100", ...(cursor ? { cursor } : {}) })}` as ApiPath,
      AbortSignal.timeout(10000),
    );
    if (!result.ok) return null;
    items.push(...result.data);
    cursor = result.meta?.nextCursor ?? undefined;
    if (!cursor) break;
  }
  return items;
}

export function CollectionEdit({
  collection,
  outline,
  items: initialItems,
  view,
  origin,
  naming,
}: {
  collection: Collection;
  outline: CollectionOutline;
  items: Resource[];
  view: ReaderView;
  origin: string;
  /** A collection just started from Save a link: its dated name is selected to replace. */
  naming: boolean;
}) {
  const { id } = collection;
  const [items, setItems] = useState(initialItems);
  const [details, setDetails] = useState({
    title: collection.title,
    description: collection.description ?? "",
    version: collection.version,
  });
  const [sel, setSel] = useState<string | null>(null);
  const [line, setLine] = useState<{ at: At; mode?: "link"; key: number }>({ at: "end", key: 0 });
  const [slash, setSlash] = useState<Slash | null>(null);
  const [draftAt, setDraftAt] = useState<At | undefined>(undefined);
  const [openNotes, setOpenNotes] = useState<Set<string>>(new Set());
  const [openAbout, setOpenAbout] = useState<string | null>(null);
  const [tagFor, setTagFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; over?: string } | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [toast, setToast] = useState<{ message: string; key: number } | null>(null);
  const [focusNext, setFocusNext] = useState<string | null>(null);
  // The refs are what the queue reads: they change with each answer, before React draws it.
  const itemsRef = useRef(items);
  const detailsRef = useRef(details);
  const commitItems = useCallback((next: Resource[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);
  const commitDetails = useCallback((next: typeof details) => {
    detailsRef.current = next;
    setDetails(next);
  }, []);
  // A change made outside the editor (General access in Manage access) refreshes the page and moves
  // the collection's version on; the editor takes it up when its own title and description are as
  // the server has them, so its next save isn't refused. A change to them is someone else's: the
  // next save is refused and the editor reloads, as for any other change.
  useEffect(() => {
    const now = detailsRef.current;
    if (
      collection.version > now.version &&
      collection.title === now.title &&
      (collection.description ?? "") === now.description
    )
      commitDetails({ ...now, version: collection.version });
  }, [collection.version, collection.title, collection.description, commitDetails]);
  const queue = useRef(Promise.resolve());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const pending = useRef(new Map<string, () => Promise<void>>());
  const lineRef = useRef<HTMLDivElement>(null);

  const say = useCallback((message: string) => setToast({ message, key: Date.now() }), []);

  const reload = useCallback(async () => {
    const fresh = await readItems(id);
    if (fresh) commitItems(fresh);
    return Boolean(fresh);
  }, [id, commitItems]);
  // After a refused stale write: the collection's own line too, with its current version.
  const reloadDetails = useCallback(async () => {
    const fresh = await browserRead<Collection>(
      `/api/v1/collections/${id}` as ApiPath,
      AbortSignal.timeout(10000),
    );
    if (fresh.ok)
      commitDetails({
        title: fresh.data.title,
        description: fresh.data.description ?? "",
        version: fresh.data.version,
      });
  }, [id, commitDetails]);

  // One change at a time, in order; each body is made when its turn comes, so it carries the
  // versions the change before it left.
  type Body = Record<string, string | string[] | undefined>;
  const send = useCallback(
    <T,>(body: Body | (() => Body), done: (data: T) => void | Promise<void>) => {
      const task = async (): Promise<void> => {
        const form = new URLSearchParams({ id });
        for (const [key, value] of Object.entries(typeof body === "function" ? body() : body))
          if (Array.isArray(value)) for (const v of value) form.append(key, v);
          else if (value !== undefined) form.set(key, value);
        const result: Result<T> = await submitForm<T>("/forms/collection-edit", form);
        if (result.ok) {
          setStatus(null);
          await done(result.data);
          return;
        }
        if (result.status === 401) {
          window.location.assign(
            `/sign-in?${new URLSearchParams({ returnTo: readerHref(id, view) })}`,
          );
          return;
        }
        if (result.code === "version_conflict") {
          await Promise.all([reload(), reloadDetails()]);
          setStatus({ message: "Someone else changed this collection. It has been reloaded." });
          return;
        }
        if (result.code === "duplicate_resource")
          return say("That link is already in this collection.");
        if (result.code === "validation_failed" || result.code === "bad_request")
          return say("That can't be saved. Check what you typed.");
        if (result.code === "collection_held")
          return say("This collection is held by the Ntumie team, so it can't change now.");
        const offline = typeof navigator !== "undefined" && !navigator.onLine;
        setStatus({
          message: offline ? "Offline. Your change saves when you're back." : "Couldn't save.",
          retry: () => {
            queue.current = queue.current.then(task).catch(() => {});
          },
        });
      };
      queue.current = queue.current.then(task).catch(() => {});
    },
    [id, view, reload, reloadDetails, say],
  );

  useEffect(() => {
    const online = () => status?.retry?.();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [status]);

  // A text change saves a moment after typing stops, and at once when the line is left.
  const later = (key: string, run: () => Promise<void> | void) => {
    clearTimeout(timers.current.get(key));
    const go = async () => {
      timers.current.delete(key);
      pending.current.delete(key);
      await run();
    };
    pending.current.set(key, go);
    timers.current.set(key, setTimeout(go, 600));
  };
  const flush = (key: string) => {
    clearTimeout(timers.current.get(key));
    pending.current.get(key)?.();
  };
  useEffect(() => {
    const leave = () => {
      for (const go of pending.current.values()) go();
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, []);

  const replace = (saved: Resource) =>
    commitItems(
      itemsRef.current.map((item) => (item.id === saved.id ? { ...item, ...saved } : item)),
    );
  const byId = (rid: string) => itemsRef.current.find((item) => item.id === rid);
  const changeItem = (rid: string, change: Partial<Resource>) =>
    commitItems(itemsRef.current.map((item) => (item.id === rid ? { ...item, ...change } : item)));

  const saveDetails = (change: { title?: string; description?: string }) =>
    send<Collection>(
      () => ({ op: "collection", version: String(detailsRef.current.version), ...change }),
      (saved) =>
        commitDetails({
          ...detailsRef.current,
          version: saved.version,
          title: saved.title,
          description: saved.description ?? "",
        }),
    );
  const saveItem = (rid: string, change: Body) =>
    send<Resource>(
      () => ({ op: "item", rid, version: String(byId(rid)?.version ?? 0), ...change }),
      replace,
    );

  // Lines that change the order reload the list, so every version and place is the server's.
  const structural = (body: Body | (() => Body), then?: (data: Resource) => void) =>
    send<Resource>(body, async (data) => {
      await reload();
      then?.(data);
    });

  // Titles are looked up after saving: while a new link has none, the list is read again.
  const looking = items.some(
    (item) =>
      item.kind === "external_link" &&
      !item.title &&
      Date.now() - Date.parse(item.createdAt) < 60_000,
  );
  useEffect(() => {
    if (!looking) return;
    // Again and again until every title is in (a single timer read it only once).
    // Through the queue, so a read never lands after a save that followed it with older versions.
    const timer = setInterval(() => {
      queue.current = queue.current
        .then(async () => {
          await reload();
        })
        .catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [looking, reload]);

  // Focus a line once it's drawn.
  useEffect(() => {
    if (!focusNext) return;
    const el = document.querySelector<HTMLElement>(focusNext);
    if (!el) return;
    setFocusNext(null);
    el.focus({ preventScroll: false });
    placeEnd(el);
  });

  const sectionOf = (rid: string | null): Resource | undefined => {
    const list = itemsRef.current;
    const at = rid ? list.findIndex((item) => item.id === rid) : -1;
    return list.slice(0, at + 1).findLast((item) => item.kind === "heading");
  };
  // The item a line at `at` sits under (a link, a heading, or nothing). The end line adds after the
  // selected line, else at the end (prototype insertPoint).
  const anchor = (at: At) =>
    at === "end"
      ? ((sel ? byId(sel) : undefined) ?? itemsRef.current.at(-1))
      : at
        ? byId(at)
        : undefined;

  const openLine = (at: At, mode?: "link") => {
    setSlash(null);
    setLine({ at, mode, key: Date.now() });
    setFocusNext(".slash-line");
  };
  const fits = (at: At): SlashKind[] => {
    const above = anchor(at);
    const section = above ? sectionOf(above.id) : undefined;
    return [
      "link",
      "section",
      ...(section && !section.description && openAbout !== section.id
        ? ["description" as const]
        : []),
      ...(above && isLink(above) && !above.note && !openNotes.has(above.id)
        ? ["note" as const]
        : []),
      ...(above && isLink(above) ? ["tag" as const] : []),
    ];
  };

  const addLink = (at: At, typed: string) => {
    const problem = linkProblem(typed, origin);
    if (problem) return say(problem);
    const position = () => {
      const above = anchor(at);
      return String(at === null ? 0 : (above?.position ?? -1) + 1);
    };
    const url = captureUrl(withScheme(typed.trim())) ?? typed.trim();
    structural(
      () => ({ op: "link", url, position: position() }),
      (saved) => {
        setSel(saved.id);
        setLine({ at: "end", key: Date.now() });
        setFocusNext(`[data-handle="${saved.id}"]`);
      },
    );
  };
  const runSlash = (kind: SlashKind) => {
    const at = line.at;
    const above = anchor(at);
    setSlash(null);
    if (kind === "link") return openLine(at, "link");
    if (kind === "section") {
      setDraftAt(at === "end" && sel && byId(sel) ? sel : at);
      setLine({ at: "end", key: Date.now() });
      return setFocusNext(`[data-edit="sec-title"][data-sec="${draftId}"]`);
    }
    if (kind === "description") {
      const section = above ? sectionOf(above.id) : undefined;
      if (!section) return say("Links above the first section have no section to describe.");
      setOpenAbout(section.id);
      setLine({ at: "end", key: Date.now() });
      return setFocusNext(`[data-edit="sec-about"][data-sec="${section.id}"]`);
    }
    if (!above || !isLink(above))
      return say(
        `${kind === "note" ? "A note" : "A tag"} belongs to a link: put the line under one.`,
      );
    setLine({ at: "end", key: Date.now() });
    if (kind === "note") {
      setOpenNotes((open) => new Set(open).add(above.id));
      return setFocusNext(`[data-edit="note"][data-rid="${above.id}"]`);
    }
    setTagFor(above.id);
  };

  // A new section starts after the chosen line and takes the lines after it; it is saved once named.
  const saveDraft = (title: string) => {
    if (draftAt === undefined) return;
    const at = draftAt;
    setDraftAt(undefined);
    if (!title.trim()) return;
    const list = itemsRef.current;
    const after =
      at === "end" ? list.length : at === null ? 0 : list.findIndex((i) => i.id === at) + 1;
    const firstId = list[after]?.id;
    structural(
      () => {
        const first = firstId ? byId(firstId) : undefined;
        return {
          op: "section",
          title: title.trim(),
          ...(first ? { firstItemId: first.id, firstItemVersion: String(first.version) } : {}),
        };
      },
      (saved) => {
        setOpenAbout(saved.id);
        setFocusNext(`[data-edit="sec-about"][data-sec="${saved.id}"]`);
      },
    );
  };

  const move = (rid: string, direction: "up" | "down") => {
    const item = byId(rid);
    if (!item) return;
    const list = itemsRef.current;
    const at = list.indexOf(item);
    if (direction === "up" ? at === 0 : at === list.length - 1) return;
    structural(
      () => ({ op: "move", rid, version: String(byId(rid)?.version ?? 0), direction }),
      () => {
        say(item.kind === "heading" ? `Section moved ${direction}` : `Moved ${direction}`);
        setFocusNext(`[data-handle="${rid}"]`);
      },
    );
  };
  const moveBefore = (rid: string, beforeId: string | undefined) => {
    const item = byId(rid);
    const before = beforeId ? byId(beforeId) : undefined;
    if (!item || rid === beforeId) return;
    structural(() => {
      const now = before ? byId(before.id) : undefined;
      return {
        op: "move",
        rid,
        version: String(byId(rid)?.version ?? item.version),
        ...(now ? { beforeId: now.id, beforeVersion: String(now.version) } : {}),
      };
    });
  };
  const remove = (rid: string) => {
    const item = byId(rid);
    if (!item) return;
    const above =
      item.kind === "heading"
        ? sectionOf(itemsRef.current[itemsRef.current.indexOf(item) - 1]?.id ?? null)
        : undefined;
    setSel(null);
    structural({ op: "remove", rid }, () =>
      say(
        item.kind === "heading"
          ? `Section removed; its links joined ${above ? `“${above.title || "the section above"}”` : "the top"}.`
          : `Removed ${item.title ?? item.linkedCollection?.title ?? "the link"}.`,
      ),
    );
  };

  // Where a dragged line lands: before a link, or at the top of a section.
  const dropBefore = (target: Resource): string | undefined => {
    const list = itemsRef.current;
    if (target.kind !== "heading") return target.id;
    const dragged = drag ? byId(drag.id) : undefined;
    if (dragged?.kind === "heading") return target.id;
    return list[list.indexOf(target) + 1]?.id;
  };

  const lineKeys = (event: KeyboardEvent<HTMLElement>, rid: string) => {
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      // The handle sits in its line, which listens too: one move per key.
      event.stopPropagation();
      move(rid, event.key === "ArrowUp" ? "up" : "down");
    }
  };

  // The view's tags and words narrow Editing as they do the reader.
  const links = items.filter(isLink);
  const match = matcher(view.tags, view.q);
  const filtering = view.tags.length > 0 || Boolean(view.q);
  const counts = tagCounts(links);
  const allTags = counts.map(([tag]) => tag);
  const toggle = (tag: string) =>
    readerHref(id, view, {
      tags: view.tags.includes(tag) ? view.tags.filter((t) => t !== tag) : [...view.tags, tag],
    });
  const shownItems = [...items];
  if (draftAt !== undefined) {
    const at =
      draftAt === "end"
        ? shownItems.length
        : draftAt === null
          ? 0
          : shownItems.findIndex((i) => i.id === draftAt) + 1;
    shownItems.splice(at, 0, {
      id: draftId,
      kind: "heading",
      title: "",
      description: null,
    } as Resource);
  }
  const groups = groupBySection(shownItems);
  const sectionCount = items.length - links.length;

  const handleButtons = (item: Resource, label: string) => (
    <>
      <button
        className={`add-after${item.kind === "heading" ? " sec-add" : ""}`}
        type="button"
        aria-label={
          item.kind === "heading"
            ? `Add a line at the top of ${label}`
            : `Add a line below ${label}`
        }
        title={
          item.kind === "heading" ? "Add a line at the top of the section" : "Add a line below"
        }
        onClick={() => {
          if (item.kind !== "heading") setSel(item.id);
          openLine(item.id);
        }}
      >
        <Icon name="plus" />
      </button>
      <button
        className={`handle${item.kind === "heading" ? " sec-handle" : ""}`}
        type="button"
        data-handle={item.id}
        aria-label={`Move or remove ${item.kind === "heading" ? `the section ${label}` : label}`}
        aria-haspopup="menu"
        aria-expanded={menuFor === item.id}
        title="Drag to move, or click for options"
        draggable
        onClick={() => setMenuFor(menuFor === item.id ? null : item.id)}
        onKeyDown={(event) => lineKeys(event, item.id)}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", item.id);
          setDrag({ id: item.id });
        }}
        onDragEnd={() => setDrag(null)}
      >
        <Icon name="grip" />
      </button>
      {menuFor === item.id && (
        <RowMenu
          kind={item.kind === "heading" ? "section" : "link"}
          onClose={() => {
            setMenuFor(null);
            document.querySelector<HTMLElement>(`[data-handle="${item.id}"]`)?.focus();
          }}
          onMove={(direction) => {
            setMenuFor(null);
            move(item.id, direction);
          }}
          onRemove={() => {
            setMenuFor(null);
            remove(item.id);
          }}
        />
      )}
    </>
  );

  // A line answers for what is dragged over it, so its section (which holds it) doesn't answer
  // again; a section dragged over a link is its section's to answer. Over itself nothing drops.
  const dragProps = (item: Resource) => {
    if (!drag) return {};
    const answers = () => !(byId(drag.id)?.kind === "heading" && item.kind !== "heading");
    return {
      onDragOver: (event: React.DragEvent) => {
        if (!answers()) return;
        event.stopPropagation();
        if (drag.id === item.id) return;
        event.preventDefault();
        if (drag.over !== item.id) setDrag({ ...drag, over: item.id });
      },
      onDrop: (event: React.DragEvent) => {
        if (!answers()) return;
        event.stopPropagation();
        event.preventDefault();
        const from = drag.id;
        setDrag(null);
        if (from !== item.id) moveBefore(from, dropBefore(item));
      },
    };
  };

  const slashLine = (at: At) =>
    line.at === at ? (
      <li className="slash-li" key={`line-${line.key}`}>
        <SlashLine
          ref={lineRef}
          mode={line.mode}
          slash={slash}
          onType={(text) => {
            if (line.mode) return setSlash(null);
            if (!text.startsWith("/")) return setSlash(null);
            const q = text.slice(1).trim().toLowerCase();
            const options = fits(at).filter(
              (kind) => !q || kind.startsWith(q) || SLASH[kind][1].toLowerCase().includes(q),
            );
            setSlash(options.length ? { options, index: 0 } : null);
          }}
          onPick={runSlash}
          onSlashMove={(index) => slash && setSlash({ ...slash, index })}
          onLink={(text) => addLink(at, text)}
          onLeave={(text) => {
            // An opened line left empty goes; one with words or waiting for a link stays. The
            // line may have moved on since (a + elsewhere): only this one is closed.
            const key = line.key;
            setSlash((open) => (lineRef.current?.contains(document.activeElement) ? open : null));
            if (text.trim() || line.mode) return;
            setLine((now) =>
              now.key === key && now.at !== "end" && document.activeElement !== lineRef.current
                ? { at: "end", key: Date.now() }
                : now,
            );
          }}
          onEscape={() => {
            setSlash(null);
            setLine({ at: "end", key: Date.now() });
          }}
        />
      </li>
    ) : null;

  const renderItem = (item: Resource) => {
    if (filtering && !match(item)) return null;
    const label = item.title ?? item.linkedCollection?.title ?? item.url ?? "this link";
    const noteOpen = item.note !== null || openNotes.has(item.id);
    const tagList = item.tags.length > 0 && (
      <span className="res-tags">
        {item.tags.map((tag) => (
          <span className="tag-wrap" key={tag}>
            <a
              className="tag"
              href={toggle(tag)}
              aria-current={view.tags.includes(tag) ? "true" : undefined}
            >
              {tag}
            </a>
            <button
              type="button"
              className="tag-x"
              aria-label={`Remove the tag ${tag}`}
              title="Remove the tag"
              onClick={() => {
                const tags = item.tags.filter((t) => t !== tag);
                changeItem(item.id, { tags });
                saveItem(item.id, { tags: "1", tag: tags });
              }}
            >
              <Icon name="x" />
            </button>
          </span>
        ))}
      </span>
    );
    let body: React.ReactNode;
    if (item.kind === "collection_link") {
      const target = item.linkedCollection;
      body = target ? (
        <>
          <a className="res-a ref-a" href={permalink(target.id)}>
            <Icon name="stack" />
            <span>{target.title}</span>
          </a>
          <span className="res-meta">
            <span className="res-site">Collection</span>
            {tagList}
          </span>
        </>
      ) : (
        <span className="res-unavail">
          <Icon name="stack" />A collection you can't open
        </span>
      );
    } else {
      body = (
        <>
          <a className="res-a" href={item.url ?? "#"} target="_blank" rel="noopener noreferrer">
            {item.title || item.url}
          </a>
          <span className="res-meta">
            <span className="res-site">{siteOf(item)}</span>
            {tagList}
          </span>
          {item.description ? (
            <span className="res-desc">{item.description}</span>
          ) : (
            !item.title && <span className="res-desc">Looking up the page…</span>
          )}
        </>
      );
    }
    return (
      <Fragment key={item.id}>
        <li
          className={`res${item.kind === "collection_link" ? " res-ref" : ""}${sel === item.id ? " sel" : ""}${drag?.id === item.id ? " dragging" : ""}${drag?.over === item.id ? " drop-before" : ""}`}
          id={`item-${item.id}`}
          onClick={(event) => {
            const target = event.target as HTMLElement;
            // While editing a click selects; Ctrl+click opens.
            if (target.closest("a.res-a") && !(event.ctrlKey || event.metaKey))
              event.preventDefault();
            if (!target.closest("button, [contenteditable], .tagfield")) setSel(item.id);
          }}
          onKeyDown={(event) => lineKeys(event, item.id)}
          {...dragProps(item)}
        >
          {handleButtons(item, label)}
          {body}
          {noteOpen && (
            <EditLine
              as="p"
              className="res-note ed"
              text={item.note ?? ""}
              placeholder="Why it's here"
              label={`Note on ${label}`}
              max={maxNoteLength}
              data-edit="note"
              data-rid={item.id}
              onText={(value) => later(`note:${item.id}`, () => saveItem(item.id, { note: value }))}
              onCommit={(value) => {
                flush(`note:${item.id}`);
                if (!value && item.note === null)
                  setOpenNotes((open) => {
                    const next = new Set(open);
                    next.delete(item.id);
                    return next;
                  });
              }}
              onKeyDown={(event, value) => {
                if (event.key === "Enter" && !event.shiftKey) openLine(item.id);
                if (event.key === "Backspace" && !value) {
                  event.preventDefault();
                  clearTimeout(timers.current.get(`note:${item.id}`));
                  pending.current.delete(`note:${item.id}`);
                  setOpenNotes((open) => {
                    const next = new Set(open);
                    next.delete(item.id);
                    return next;
                  });
                  if (item.note !== null) saveItem(item.id, { note: "" });
                  setFocusNext(`[data-handle="${item.id}"]`);
                }
              }}
            />
          )}
        </li>
        {tagFor === item.id && (
          <li className="slash-li">
            <TagField
              title={label}
              tags={item.tags}
              suggestions={allTags}
              onLimit={() => say("A link has at most 8 tags.")}
              onDone={(tags) => {
                setTagFor(null);
                if (tags.join() !== item.tags.join()) {
                  changeItem(item.id, { tags });
                  saveItem(item.id, { tags: "1", tag: tags });
                }
                setFocusNext(`[data-handle="${item.id}"]`);
              }}
            />
          </li>
        )}
        {slashLine(item.id)}
      </Fragment>
    );
  };

  return (
    <>
      {toast && <Toast key={toast.key} message={toast.message} tone="info" />}
      <EditLine
        as="h1"
        id="collection-title"
        text={details.title}
        placeholder="Name this collection"
        label="Collection name"
        max={255}
        autoSelect={naming}
        data-edit="title"
        onText={(value) => {
          if (value.trim()) later("title", () => saveDetails({ title: value.trim() }));
        }}
        onCommit={() => flush("title")}
        onKeyDown={(event) => {
          if (event.key === "Enter") setFocusNext('[data-edit="about"]');
        }}
      />
      <EditLine
        as="p"
        className="lead"
        text={details.description}
        placeholder="What this collection is for"
        label="What this collection is for"
        max={maxDescriptionLength}
        data-edit="about"
        onText={(value) => later("about", () => saveDetails({ description: value }))}
        onCommit={() => flush("about")}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            const lead = items.findIndex((item) => item.kind === "heading");
            const lastLead = (lead < 0 ? items : items.slice(0, lead)).at(-1);
            openLine(lastLead?.id ?? null);
          }
        }}
      />
      <div className="byline-row">
        <p className="byline">
          {outline.hub && (
            <>
              <a className="hub-link" href={`/h/${encodeURIComponent(outline.hub.id)}`}>
                {outline.hub.name}
              </a>
              {" · "}
            </>
          )}
          Updated <Updated at={collection.updatedAt} /> · {plural(links.length, "link")}
          {sectionCount > 0 && ` · ${plural(sectionCount, "section")}`}
        </p>
      </div>
      {counts.length > 0 && (
        <div className="meta-row">
          <div className="tags">
            {(view.allTags ? counts : counts.slice(0, 3)).map(([tag, n]) => (
              <a
                className="tag"
                href={toggle(tag)}
                aria-current={view.tags.includes(tag) ? "true" : undefined}
                title={plural(n, "link")}
                key={tag}
              >
                {tag}
              </a>
            ))}
            {!view.allTags && counts.length > 3 && (
              <a className="tag-more" href={readerHref(id, view, { allTags: true })}>
                +{plural(counts.length - 3, "tag")}
              </a>
            )}
          </div>
        </div>
      )}
      {filtering && (
        <p className="filter-n" role="status">
          Showing {plural(links.filter(match).length, "link")}.{" "}
          <a className="linkish" href={readerHref(id, view, { tags: [], q: "", find: false })}>
            Clear
          </a>
        </p>
      )}
      {status && (
        <p className="edit-status" role="alert">
          {status.message}
          {status.retry && (
            <>
              {" "}
              <button className="linkish" type="button" onClick={status.retry}>
                Retry
              </button>
            </>
          )}
        </p>
      )}
      <div className="body struct">
        {groups.map((group) => {
          if (!group.section)
            return (
              <ul className="res-list res-lead" key="lead">
                {slashLine(null)}
                {group.items.map(renderItem)}
              </ul>
            );
          const section = group.section;
          const draft = section.id === draftId;
          const n = group.items.length;
          const label = section.title || "Untitled section";
          const aboutOpen = !draft && (Boolean(section.description) || openAbout === section.id);
          return (
            <section
              className={`sec${drag?.over === section.id ? " drop-before" : ""}${drag?.id === section.id ? " dragging" : ""}`}
              key={section.id}
              id={`section-${section.id}`}
              aria-labelledby={`section-title-${section.id}`}
              {...(draft ? {} : dragProps(section))}
            >
              <EditLine
                as="h2"
                id={`section-title-${section.id}`}
                text={section.title ?? ""}
                placeholder="Section title"
                label={draft ? "New section title" : `Section title: ${label}`}
                max={255}
                data-edit="sec-title"
                data-sec={section.id}
                onText={(value) => {
                  if (!draft && value.trim())
                    later(`sec:${section.id}`, () => saveItem(section.id, { title: value.trim() }));
                }}
                onCommit={(value) => (draft ? saveDraft(value) : flush(`sec:${section.id}`))}
                onKeyDown={(event, value) => {
                  if (!draft) lineKeys(event, section.id);
                  if (event.key !== "Enter" || event.shiftKey) return;
                  if (draft) return (event.currentTarget as HTMLElement).blur();
                  if (!value.trim()) return;
                  if (!aboutOpen) {
                    setOpenAbout(section.id);
                    return setFocusNext(`[data-edit="sec-about"][data-sec="${section.id}"]`);
                  }
                  openLine(section.id);
                }}
              />
              {!draft && handleButtons(section, label)}
              {aboutOpen && (
                <EditLine
                  as="p"
                  className="sec-about ed"
                  text={section.description ?? ""}
                  placeholder="What this section is for"
                  label={`What ${label} is for`}
                  max={500}
                  data-edit="sec-about"
                  data-sec={section.id}
                  onText={(value) =>
                    later(`about:${section.id}`, () => saveItem(section.id, { description: value }))
                  }
                  onCommit={(value) => {
                    flush(`about:${section.id}`);
                    if (!value && openAbout === section.id) setOpenAbout(null);
                  }}
                  onKeyDown={(event, value) => {
                    if (event.key === "Enter" && !event.shiftKey) openLine(section.id);
                    if (event.key === "Backspace" && !value) {
                      event.preventDefault();
                      clearTimeout(timers.current.get(`about:${section.id}`));
                      pending.current.delete(`about:${section.id}`);
                      setOpenAbout(null);
                      if (section.description) saveItem(section.id, { description: "" });
                      setFocusNext(`[data-edit="sec-title"][data-sec="${section.id}"]`);
                    }
                  }}
                />
              )}
              <ul className="res-list">
                {slashLine(section.id)}
                {group.items.map(renderItem)}
              </ul>
              {!draft && !n && (
                <p className="sec-empty">A section can't be empty: add a link to it.</p>
              )}
            </section>
          );
        })}
        <ul className="res-list res-end">{slashLine("end")}</ul>
      </div>
    </>
  );
}

// The empty line: "/" opens the kinds that fit, a pasted or typed link is added on Enter.
const SlashLine = ({
  ref,
  mode,
  slash,
  onType,
  onPick,
  onSlashMove,
  onLink,
  onLeave,
  onEscape,
}: {
  ref: React.RefObject<HTMLDivElement | null>;
  mode?: "link";
  slash: Slash | null;
  onType: (text: string) => void;
  onPick: (kind: SlashKind) => void;
  onSlashMove: (index: number) => void;
  onLink: (text: string) => void;
  onLeave: (text: string) => void;
  onEscape: () => void;
}) => (
  <div className="slash-wrap">
    <div
      ref={ref}
      className="slash-line"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="combobox"
      aria-label="Add a line"
      aria-expanded={Boolean(slash)}
      aria-controls={slash ? "slash-menu" : undefined}
      aria-activedescendant={slash ? `slash-${slash.options[slash.index]}` : undefined}
      data-placeholder={mode === "link" ? "Paste a link, then Enter" : linePlaceholder}
      onInput={(event) => onType(event.currentTarget.textContent ?? "")}
      onPaste={(event) => {
        const text = event.clipboardData.getData("text/plain").trim();
        if (!looksLikeLink(text)) return;
        event.preventDefault();
        onLink(text);
      }}
      onBlur={(event) => {
        const el = event.currentTarget;
        setTimeout(() => onLeave(el.textContent ?? ""), 150);
      }}
      onKeyDown={(event) => {
        const text = (event.currentTarget.textContent ?? "").trim();
        if (slash) {
          const { options, index } = slash;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            return onSlashMove(
              (index + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length,
            );
          }
          if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            event.currentTarget.textContent = "";
            return onPick(options[index]);
          }
        }
        if (event.key === "Enter") {
          event.preventDefault();
          if (text && (mode === "link" || looksLikeLink(text))) onLink(text);
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.textContent = "";
          onEscape();
          event.currentTarget.blur();
        }
      }}
      tabIndex={0}
    />
    {slash && (
      <div className="hash-list slash-menu" id="slash-menu" role="listbox" aria-label="Add">
        {slash.options.map((kind, i) => {
          const [icon, label, hint] = SLASH[kind];
          return (
            <div
              role="option"
              id={`slash-${kind}`}
              key={kind}
              aria-selected={i === slash.index}
              tabIndex={-1}
              onMouseDown={(event) => {
                event.preventDefault();
                const el = ref.current;
                if (el) el.textContent = "";
                onPick(kind);
              }}
            >
              <Icon name={icon} />
              <span>
                <b>{label}</b>
                <small>{hint}</small>
              </span>
            </div>
          );
        })}
      </div>
    )}
  </div>
);

// A line's handle menu: Move up, Move down, Remove.
function RowMenu({
  kind,
  onClose,
  onMove,
  onRemove,
}: {
  kind: "link" | "section";
  onClose: () => void;
  onMove: (direction: "up" | "down") => void;
  onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Once, when it opens: a later redraw (a title arriving) must not pull focus back to its top.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const away = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      // Its own handle toggles it on click; anything else outside closes it.
      if (ref.current?.contains(target) || target.closest?.("[aria-expanded=true][data-handle]"))
        return;
      close.current();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  return (
    <div
      className="pop card row-menu"
      role="menu"
      ref={ref}
      onKeyDown={(event) => {
        const all = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
        const at = all.indexOf(document.activeElement as HTMLElement);
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          all[(at + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <button role="menuitem" type="button" onClick={() => onMove("up")}>
        <Icon name="back" className="i turn-up" />
        Move up
      </button>
      <button role="menuitem" type="button" onClick={() => onMove("down")}>
        <Icon name="back" className="i turn-down" />
        Move down
      </button>
      <hr />
      <button role="menuitem" type="button" onClick={onRemove}>
        <Icon name="trash" />
        Remove {kind}
      </button>
    </div>
  );
}
