"use client";
import { useEffect } from "react";

// "Ask" (a sign-in return with compose=comment) focuses the comment box. Below 75rem the discussion
// is a sheet: an address that points into it (#comments, #comment-…) or a discussion notice opens it.
export function CommentFocus({ open = false }: { open?: boolean }) {
  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    const into = open || fragment === "comments" || fragment.startsWith("comment-");
    const sheet = document.getElementById("discussion");
    if (
      into &&
      sheet?.matches("[popover]:not(:popover-open)") &&
      !matchMedia("(min-width: 75rem)").matches
    )
      sheet.showPopover();
    if (open) document.querySelector<HTMLTextAreaElement>("#comment-composer textarea")?.focus();
    // A streamed discussion can arrive after the router attempted its fragment scroll.
    if (into) document.getElementById(fragment || "comments")?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return null;
}
