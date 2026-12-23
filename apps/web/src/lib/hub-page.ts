import { type HubSort, hubSorts, maxSearchLength } from "@ntumie/types";
import { type ApiPath, queryValue, withCursor } from "./http";

/** A hub's list as it was asked for: its order (Last updated unless another is named) and Find's words. */
export type HubListQuery = { sort: HubSort; q: string };

export function hubListQuery(query: Record<string, string | string[] | undefined>): HubListQuery {
  return {
    sort: hubSorts.find((sort) => sort === query.sort) ?? "updated",
    q: (queryValue(query.q) ?? "").trim().slice(0, maxSearchLength),
  };
}

/** The list's own parameters, for an address (only those that differ from the default). */
export function hubListParams({ sort, q }: HubListQuery): Record<string, string> {
  return { ...(sort === "name" ? { sort } : {}), ...(q ? { q } : {}) };
}

/** A page of a hub's collections, in its order and narrowed by Find. */
export function hubListPath(
  path: ApiPath,
  list: HubListQuery = { sort: "updated", q: "" },
  cursor?: string,
): ApiPath {
  const params = new URLSearchParams(hubListParams(list));
  return withCursor((params.size ? `${path}?${params}` : path) as ApiPath, cursor);
}
