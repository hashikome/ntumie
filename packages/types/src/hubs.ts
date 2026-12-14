import type { Collection } from "./collections.js";
import type { IsoTimestamp } from "./envelope.js";

// A hub holds collections under one name; a person may have a role in several (ADR-0079), and
// sharing also happens per collection (see collections.ts).
export interface HubSummary {
  id: string;
  handle: string;
  name: string;
  description: string | null;
  publicCollectionCount: number;
  /** Saves across the hub's public collections. */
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

/** How a hub's collections are ordered: most recently updated first, or by name. */
export const hubSorts = ["updated", "name"] as const;
export type HubSort = (typeof hubSorts)[number];

/** The longest hub name Start a hub takes. */
export const maxHubNameLength = 60;

/** Start a hub: the hub and its first collection, made together (a hub is never empty). */
export interface StartHubRequest {
  name: string;
  firstCollection: {
    url: string;
    /** Left out, the collection is named with today's date. */
    title?: string;
    visibility?: import("./common.js").Visibility;
  };
}
export interface StartHubResult {
  hubId: string;
  handle: string;
  name: string;
  collectionId: string;
}

/** Choose the hub the person is in (POST /me/current-hub). */
export interface CurrentHubRequest {
  hubId: string;
}
