"use client";
import { useEffect } from "react";

// Opening Reply puts the cursor in its text box, so people can type straight away; "Ask" (a sign-in
// return with compose=comment) focuses the comment box. Below 75rem the discussion is a sheet: an
// address that points into it (#comments, #comment-…) or a discussion notice opens it.
export function CommentFocus({ open = false }: { open?: boolean }) {
  useEffect(() => {
    const opened = (event: Event) => {
      const details = event.target;
      if (!(details instanceof HTMLDetailsElement) || !details.open) return;
      if (!details.matches(".reply-box")) return;
      const field = details.querySelector("textarea");
      if (!field) return;
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: "nearest" });
    };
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
    // A reply that's linked to opens the replies folded around it.
    const target = fragment ? document.getElementById(fragment) : null;
    for (let fold = target?.closest("details"); fold; fold = fold.parentElement?.closest("details"))
      fold.open = true;
    // A streamed discussion can arrive after the router attempted its fragment scroll.
    if (into) document.getElementById(fragment || "comments")?.scrollIntoView({ block: "nearest" });
    // "toggle" does not bubble; listen in the capture phase.
    document.addEventListener("toggle", opened, true);
    return () => document.removeEventListener("toggle", opened, true);
  }, [open]);
  return null;
}
