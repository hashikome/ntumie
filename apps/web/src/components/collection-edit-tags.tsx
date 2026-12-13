"use client";
import { maxTagLength, maxTags } from "@ntumie/types";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon";

// A tag as the API keeps it: lowercase, letters, digits and hyphens.
const tagValue = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxTagLength);

// The tag field (prototype openTagField, /tag): the link's tags as chips; comma, space or Enter makes a
// chip; Backspace in the empty field removes the last; the collection's other tags are suggested; Enter
// on empty, Esc or leaving it saves, at most 8. At 8 the field stays open, so a ninth says why it
// isn't added (the prototype disabled it, which dropped focus and left the limit unsaid).
export function TagField({
  title,
  tags,
  suggestions,
  onDone,
  onLimit,
}: {
  title: string;
  tags: string[];
  suggestions: string[];
  onDone: (tags: string[]) => void;
  onLimit: () => void;
}) {
  const [chips, setChips] = useState(tags);
  const [typed, setTyped] = useState("");
  const [hi, setHi] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => input.current?.focus(), []);
  const q = tagValue(typed);
  const offered = q
    ? suggestions.filter((tag) => !chips.includes(tag) && tag.startsWith(q)).slice(0, 6)
    : [];
  const add = (value: string, list = chips) => {
    const tag = tagValue(value);
    setTyped("");
    setHi(-1);
    if (!tag || list.includes(tag)) return list;
    if (list.length >= maxTags) {
      onLimit();
      return list;
    }
    const next = [...list, tag];
    setChips(next);
    return next;
  };
  const save = () => {
    if (done.current) return;
    done.current = true;
    const tag = tagValue(typed);
    onDone(tag && !chips.includes(tag) && chips.length < maxTags ? [...chips, tag] : chips);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: mousedown keeps focus in the field while a chip or suggestion is chosen
    <div
      className="tagfield"
      ref={box}
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).closest("button, [role=option]")) event.preventDefault();
      }}
      onBlur={() =>
        setTimeout(() => {
          if (box.current && !box.current.contains(document.activeElement)) save();
        })
      }
    >
      <div className="chips-field tag-chips">
        {chips.map((tag) => (
          <span className="chip" key={tag}>
            <span className="chip-t">{tag}</span>
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              onClick={() => {
                setChips(chips.filter((t) => t !== tag));
                input.current?.focus();
              }}
            >
              <Icon name="x" />
            </button>
          </span>
        ))}
        <label className="sr-only" htmlFor="tag-in">
          Tags for {title}
        </label>
        <input
          id="tag-in"
          ref={input}
          autoComplete="off"
          value={typed}
          placeholder={chips.length ? "" : `Tags for “${title}”`}
          role="combobox"
          aria-expanded={offered.length > 0}
          aria-controls="tag-sugg"
          onChange={(event) => {
            const v = event.target.value;
            if (/[,\s]$/.test(v)) add(v);
            else setTyped(v);
          }}
          onPaste={(event) => {
            const t = event.clipboardData.getData("text");
            if (!/[,\n]/.test(t)) return;
            event.preventDefault();
            let list = chips;
            for (const part of t.split(/[,\n]+/)) list = add(part, list);
          }}
          onKeyDown={(event) => {
            if ((event.key === "ArrowDown" || event.key === "ArrowUp") && offered.length) {
              event.preventDefault();
              setHi(
                (hi + (event.key === "ArrowDown" ? 1 : offered.length - 1 + (hi < 0 ? 1 : 0))) %
                  offered.length,
              );
              return;
            }
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              if (hi >= 0 && offered[hi]) add(offered[hi]);
              else if (typed.trim()) add(typed);
              else if (event.key === "Enter") save();
              return;
            }
            if (event.key === " " && typed.trim()) {
              event.preventDefault();
              add(typed);
            }
            if (event.key === "Backspace" && !typed && chips.length) setChips(chips.slice(0, -1));
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              save();
            }
          }}
        />
      </div>
      <div
        className="hash-list tag-sugg"
        id="tag-sugg"
        role="listbox"
        aria-label="Tags in this collection"
        hidden={!offered.length}
      >
        {offered.map((tag, i) => (
          <div
            role="option"
            key={tag}
            aria-selected={i === hi}
            tabIndex={-1}
            onClick={() => add(tag)}
            onKeyDown={() => {}}
          >
            <Icon name="tag" />
            <span>{tag}</span>
          </div>
        ))}
      </div>
      <p className="tag-help">
        Comma, space or Enter adds a tag. Enter again, Esc or clicking away saves.
      </p>
    </div>
  );
}
