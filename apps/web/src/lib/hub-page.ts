import { type HubSort, hubSorts } from "@ntumie/types";
import { type ApiPath, withCursor } from "./http";

/** The order a hub's list was asked for, Last updated unless it names another. */
export function hubSort(value: unknown): HubSort {
  return hubSorts.find((sort) => sort === value) ?? "updated";
}

/** A page of a hub's collections, in its order. */
export function hubListPath(path: ApiPath, sort: HubSort = "updated", cursor?: string): ApiPath {
  return withCursor(sort === "name" ? `${path}?sort=name` : path, cursor);
}
