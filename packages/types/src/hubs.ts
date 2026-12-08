import type { Collection } from "./collections.js";
import type { IsoTimestamp } from "./envelope.js";

// One hub per user (Google-Drive model): no memberships, no roles beyond the
// owner; sharing happens per collection (see collections.ts).
export interface HubSummary {
  id: string;
  handle: string;
  name: string;
  ownerName: string | null;
  owner: import("./envelope.js").PersonRef | null;
  description: string | null;
  publishedCollectionCount: number;
  /** Saves across the hub's published collections. */
  collectionSaves: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

/** A public hub as Discover lists it. */
export type HubCard = Omit<HubSummary, "createdAt" | "updatedAt">;

export interface HubPage {
  hub: HubSummary;
  collections: Collection[];
}
