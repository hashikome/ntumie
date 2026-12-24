"use client";
import type { CreatedShareEntry, ShareDestination, ShareRequest, ShareTarget } from "@ntumie/types";
import { type MouseEvent, useEffect, useId, useRef, useState } from "react";
import { submitForm } from "../lib/http";
import { refreshInApp } from "../lib/navigation";
import { BrandMark } from "./brand-mark";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";
import { Toast } from "./toast";

const phone = () => matchMedia("(max-width: 47.99rem)").matches;

// Share as one popup (prototype appsAndLink, shareTo): the apps first, each its own mark in the ink's
// colour, then the link with the blue Copy, the main action. On a phone, the phone's own share sheet
// opens instead. Signed in, every share is recorded with where it went (Analytics' By where), and
// Copy hands out a tracked link (`via`), so opens are counted. A popover and plain links: it opens and
// the apps work without a script; Copy needs one (the link can be selected).
export function SharePopup({
  title,
  url,
  text,
  target,
  token,
  apps: withApps = true,
  note,
  className = "btn quiet share-btn",
  label = "Share",
  icon = true,
  resetLink,
}: {
  /** What is shared, named in the popup's heading. */
  title: string;
  /** The page's full address. */
  url: string;
  /** The words the apps start with. */
  text: string;
  /** Signed in: copying records a share entry and copies its tracked link. */
  target?: ShareTarget;
  /** A link-only collection's key, for the share entry. */
  token?: string;
  /** The apps (left out for a collection only people with access can open). */
  apps?: boolean;
  /** A line under the link (who can open it). */
  note?: string;
  className?: string;
  label?: string;
  /** The share icon before the label (About's band button is words only). */
  icon?: boolean;
  /** The owner of a link-only collection: Reset link makes a new one (prototype). */
  resetLink?: { collectionId: string; returnTo: string };
}) {
  const id = useId().replace(/:/g, "");
  const popover = `share-${id}`;
  const operationId = useRef<string | null>(null);
  const [link, setLink] = useState(url);
  // A reset link arrives as a new address after the page refreshes.
  useEffect(() => setLink(url), [url]);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [copies, setCopies] = useState(0);
  const open = (event: MouseEvent<HTMLButtonElement>) => {
    if (!phone() || typeof navigator.share !== "function") return;
    // The phone's own share sheet in place of the popup; if the browser refuses it (not the person
    // closing it), the popup opens instead.
    event.preventDefault();
    const button = event.currentTarget;
    navigator.share({ title, text, url }).then(
      () => void record("native"),
      (error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        button.ownerDocument.getElementById(popover)?.showPopover();
      },
    );
  };
  /** A share entry, signed in, saying where it went; Copy keeps one operation across its retries. */
  const record = async (destination: ShareDestination, operation = crypto.randomUUID()) => {
    if (!target) return null;
    const body = new URLSearchParams({
      ...target,
      operationId: operation,
      destination,
    } satisfies ShareRequest & { destination: ShareDestination });
    if (token) body.set("token", token);
    return submitForm<CreatedShareEntry>("/forms/share-create", body);
  };
  const copy = async () => {
    setBusy(true);
    try {
      let shared = link;
      if (target && link === url) {
        operationId.current ??= crypto.randomUUID();
        const result = await record("copy_link", operationId.current);
        if (result?.ok) {
          shared = result.data.resource.url;
          setLink(shared);
        }
      }
      try {
        await navigator.clipboard.writeText(shared);
        setCopied(true);
        setCopies((n) => n + 1);
      } catch {
        // The browser refused the clipboard: the link is selected to copy by hand.
        setStatus("Select the link and copy it.");
        const field = document.getElementById(`${popover}-url`);
        if (field instanceof HTMLInputElement) field.select();
      }
    } finally {
      setBusy(false);
    }
  };
  const apps = [
    {
      name: "WhatsApp",
      destination: "whatsapp",
      href: `https://wa.me/?${new URLSearchParams({ text: `${text} ${url}` })}`,
      mark: <BrandMark name="whatsapp" />,
    },
    {
      name: "X",
      destination: "x",
      href: `https://x.com/intent/post?${new URLSearchParams({ text, url })}`,
      mark: <BrandMark name="x" />,
    },
    {
      name: "LinkedIn",
      destination: "linkedin",
      href: `https://www.linkedin.com/sharing/share-offsite/?${new URLSearchParams({ url })}`,
      mark: <BrandMark name="linkedin" />,
    },
    {
      name: "Email",
      destination: "email",
      href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text}\n${url}`)}`,
      mark: <Icon name="email" />,
    },
  ] satisfies {
    name: string;
    destination: ShareDestination;
    href: string;
    mark: React.ReactNode;
  }[];
  return (
    <>
      <button className={className} type="button" popoverTarget={popover} onClick={open}>
        {icon && <Icon name="share" />}
        <span className="share-label">{label}</span>
      </button>
      <div
        id={popover}
        className="share-pop card"
        popover="auto"
        role="dialog"
        aria-labelledby={`${popover}-h`}
      >
        <div className="share-head">
          <h2 id={`${popover}-h`}>Share “{title}”</h2>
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
        {withApps && (
          <div className="app-row">
            {apps.map((app) => (
              <a
                key={app.name}
                className="app-btn"
                href={app.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Share on ${app.name}`}
                onClick={() => void record(app.destination)}
              >
                <span className="app-ico">{app.mark}</span>
                <span>{app.name}</span>
              </a>
            ))}
          </div>
        )}
        <div className="link-box">
          <label className="sr-only" htmlFor={`${popover}-url`}>
            Link to “{title}”
          </label>
          <input
            id={`${popover}-url`}
            value={link}
            readOnly
            onFocus={(event) => event.target.select()}
          />
          <button className="btn primary share-copy" type="button" onClick={copy} disabled={busy}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        {/* A div, not a p: it may hold the Reset link form. */}
        {note && (
          <div className="share-note">
            {note}{" "}
            {resetLink && (
              <form
                className="inline-form"
                action="/forms/link-reset"
                method="post"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const result = await submitForm<unknown>(
                    "/forms/link-reset",
                    new URLSearchParams({
                      id: resetLink.collectionId,
                      returnTo: resetLink.returnTo,
                    }),
                  );
                  setStatus(
                    result.ok
                      ? "New link made. The old link no longer works."
                      : "The link couldn't be reset. Try again.",
                  );
                  if (result.ok) refreshInApp();
                }}
              >
                <input type="hidden" name="id" value={resetLink.collectionId} />
                <input type="hidden" name="returnTo" value={resetLink.returnTo} />
                <button className="linkish" type="submit">
                  Reset link
                </button>
              </form>
            )}
          </div>
        )}
        <p className="share-note" role="status">
          {status}
        </p>
      </div>
      <FocusOnOpen popover={popover} target=".share-copy" />
      {copies > 0 && <Toast key={copies} message="Link copied" />}
    </>
  );
}
