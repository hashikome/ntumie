import type { ViewSource } from "@ntumie/types";
import { sendFormBeacon } from "./http";

// The last two in-app addresses (path and query), kept in memory as pages change, never stored:
// the document's referrer carries only the origin (`strict-origin`), and moving inside the app
// doesn't change it.
const trail: string[] = [];

/** Remember the address the reader has just reached (`PageTrail`, in the root layout). */
export function notePage(address: string) {
  if (trail.at(-1) === address) return;
  trail.push(address);
  if (trail.length > 2) trail.shift();
}

/**
 * Where a collection's reader came from, as a category only: a shared link (it carries `via`),
 * Discover, a search (Discover's or a hub's), a hub's page, else another site or none. The address
 * itself is never sent.
 */
export function viewSource(location: Pick<Location, "pathname" | "search">): ViewSource {
  if (new URLSearchParams(location.search).has("via")) return "shared";
  const query = new URLSearchParams(location.search).toString();
  const here = query ? `${location.pathname}?${query}` : location.pathname;
  const from = trail.at(-1) === here ? trail.at(-2) : trail.at(-1);
  if (!from) return "other";
  const url = new URL(from, "https://ntumie.invalid");
  if (url.pathname === "/discover" || url.pathname.startsWith("/discover/"))
    return url.searchParams.get("q") ? "search" : "discover";
  if (/^\/h\/[^/]+\/search/.test(url.pathname)) return "search";
  if (url.pathname.startsWith("/h/") || url.pathname.startsWith("/@")) return "hub";
  return "other";
}

/** A click on a collection's link, counted as the reader leaves; the link itself stays direct. */
export function sendLinkClick(resourceId: string, token?: string) {
  const body = new URLSearchParams({ id: resourceId, eventId: crypto.randomUUID() });
  if (token) body.set("token", token);
  // Best effort: counting never delays or blocks opening the link.
  sendFormBeacon("/forms/link-click", body);
}
