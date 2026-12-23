"use client";
import { useRef, useState } from "react";

// Import's drop area: a file dropped on it, or chosen, is sent at once. Without a script the file is
// chosen and sent with the button.
export function ImportDrop({ hubId }: { hubId: string }) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState(false);
  const send = () => {
    if (!input.current?.files?.length) return;
    setSending(true);
    form.current?.requestSubmit();
  };
  return (
    <form
      ref={form}
      action="/forms/import-start"
      method="post"
      encType="multipart/form-data"
      className="tf-upload"
    >
      <input type="hidden" name="hubId" value={hubId} />
      <input
        ref={input}
        className="sr-only"
        type="file"
        id="imp-file"
        name="file"
        accept=".html,.htm,.csv,text/html,text/csv"
        onChange={send}
      />
      <label
        className={`tf-drop${over ? " over" : ""}`}
        htmlFor="imp-file"
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (input.current && event.dataTransfer.files.length) {
            input.current.files = event.dataTransfer.files;
            send();
          }
        }}
      >
        <span>
          <b>{sending ? "Reading the file…" : "Drop the file here, or choose it"}</b>
          <small>Browser bookmarks (HTML) or CSV, up to 5,000 links</small>
        </span>
      </label>
      <noscript>
        <button className="btn primary" type="submit">
          Read the file
        </button>
      </noscript>
    </form>
  );
}
