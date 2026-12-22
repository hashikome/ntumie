"use client";
import { useEffect, useRef } from "react";
import { submitForm } from "../lib/http";
import { viewSource } from "../lib/reading";

/**
 * A view of the collection for its hub's Analytics, sent once the page is visible: mount only after
 * the collection has loaded, never in metadata or prefetch. The hub's own people and contributors
 * are not counted (the API decides).
 */
export function CollectionView({ id, token }: { id: string; token?: string }) {
  const sent = useRef<string | null>(null);
  useEffect(() => {
    const send = () => {
      if (document.visibilityState !== "visible" || sent.current === id) return;
      sent.current = id;
      const body = new URLSearchParams({
        id,
        eventId: crypto.randomUUID(),
        source: viewSource(window.location, document.referrer),
      });
      if (token) body.set("token", token);
      // The same event id makes the retry count once.
      void submitForm("/forms/collection-view", body).then((result) => {
        if (!result.ok && (result.status === 0 || result.status >= 500))
          void submitForm("/forms/collection-view", body);
      });
    };
    send();
    document.addEventListener("visibilitychange", send);
    return () => document.removeEventListener("visibilitychange", send);
  }, [id, token]);
  return null;
}
