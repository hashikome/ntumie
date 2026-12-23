"use client";
import { useEffect, useState } from "react";
import { Toast } from "./toast";

const event = "flash-toast";

/** A toast that outlives the page it was raised on (Delete collection, then Manage › Content). The
 * root layout stays mounted across a client navigation, so the message travels in memory: never in
 * the address, where a title would be logged, and never in browser storage. */
export function flashToast(message: string) {
  window.dispatchEvent(new CustomEvent<string>(event, { detail: message }));
}

export function FlashToast() {
  const [shown, setShown] = useState<{ message: string; at: number } | null>(null);
  useEffect(() => {
    const show = (e: Event) =>
      setShown({ message: (e as CustomEvent<string>).detail, at: Date.now() });
    window.addEventListener(event, show);
    return () => window.removeEventListener(event, show);
  }, []);
  // Keyed by when it was raised, so a second toast starts its own time on screen.
  return shown ? <Toast key={shown.at} message={shown.message} /> : null;
}
