import type { ViewSource } from "@ntumie/types";
import { sendFormBeacon } from "./http";

/**
 * Where a collection's reader came from, as a category only: a shared link (it carries `via`),
 * Ntumie's Discover, search or a hub page, else another site or none. The referrer itself is never
 * sent.
 */
export function viewSource(location: Location, referrer: string): ViewSource {
  if (new URLSearchParams(location.search).has("via")) return "shared";
  let from: URL;
  try {
    from = new URL(referrer);
  } catch {
    return "other";
  }
  if (from.origin !== location.origin) return "other";
  if (from.pathname === "/discover" || from.pathname.startsWith("/discover/")) return "discover";
  if (from.pathname === "/search") return "search";
  if (from.pathname.startsWith("/h/")) return "hub";
  return "other";
}

/** A click on a collection's link, counted as the reader leaves; the link itself stays direct. */
export function sendLinkClick(resourceId: string, token?: string) {
  const body = new URLSearchParams({ id: resourceId, eventId: crypto.randomUUID() });
  if (token) body.set("token", token);
  // Best effort: counting never delays or blocks opening the link.
  sendFormBeacon("/forms/link-click", body);
}
