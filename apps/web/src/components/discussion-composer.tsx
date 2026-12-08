"use client";
import { maxCommentLength } from "@ntumie/types";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { AppForm } from "./app-form";
import { CommentCounter } from "./comment-counter";
import { Icon } from "./icon";
import { PopupClose } from "./popup-close";

/** A section or link a question can point to: `section:<id>` or `item:<id>`. */
export type ComposerRef = { value: string; title: string };

const kindOf = (value: string) => (value.startsWith("section:") ? "section" : "item");

// The discussion's comment box (prototype composer): always open. "#" lists the collection's sections
// and links to point to (one of each kind); each shows as a chip that links to it once posted. Without
// a script, a select offers the same choice.
export function DiscussionComposer({
  collectionId,
  returnTo,
  refs,
  visitor = false,
  draft,
}: {
  collectionId: string;
  returnTo: string;
  refs: ComposerRef[];
  /** Signed out: Post asks to sign in, and Sign in keeps the comment on the server meanwhile. */
  visitor?: boolean;
  /** Back from signing in: the comment written before, to post it themselves. */
  draft?: { body: string; refs: string[] };
}) {
  const field = "comment-body-new";
  const listId = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const [enhanced, setEnhanced] = useState(false);
  const [chosen, setChosen] = useState<string[]>(draft?.refs ?? []);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [text, setText] = useState(draft?.body ?? "");
  const askId = `${listId}-ask`.replace(/:/g, "");
  useEffect(() => {
    setEnhanced(true);
    // Back from signing in to post: the comment is in the box again, to post it themselves.
    if (draft?.body && area.current) {
      area.current.focus();
      area.current.setSelectionRange(draft.body.length, draft.body.length);
    }
  }, [draft]);

  const found =
    query === null
      ? []
      : refs
          .filter((ref) => !chosen.includes(ref.value))
          .filter((ref) => ref.title.toLowerCase().includes(query.toLowerCase()))
          .slice(0, 8);
  // "#word" just before the caret opens the list.
  const look = (box: HTMLTextAreaElement) => {
    const before = box.value.slice(0, box.selectionStart);
    const match = /(^|\s)#([^\s#]*)$/.exec(before);
    setQuery(match ? match[2] : null);
    setActive(0);
  };
  const pick = (ref: ComposerRef) => {
    const box = area.current;
    if (!box) return;
    const before = box.value.slice(0, box.selectionStart).replace(/#[^\s#]*$/, "");
    const after = box.value.slice(box.selectionStart);
    box.value = `${before}${after}`;
    setText(box.value);
    // One section and one link at most: a new one of a kind replaces the other.
    setChosen((current) => [
      ...current.filter((value) => kindOf(value) !== kindOf(ref.value)),
      ref.value,
    ]);
    setQuery(null);
    box.focus();
    box.setSelectionRange(before.length, before.length);
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!found.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((at) => (at + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      pick(found[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setQuery(null);
    }
  };
  const title = (value: string) => refs.find((ref) => ref.value === value)?.title ?? "";
  const busy = text.trim().length > 0 || chosen.length > 0;
  return (
    <AppForm action="/forms/comment-post" method="post" className="composer" id="comment-composer">
      <input type="hidden" name="id" value={collectionId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {enhanced && chosen.length > 0 && (
        <div className="refs">
          {chosen.map((value) => (
            <span className="ref-wrap" key={value}>
              <input type="hidden" name="ref" value={value} />
              <span className="ref">
                <Icon name={kindOf(value) === "section" ? "hash" : "link"} />
                <span>{title(value)}</span>
              </span>
              <button
                type="button"
                className="ref-x"
                aria-label={`Remove ${title(value)}`}
                onClick={() => setChosen((current) => current.filter((v) => v !== value))}
              >
                <Icon name="x" />
              </button>
            </span>
          ))}
        </div>
      )}
      <label htmlFor={field} className="sr-only">
        Add to the discussion
      </label>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: once enhanced the box is a combobox (role set below), which supports aria-expanded. */}
      <textarea
        ref={area}
        id={field}
        name="body"
        required
        maxLength={maxCommentLength}
        defaultValue={draft?.body}
        rows={2}
        placeholder={
          refs.length
            ? "Ask a question or add what you know. Type # to point to a section or link."
            : "Ask a question or add what you know."
        }
        role={enhanced && refs.length ? "combobox" : undefined}
        aria-autocomplete={enhanced && refs.length ? "list" : undefined}
        aria-controls={enhanced && refs.length ? listId : undefined}
        aria-expanded={enhanced && refs.length ? found.length > 0 : undefined}
        aria-activedescendant={found.length ? `${listId}-${active}` : undefined}
        onInput={(event) => {
          setText(event.currentTarget.value);
          look(event.currentTarget);
        }}
        onKeyDown={keys}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
      />
      {enhanced && refs.length > 0 && (
        <div
          className="hash-list"
          id={listId}
          role="listbox"
          aria-label="Sections and links"
          hidden={!found.length}
        >
          {found.map((ref, i) => (
            <div
              key={ref.value}
              id={`${listId}-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(ref);
              }}
            >
              <Icon name={kindOf(ref.value) === "section" ? "hash" : "link"} />
              <span>{ref.title}</span>
            </div>
          ))}
        </div>
      )}
      {!enhanced && refs.length > 0 && (
        <label className="composer-about">
          <span className="sr-only">What this comment points to</span>
          <select name="ref" defaultValue="">
            <option value="">Not about a section or link</option>
            {refs.some((ref) => kindOf(ref.value) === "section") && (
              <optgroup label="Sections">
                {refs
                  .filter((ref) => kindOf(ref.value) === "section")
                  .map((ref) => (
                    <option key={ref.value} value={ref.value}>
                      {ref.title}
                    </option>
                  ))}
              </optgroup>
            )}
            {refs.some((ref) => kindOf(ref.value) === "item") && (
              <optgroup label="Links">
                {refs
                  .filter((ref) => kindOf(ref.value) === "item")
                  .map((ref) => (
                    <option key={ref.value} value={ref.value}>
                      {ref.title}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </label>
      )}
      <CommentCounter fieldId={field} />
      <div className="acts">
        {busy && (
          <button
            type="button"
            className="btn sm quiet"
            onClick={() => {
              if (area.current) area.current.value = "";
              setText("");
              setChosen([]);
              setQuery(null);
            }}
          >
            Cancel
          </button>
        )}
        {visitor ? (
          // Signed out, Post asks to sign in first (a popover: no script needed).
          <button
            type="button"
            className="btn sm primary"
            popoverTarget={askId}
            onClick={(event) => {
              if (area.current?.value.trim()) return;
              event.preventDefault();
              area.current?.focus();
            }}
          >
            Post
          </button>
        ) : (
          <button type="submit" className="btn sm primary">
            Post
          </button>
        )}
      </div>
      {visitor && (
        <div
          id={askId}
          className="confirm-pop card"
          popover="auto"
          role="dialog"
          aria-labelledby={`${askId}-h`}
        >
          <PopupClose popover={askId} />
          <h3 id={`${askId}-h`}>Sign in to post your comment</h3>
          <p>
            Your comment stays in the box. Sign in, or create an account, and you'll come back here
            to post it.
          </p>
          <div className="confirm-acts">
            <button
              className="btn quiet"
              type="button"
              popoverTarget={askId}
              popoverTargetAction="hide"
            >
              Cancel
            </button>
            <button className="btn primary" type="submit" formAction="/forms/comment-draft">
              Sign in
            </button>
          </div>
        </div>
      )}
    </AppForm>
  );
}
