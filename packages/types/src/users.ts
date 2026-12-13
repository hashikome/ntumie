import type { IsoTimestamp } from "./envelope.js";

// The authenticated user's own profile (GET/PATCH /profile). `handle`/`hubId`
// describe the user's one hub; `hubId` is the client's entry point to every
// hub-scoped call.
export interface Profile {
  id: string;
  username: string;
  displayName: string;
  /** Private display preference: IANA timezone, or null for the viewer's device. */
  timeZone: string | null;
  handle: string | null;
  /** Backend-derived next eligible handle change; null when available or without a hub. */
  handleChangeAvailableAt: IsoTimestamp | null;
  hubId: string | null;
  hubName: string | null;
  /** Every collection in the hub, private ones included; null without a hub. */
  hubCollectionCount: number | null;
  email: string;
  hubDescription: string | null;
  image: string | null;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface UpdateProfileRequest {
  /** Stored lowercase, 3–20 letters/digits with single internal hyphens. */
  username?: string;
  hubName?: string;
  displayName?: string;
  /** Null restores Automatic (device timezone). */
  timeZone?: string | null;
  handle?: string;
  hubDescription?: string;
}

export interface HandleAvailability {
  handle: string;
  status: "available" | "current" | "invalid" | "reserved" | "taken";
}

export interface UsernameAvailability {
  username: string;
  status: HandleAvailability["status"];
  /** Available shortened spelling for an overlong draft; not a reservation. */
  suggestion?: string;
}
