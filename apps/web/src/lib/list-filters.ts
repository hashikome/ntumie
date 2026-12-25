import { queryValue } from "./http";

/** A list's filters: the search, and each select's value ("" when not set). */
export type ListFilters = { q: string } & Record<string, string>;

/**
 * A list's filters as the page's address holds them: the search, then each select's value, kept only
 * when it is one of that select's choices (an unknown one would hide every row behind a choice the
 * select can't show).
 */
export function listFilters(
  query: Record<string, string | string[] | undefined>,
  selects: Record<string, readonly string[]>,
): ListFilters {
  const chosen = (name: string, allowed: readonly string[]) => {
    const value = queryValue(query[name], 64) ?? "";
    return allowed.includes(value) ? value : "";
  };
  return {
    q: queryValue(query.q, 200) ?? "",
    ...Object.fromEntries(
      Object.entries(selects).map(([name, allowed]) => [name, chosen(name, allowed)]),
    ),
  };
}
