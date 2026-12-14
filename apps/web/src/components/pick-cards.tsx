import type { Collection, SavedCollection, SharedCollection } from "@ntumie/types";
import { permalink } from "../lib/http";
import { plural } from "../lib/words";
import { Updated } from "./local-time";

type Pick = { item: Collection; role: "Yours" | "Contributor" | "Saved" };

/**
 * Pick up where you left off (prototype home.js): what you work on (the current hub's collections,
 * then those you contribute to) and what you saved and can still open, most recently updated first.
 */
export function pickUp(
  own: Collection[],
  shared: SharedCollection[],
  saved: SavedCollection[],
  count: number,
): Pick[] {
  const seen = new Set<string>();
  return [
    ...own.map((item) => ({ item, role: "Yours" as const })),
    ...shared
      .filter((item) => item.shareRole === "contributor")
      .map((item) => ({ item, role: "Contributor" as const })),
    ...saved.flatMap((item) => (item.available ? [{ item, role: "Saved" as const }] : [])),
  ]
    .filter(({ item }) => !seen.has(item.id) && Boolean(seen.add(item.id)))
    .sort((a, b) => b.item.updatedAt.localeCompare(a.item.updatedAt))
    .slice(0, count);
}

// Every card has the same slots (title, description, then its details at the foot) so a row lines
// up; the whole card opens the collection.
export function PickCards({ picks }: { picks: Pick[] }) {
  return (
    <ul className="picks">
      {picks.map(({ item, role }) => (
        <li key={item.id} className="pick">
          <a className="pick-t" href={permalink(item.id, item.linkKey)}>
            {item.title}
          </a>
          <p className="pick-d">{item.description ?? ""}</p>
          <div className="pick-foot">
            <p className="pick-m">
              {role} · Updated <Updated at={item.updatedAt} /> ·{" "}
              {plural(item.resourceCount ?? 0, "link")}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
