"use client";
import { type CollectionImpact, hubDeletionDays } from "@ntumie/types";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { submitForm } from "../lib/http";
import { longDate } from "../lib/time";
import { plural } from "../lib/words";
import { popupName, useConfirm } from "./confirm-step";
import { flashToast } from "./flash-toast";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";

// Delete collection (prototype openDelete): the shared popup card, its heading the question naming it, what
// goes with it, then Cancel and Delete in red. What it changes elsewhere is read when it opens: the
// API's impact token makes sure the delete is of what was shown. A hub is never empty: its last
// collection offers its owner Delete both (the hub's 30 days, both restorable), and tells anyone
// else why it can't go.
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
  const router = useRouter();
  const [impact, setImpact] = useState<CollectionImpact | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const go = useRef<HTMLButtonElement>(null);
  // Delete both takes the hub too, so it asks Confirm it's you first, in this popup.
  const confirm = useConfirm();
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
  const last = impact?.lastInHub ?? null;
  const remove = async () => {
    if (!impact) return;
    setBusy(true);
    setError("");
    const body = new URLSearchParams({
      op: "delete",
      id,
      impactToken: impact.token,
      ...(last ? { withHub: "1" } : {}),
    });
    const result = await confirm.confirmed(() => submitForm("/forms/collection-edit", body));
    if (result.ok) {
      // As the prototype: Manage › Content, or Your home when the hub went too, with a toast that
      // names them.
      flashToast(
        last
          ? `${last.hubName} and “${title}” will be deleted on ${longDate(Date.now() + hubDeletionDays * 86_400_000)}`
          : `“${title}” deleted`,
      );
      // A client navigation keeps the layout, and with it the toast.
      return router.push(last ? "/home" : "/manage/content");
    }
    setBusy(false);
    if (result.status === 401) return window.location.assign(signInHref);
    if (result.code === "confirm_cancelled") return;
    if (result.code === "version_conflict" || result.code === "hub_never_empty")
      return load("Something changed since this opened. Check it again before deleting.");
    setError("We couldn't delete it. Try again in a moment.");
  };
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
        {...popupName(confirm.asking, `${popover}-h`)}
        onToggle={(event) => {
          if ((event.nativeEvent as ToggleEvent).newState === "open") void load();
          else {
            setImpact(null);
            confirm.cancel();
          }
        }}
      >
        {confirm.step}
        <div hidden={confirm.asking}>
          {/* No title band (prototype popup with a question): the question is its heading. */}
          <div className="share-head act-head">
            <h2 id={`${popover}-h`} className="act-q">
              {!last
                ? `Delete “${title}”?`
                : last.owner
                  ? `Delete “${title}” and ${last.hubName}?`
                  : `“${title}” is ${last.hubName}'s last collection`}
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
          {!last ? (
            <p className="act-t">
              It leaves your hub with its {plural(links, "link")} and its discussion. People you
              shared it with lose access. This can't be undone.
            </p>
          ) : last.owner ? (
            <p className="act-t">
              It's the hub's last collection, and a hub can't be empty, so the hub goes with it:{" "}
              {last.subscriberCount
                ? `its page, its handle and its ${last.subscriberCount === 1 ? "subscriber" : `${last.subscriberCount.toLocaleString("en")} subscribers`}`
                : "its page and its handle"}
              . Both are deleted on {longDate(Date.now() + hubDeletionDays * 86_400_000)}; until
              then you can restore them from the hub's page.
            </p>
          ) : (
            <p className="act-t">
              A hub can't be empty, so it goes only with the hub, and only its owner,{" "}
              {last.ownerName}, deletes a hub.
            </p>
          )}
          {error && (
            <p className="share-error" role="alert">
              {error}
            </p>
          )}
          <div className="share-foot act-foot">
            <span />
            {last && !last.owner ? (
              <span className="foot-end">
                <button
                  ref={go}
                  className="btn primary"
                  type="button"
                  popoverTarget={popover}
                  popoverTargetAction="hide"
                >
                  OK
                </button>
              </span>
            ) : (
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
                  {last ? "Delete both" : "Delete"}
                </button>
              </span>
            )}
          </div>
        </div>
      </div>
      <FocusOnOpen popover={popover} target=".act-foot .btn.quiet" />
    </>
  );
}
