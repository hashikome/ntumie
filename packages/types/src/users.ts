import type { IsoTimestamp } from "./envelope.js";

// The authenticated person's own profile (GET/PATCH /profile). A hub's profile is its own
// (HubProfile, Manage › Hub › Profile).
export interface Profile {
  id: string;
  username: string;
  displayName: string;
  /** Private display preference: IANA timezone, or null for the viewer's device. */
  timeZone: string | null;
  email: string;
  image: string | null;
  /** 0 shows their Gravatar if they have one; Shuffle counts up through Ntumie's drawn portraits. */
  pictureSeed: number;
  /** After a Shuffle: they have a Gravatar for their verified email, which Account offers back. */
  gravatar: boolean;
  /**
   * The hubs this person owns that have managers or editors: each is handed over or deleted before
   * the account is deactivated or deleted (ADR-0079).
   */
  handOver: { id: string; name: string; handle: string }[];
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

/** Account's picture: the next drawn portrait, or back to their Gravatar. */
export interface ProfilePictureRequest {
  use: "shuffle" | "gravatar";
}

export interface UpdateProfileRequest {
  /** Stored lowercase, 3–20 letters/digits with single internal hyphens. */
  username?: string;
  displayName?: string;
  /** Null restores Automatic (device timezone). */
  timeZone?: string | null;
}

export interface UsernameAvailability {
  username: string;
  status: "available" | "current" | "invalid" | "reserved" | "taken";
  /** Available shortened spelling for an overlong draft; not a reservation. */
  suggestion?: string;
}
