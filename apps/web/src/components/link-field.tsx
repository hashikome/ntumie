"use client";
import { type LinkPreview, linkHostProblem } from "@ntumie/types";
import { useEffect, useRef, useState } from "react";
import { browserRead } from "../lib/browser-api";
import { captureUrl, publicHref, withScheme } from "../lib/validation";
import { Icon } from "./icon";

export type PreviewStatus = LinkPreview["status"] | "pending" | null;

// Why an address can't be saved, in the prototype's words (save.js parse); empty when it can.
export function linkProblem(value: string, origin: string): string {
  const typed = value.trim();
  if (!typed) return "";
  const href = captureUrl(withScheme(typed));
  if (!href) return "That is not a full link. Start it with https://";
  // A collection's own address is fine on any host (the app's origin may be localhost).
  if (publicHref(href, origin)) return "";
  const host = new URL(href).hostname;
  if (!host.includes(".") && host !== "localhost" && !host.startsWith("["))
    return "That is not a full link. Start it with https://";
  return linkHostProblem(host) === "example"
    ? "That address is kept for examples and tests, so it can't be saved."
    : "That address is not on the public web, so the people you share with couldn't open it.";
}

// A link to save: the address, and under it the page's title and site as soon as they are found (never
// typed). Start shows it as a labelled field; Save a link (`boxed`) as the prototype's box with the link
// icon and "Paste a link". A missing domain blocks Start; Save a link decides for itself (`onPreview`).
// Without JavaScript it is a plain URL field.
export function LinkField({
  id,
  label,
  initial,
  origin,
  boxed = false,
  error,
  onPreview,
  onEdit,
}: {
  id: string;
  label: string;
  initial?: string;
  origin: string;
  boxed?: boolean;
  /** An error the form found (an empty field on Save, a link already in the collection). */
  error?: string;
  onPreview?: (status: PreviewStatus, url: string) => void;
  /** The person changed the address (the form clears an error it set). */
  onEdit?: () => void;
}) {
  const [url, setUrl] = useState(initial ?? "");
  const [left, setLeft] = useState(Boolean(initial));
  const [preview, setPreview] = useState<{
    for: string;
    title: string | null;
    status: LinkPreview["status"];
    collection?: boolean;
  }>();
  const field = useRef<HTMLInputElement>(null);
  // An address typed before the page was ready is adopted, not reset.
  useEffect(() => {
    if (field.current?.value) setUrl(field.current.value);
  }, []);
  const href = publicHref(withScheme(url.trim()), origin);
  useEffect(() => {
    if (!href) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      browserRead<LinkPreview>(
        `/api/v1/link-preview?${new URLSearchParams({ url: href })}`,
        controller.signal,
      )
        .catch(() => null)
        .then((result) => {
          if (controller.signal.aborted) return;
          setPreview({
            for: href,
            title: result?.ok ? result.data.title : null,
            status: result?.ok ? result.data.status : "untitled",
            collection: result?.ok && result.data.collectionHint,
          });
        });
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [href]);
  const shown = preview?.for === href ? preview : undefined;
  useEffect(() => {
    onPreview?.(href ? (shown?.status ?? "pending") : null, href ?? "");
  }, [href, shown?.status, onPreview]);
  const problem = linkProblem(url, origin);
  const message =
    error ||
    (left && problem) ||
    (!boxed && shown?.status === "no_domain"
      ? "This address doesn't exist. Check it for typos."
      : "");
  useEffect(() => {
    field.current?.setCustomValidity(problem || (boxed ? "" : message));
  }, [problem, message, boxed]);
  const site = href ? new URL(href).hostname.replace(/^www\./, "") : "";
  const input = (
    <input
      ref={field}
      id={id}
      name="url"
      type={boxed ? "text" : "url"}
      inputMode="url"
      autoComplete={boxed ? "off" : "url"}
      required
      maxLength={2048}
      placeholder={boxed ? "Paste a link" : "https://"}
      defaultValue={initial}
      aria-invalid={message ? true : undefined}
      aria-describedby={message ? `${id}-error` : shown ? `${id}-preview` : undefined}
      onChange={(event) => {
        setUrl(event.target.value);
        onEdit?.();
      }}
      onBlur={() => setLeft(true)}
    />
  );
  if (boxed)
    return (
      <>
        <label className="sr-only" htmlFor={id}>
          {label}
        </label>
        <div className={`sv-box sv-link${message ? " bad" : ""}`}>
          <Icon name="link" />
          {input}
        </div>
        {message ? (
          <p className="sv-err" id={`${id}-error`} role="alert">
            {message}
          </p>
        ) : (
          href && (
            <div className="sv-preview" id={`${id}-preview`} aria-live="polite">
              <Icon name="link" />
              <div>
                <b>
                  {!shown
                    ? "Finding the title…"
                    : shown.status === "no_domain"
                      ? "No preview"
                      : (shown.title ?? site)}
                </b>
                <span>{shown?.collection ? "Collection" : site}</span>
              </div>
            </div>
          )
        )}
      </>
    );
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {input}
      {message ? (
        <p className="field-error" id={`${id}-error`} role="alert">
          {message}
        </p>
      ) : (
        href && (
          <div className="link-preview" id={`${id}-preview`} aria-live="polite">
            <span className="link-preview-mark" aria-hidden="true">
              {(shown?.title ?? site).charAt(0).toUpperCase()}
            </span>
            <span>
              <b>{shown ? (shown.title ?? site) : "Finding the title…"}</b>
              {shown?.collection ? (
                <span>Collection</span>
              ) : (
                (!shown || shown.title) && <span>{site}</span>
              )}
            </span>
          </div>
        )
      )}
    </div>
  );
}
