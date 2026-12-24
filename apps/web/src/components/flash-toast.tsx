"use client";
import { useEffect, useState } from "react";
import { Toast } from "./toast";

const event = "flash-toast";
type Flash = { message: string; spoken: boolean };

/** A toast that outlives the page it was raised on (Delete collection, then Manage › Content). The
 * root layout stays mounted across a client navigation, so the message travels in memory: never in
 * the address, where a title would be logged, and never in browser storage. */
export function flashToast(message: string) {
  window.dispatchEvent(new CustomEvent<Flash>(event, { detail: { message, spoken: false } }));
}

/** Said to screen readers only, across a client navigation (prototype `say`): the page itself shows
 * what changed, as a team or a hub's people's action does. */
export function flashSay(message: string) {
  window.dispatchEvent(new CustomEvent<Flash>(event, { detail: { message, spoken: true } }));
}

export function FlashToast() {
  const [shown, setShown] = useState<{ message: string; at: number } | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => {
    let timer: number | undefined;
    const show = (e: Event) => {
      const { message, spoken } = (e as CustomEvent<Flash>).detail;
      if (!spoken) return setShown({ message, at: Date.now() });
      // Emptied first, so the same words said twice are announced twice.
      setSaid("");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setSaid(message), 30);
    };
    window.addEventListener(event, show);
    return () => {
      window.removeEventListener(event, show);
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <>
      {/* Keyed by when it was raised, so a second toast starts its own time on screen. */}
      {shown && <Toast key={shown.at} message={shown.message} />}
      <p className="sr-only" role="status" data-flash-said>
        {said}
      </p>
    </>
  );
}
