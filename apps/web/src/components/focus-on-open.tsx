"use client";
import { useEffect } from "react";

// A popover sheet or popup takes the focus when it opens, on its first action (Close, Copy), so
// a keyboard or screen reader is where the person now is; closing returns it to the opener.
export function FocusOnOpen({ popover, target }: { popover: string; target: string }) {
  useEffect(() => {
    const el = document.getElementById(popover);
    if (!el) return;
    const toggle = (event: Event) => {
      if ((event as ToggleEvent).newState !== "open") return;
      el.querySelector<HTMLElement>(target)?.focus();
    };
    el.addEventListener("toggle", toggle);
    return () => el.removeEventListener("toggle", toggle);
  }, [popover, target]);
  return null;
}
