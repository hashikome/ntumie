"use client";
import { useEffect } from "react";

/** "/" pressed outside a field, with no modifier: the page's search shortcut. */
export function isSlash(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  const typing =
    target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
  return (
    event.key === "/" &&
    !typing &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

// "/" puts the caret in the page's search field (Help's bar).
export function SlashFocus({ target }: { target: string }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!isSlash(event)) return;
      const field = document.querySelector<HTMLInputElement>(target);
      if (!field || field.offsetParent === null) return;
      event.preventDefault();
      field.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [target]);
  return null;
}
