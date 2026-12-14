"use client";
import type { CollectionImpact } from "@ntumie/types";
import { useEffect, useRef, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { submitForm } from "../lib/http";
import { plural } from "../lib/words";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";

// Delete collection (prototype openDelete): the shared popup card, its heading the question naming it, what
// goes with it, then Cancel and Delete in red. What it changes elsewhere is read when it opens: the
// API's impact token makes sure the delete is of what was shown.
export function DeleteCollection({
  id,
  title,
  links,
  signInHref,
}: {
  id: string;
  title: string;
  links: number;
  signInHref: string;
}) {
  const popover = "delete-collection";
  const [impact, setImpact] = useState<CollectionImpact | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const go = useRef<HTMLButtonElement>(null);
  // Delete takes focus once what it changes is known, as the prototype's popup focuses its verb;
  // until then it can't be pressed, so Cancel holds focus.
  useEffect(() => {
    const button = go.current;
    if (impact && button?.closest(":popover-open")?.contains(document.activeElement))
      button.focus();
  }, [impact]);
  // `notice` stays up through the read: why it was read again.
  const load = async (notice = "") => {
    setError(notice);
    const result = await browserRead<CollectionImpact>(
      `/api/v1/collections/${id}/impact`,
      AbortSignal.timeout(10000),
    );
    if (result.ok) setImpact(result.data);
    else setError("We couldn't check what this changes. Try again in a moment.");
  };
  const remove = async () => {
    if (!impact) return;
    setBusy(true);
    setError("");
    const result = await submitForm(
      "/forms/collection-edit",
      new URLSearchParams({ op: "delete", id, impactToken: impact.token }),
    );
    if (result.ok) return window.location.assign("/manage/collections?notice=collection-deleted");
    setBusy(false);
    if (result.status === 401) return window.location.assign(signInHref);
    if (result.code === "version_conflict")
      return load("Something changed since this opened. Check it again before deleting.");
    setError("We couldn't delete it. Try again in a moment.");
  };
  const others = impact?.referenceCount ?? 0;
  return (
    <>
      <button
        className="btn quiet icon"
        type="button"
        popoverTarget={popover}
        aria-label="Delete collection"
        title="Delete collection"
      >
        <Icon name="trash" />
      </button>
      <div
        id={popover}
        className="share-pop access-pop"
        popover="auto"
        role="dialog"
        aria-labelledby={`${popover}-h`}
        onToggle={(event) => {
          if ((event.nativeEvent as ToggleEvent).newState === "open") void load();
          else setImpact(null);
        }}
      >
        {/* No title band (prototype popup with a question): the question is its heading. */}
        <div className="share-head act-head">
          <h2 id={`${popover}-h`} className="act-q">
            Delete “{title}”?
          </h2>
          <button
            className="btn quiet icon"
            type="button"
            popoverTarget={popover}
            popoverTargetAction="hide"
            aria-label="Close"
          >
            <Icon name="x" />
          </button>
        </div>
        <p className="act-t">
          It leaves your hub with its {plural(links, "link")} and its discussion. People you shared
          it with lose access.
          {others > 0 && ` ${plural(others, "link")} to it in your other collections go too.`} This
          can't be undone.
        </p>
        {error && (
          <p className="share-error" role="alert">
            {error}
          </p>
        )}
        <div className="share-foot act-foot">
          <span />
          <span className="foot-end">
            <button
              className="btn quiet"
              type="button"
              popoverTarget={popover}
              popoverTargetAction="hide"
            >
              Cancel
            </button>
            <button
              ref={go}
              className="btn danger delete-go"
              type="button"
              disabled={busy || !impact}
              onClick={remove}
            >
              Delete
            </button>
          </span>
        </div>
      </div>
      <FocusOnOpen popover={popover} target=".act-foot .btn.quiet" />
    </>
  );
}
