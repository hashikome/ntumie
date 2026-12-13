"use client";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

// One line of the document edited in place (prototype dDoc's contenteditable lines): plain text only,
// its placeholder shown while empty, a limit that stops typing and counts down in its last 40
// characters. React renders its first text and then leaves it to the person; a newer text from the
// server replaces it only while the line isn't being typed in.
export function EditLine({
  as: Tag,
  text,
  placeholder,
  max,
  label,
  className,
  id,
  onText,
  onCommit,
  onKeyDown,
  autoSelect,
  ...data
}: {
  as: "h1" | "h2" | "p";
  text: string;
  placeholder: string;
  max: number;
  label: string;
  className?: string;
  id?: string;
  onText: (value: string) => void;
  /** Leaving the line, or Enter: the edit is done. */
  onCommit?: (value: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>, value: string) => void;
  /** Focus it and select its text when it first appears (a new collection's dated name). */
  autoSelect?: boolean;
  [key: `data-${string}`]: string | undefined;
}) {
  const ref = useRef<HTMLElement>(null);
  const [first] = useState(text);
  const [left, setLeft] = useState(max - text.length);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || document.activeElement === el || el.textContent === text) return;
    el.textContent = text;
    setLeft(max - text.length);
  }, [text, max]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!autoSelect || !el) return;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, [autoSelect]);
  const value = () => (ref.current?.textContent ?? "").replace(/\n/g, " ");
  const Element = Tag as "p";
  return (
    <>
      <Element
        ref={ref as React.RefObject<HTMLParagraphElement>}
        id={id}
        className={className}
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        spellCheck
        role="textbox"
        aria-label={label}
        aria-multiline={false}
        data-placeholder={placeholder}
        {...data}
        onBeforeInput={(event) => {
          const input = event.nativeEvent as InputEvent;
          const selected = getSelection()?.toString().length ?? 0;
          if (
            input.inputType.startsWith("insert") &&
            input.inputType !== "insertParagraph" &&
            value().length - selected >= max
          )
            event.preventDefault();
        }}
        onInput={() => {
          const el = ref.current;
          if (!el) return;
          let v = value();
          // A paste can go past the limit: what fits is kept.
          if (v.length > max) {
            v = v.slice(0, max);
            el.textContent = v;
            placeEnd(el);
          }
          setLeft(max - v.length);
          onText(v);
        }}
        onBlur={() => onCommit?.(value())}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
          onKeyDown?.(event, value());
        }}
      >
        {first}
      </Element>
      {left <= 40 && <span className="count">{left} left</span>}
    </>
  );
}

export function placeEnd(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
