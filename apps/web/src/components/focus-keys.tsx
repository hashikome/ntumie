"use client";
import { useEffect } from "react";
import { navigateInApp } from "../lib/navigation";

// The reader's Focus keys: Ctrl+\ turns it on or off, and Esc leaves it. The Focus button is a
// link, so this only follows it.
export function FocusKeys({ focused }: { focused: boolean }) {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const toggle = (event.ctrlKey || event.metaKey) && event.key === "\\";
      const leave =
        focused && event.key === "Escape" && !document.querySelector(":popover-open, dialog[open]");
      if (!toggle && !leave) return;
      const link = document.querySelector<HTMLAnchorElement>("a[data-focus-toggle]");
      if (!link) return;
      event.preventDefault();
      navigateInApp(link.getAttribute("href") ?? "", false, false);
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [focused]);
  return null;
}
