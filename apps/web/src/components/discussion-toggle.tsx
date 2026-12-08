"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icon";

// Desktop: Discussion shows or hides the pane beside the sheet, pressed while it shows (prototype
// discussion action). Without a script it's a link to the discussion.
export function DiscussionToggle() {
  const [enhanced, setEnhanced] = useState(false);
  const [open, setOpen] = useState(true);
  useEffect(() => setEnhanced(true), []);
  useEffect(() => {
    document.querySelector(".doc-reader")?.classList.toggle("pane-closed", !open);
  }, [open]);
  if (!enhanced)
    return (
      <a
        className="btn quiet icon disc-btn disc-wide"
        href="#comments"
        aria-label="Discussion"
        title="Discussion"
      >
        <Icon name="comment" />
      </a>
    );
  return (
    <button
      className="btn quiet icon disc-btn disc-wide"
      type="button"
      aria-label="Discussion"
      title="Discussion"
      aria-expanded={open}
      aria-controls="discussion"
      onClick={() => setOpen((shown) => !shown)}
    >
      <Icon name="comment" />
    </button>
  );
}
