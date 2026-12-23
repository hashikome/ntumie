import "server-only";
import type { Profile, SessionView } from "@ntumie/types";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { failure, sessionCookie, unreadSessionDigest } from "./http";
import { serverRead } from "./server-api";

const readSessionResult = cache(async () => {
  if (!sessionCookie((await headers()).get("cookie") ?? "")) return failure("unauthorized", 401);
  return serverRead<SessionView>("/api/v1/session");
});

/** The signed-in person, or null: for what reads differently signed out (the layout, a hub page). */
export const readSession = cache(async (): Promise<SessionView | null> => {
  const result = await readSessionResult();
  return result.ok ? result.data : null;
});

/**
 * The signed-in person, for a page that needs one: signed out goes to sign in and back to `path`.
 * A session the API couldn't read (too many requests, an outage) isn't a signed-out one, so it
 * throws, and the error page says why instead of asking a signed-in person to sign in.
 */
export async function requireSession(path: string): Promise<SessionView> {
  const result = await readSessionResult();
  if (result.ok) return result.data;
  if (result.status === 401) redirect(`/sign-in?returnTo=${encodeURIComponent(path)}`);
  throw Object.assign(new Error("The session couldn't be read"), {
    digest: unreadSessionDigest(result),
  });
}

// Reads the profile directly (in parallel with the session read) when a session
// cookie exists; the API answers 401 for an invalid one.
export const readOwnProfileResult = cache(async () => {
  if (!sessionCookie((await headers()).get("cookie") ?? "")) return failure("unauthorized", 401);
  return serverRead<Profile>("/api/v1/profile");
});

export const readOwnProfile = cache(async () => {
  const result = await readOwnProfileResult();
  return result.ok ? result.data : null;
});
