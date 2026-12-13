"use client";
import { useEffect, useState } from "react";

type Tone = "success" | "info";
const lifetime = 4500;

function dropNoticeFromUrl() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("notice") && !url.searchParams.has("saved")) return;
  url.searchParams.delete("notice");
  url.searchParams.delete("saved");
  url.searchParams.delete("wait");
  // Null state lets Next.js sync its router (see item-disclosure.tsx).
  window.history.replaceState(null, "", url);
}

// A server-rendered confirmation (from a ?notice= code). It sits in the fixed
// top region, clears itself and removes the code so a reload doesn't repeat it.
// Without JavaScript a CSS animation still fades it out.
// An action (Undo) makes the toast clickable; it stays its usual time on screen.
export function Toast({
  message,
  tone = "success",
  action,
}: {
  message: string;
  tone?: Tone;
  action?: { label: string; run: () => void };
}) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    // Clearing the code re-renders the route without it, so wait until the
    // toast has had its time on screen.
    const timer = window.setTimeout(() => {
      setVisible(false);
      dropNoticeFromUrl();
    }, lifetime);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <div className="toast-region">
      <output className={`toast ${tone}${action ? " with-action" : ""}`}>
        {message}
        {action && (
          <button
            className="linkish toast-action"
            type="button"
            onClick={() => {
              setVisible(false);
              action.run();
            }}
          >
            {action.label}
          </button>
        )}
      </output>
    </div>
  );
}
