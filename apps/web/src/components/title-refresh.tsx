"use client";
import { useEffect } from "react";
import { refreshInApp } from "../lib/navigation";

// Links without a title are looked up when they are saved (a slow site takes up to its 3 s
// deadline); for a link saved in the last minute, read the collection again twice so the titles
// that arrived replace the addresses. An older untitled link's lookup has finished: no rereads.
export function TitleRefresh({ untitled }: { untitled: boolean }) {
  useEffect(() => {
    if (!untitled) return;
    const timers = [2500, 6000].map((delay) => setTimeout(refreshInApp, delay));
    return () => timers.forEach(clearTimeout);
  }, [untitled]);
  return null;
}
