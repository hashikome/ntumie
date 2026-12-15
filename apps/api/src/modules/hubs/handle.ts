import { handleChangeDays } from "@ntumie/types";
import type { Prisma } from "../../generated/prisma/client";

// Shared hub-handle rules, used by both HubsService (rename) and the
// framework-free onboarding path (a first hub's handle). Kept as a
// plain module with no Nest/alias imports so the standalone better-auth
// instance can import it by relative path from the onboarding hook.

const HANDLE_MIN = 3;
const HANDLE_MAX = 60;
export const HANDLE_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Handles that would collide with API path segments or read confusingly as a
// public space identity (they must never be issued, including at sign-up).
// Format is enforced again by a DB CHECK constraint.
export const RESERVED_HANDLES = new Set([
  "api",
  "discover",
  "explore",
  "me",
  "hubs",
  "collections",
  "resources",
  "tags",
  "imports",
  "exports",
  "invitations",
  "auth",
  "admin",
  // Ntumie's own account and hub (the official guides).
  "ntumie",
]);

export function isReservedHandle(handle: string): boolean {
  return RESERVED_HANDLES.has(handle);
}

export function hasValidHandleFormat(handle: string): boolean {
  return handle.length >= HANDLE_MIN && handle.length <= HANDLE_MAX && HANDLE_RE.test(handle);
}

// Keep the SQL reserve_hub_handle trigger's interval in sync with this policy.
const HANDLE_CHANGE_COOLDOWN_MS = handleChangeDays * 86_400_000;
export function handleChangeAvailableAt(changedAt: Date | null | undefined): string | null {
  if (!changedAt) return null;
  const availableAt = new Date(changedAt.getTime() + HANDLE_CHANGE_COOLDOWN_MS);
  return availableAt.getTime() > Date.now() ? availableAt.toISOString() : null;
}

// A new hub's handle from its name (prototype createHub): its letters and digits as hyphenated
// words, cut at a whole word to about 18 characters, never shorter than 3.
export function handleStem(name: string): string {
  const full =
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "hub";
  const cut =
    full.length <= 18 ? full : full.slice(0, 19).replace(/-[^-]*$/, "") || full.slice(0, 18);
  return cut.padEnd(3, "0");
}

/**
 * A new hub's handle: the stem, else stem-2, stem-3 and so on. Never one in use or retired, a
 * reserved word, or another person's username, so @username stays its person's for their own hub.
 */
export async function freeHandle(
  db: Pick<Prisma.TransactionClient, "hubHandleReservation" | "user">,
  stem: string,
  ownerId: string,
): Promise<string> {
  for (let n = 1; n <= 1000; n++) {
    const handle = n === 1 ? stem : `${stem.slice(0, HANDLE_MAX - 5).replace(/-+$/, "")}-${n}`;
    if (isReservedHandle(handle)) continue;
    const [reserved, person] = await Promise.all([
      db.hubHandleReservation.findUnique({ where: { handle }, select: { handle: true } }),
      db.user.findUnique({ where: { username: handle }, select: { id: true } }),
    ]);
    if (!reserved && (!person || person.id === ownerId)) return handle;
  }
  throw new Error("Could not derive a unique hub handle");
}
