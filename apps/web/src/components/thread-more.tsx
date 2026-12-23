"use client";
import { type ReactNode, useEffect, useRef, useState } from "react";

/**
 * Under a question (prototype threadHtml): one muted line, "2 replies" (or "Hide replies" once they
 * show) and Reply. The replies show above that line, and Reply opens its box below it, focused; the
 * box's Cancel (`data-reply-cancel`) closes it. An address that points at a reply opens them.
 */
export function ThreadMore({
  count,
  more,
  replyIds,
  open: openAtFirst,
  replies,
  replyForm,
  signInHref,
}: {
  count: number;
  /** An answer already shows above, so the others are "more replies". */
  more: boolean;
  replyIds: string[];
  open: boolean;
  replies: ReactNode;
  replyForm: ReactNode | null;
  /** Signed out, Reply signs in first and comes back to the discussion. */
  signInHref?: string;
}) {
  const [open, setOpen] = useState(openAtFirst);
  const [replying, setReplying] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (!replyIds.some((id) => fragment === `comment-${id}`)) return;
    setOpen(true);
    requestAnimationFrame(() =>
      document.getElementById(fragment)?.scrollIntoView({ block: "nearest" }),
    );
  }, [replyIds]);
  useEffect(() => {
    if (!replying) return;
    const field = box.current?.querySelector("textarea");
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "nearest" });
  }, [replying]);
  return (
    <>
      {open && replies}
      {(count > 0 || signInHref || (replyForm && !replying)) && (
        <div className="thread-acts">
          {count > 0 && (
            <button
              type="button"
              className="linkish"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open
                ? "Hide replies"
                : `${count} ${more ? "more " : ""}${count === 1 ? "reply" : "replies"}`}
            </button>
          )}
          {replyForm && !replying && (
            <button type="button" className="linkish" onClick={() => setReplying(true)}>
              Reply
            </button>
          )}
          {signInHref && (
            <a className="linkish" href={signInHref}>
              Reply
            </a>
          )}
        </div>
      )}
      {replying && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the click is the Cancel button's, delegated.
        // biome-ignore lint/a11y/useKeyWithClickEvents: Cancel is a button, so the keyboard reaches it.
        <div
          ref={box}
          className="thread-reply"
          onClick={(event) => {
            if ((event.target as Element).closest("[data-reply-cancel]")) setReplying(false);
          }}
        >
          {replyForm}
        </div>
      )}
    </>
  );
}
