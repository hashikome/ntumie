import type { HubCollectionRow } from "@ntumie/types";
import { readerPlural } from "../lib/words";
import { Updated } from "./local-time";

// A collection's row in Overview's latest collections (prototype manage.js overview): its title, its
// views over 28 days, saves and when it was updated, in columns the rows share; Analytics (filtered
// to it) for those who run the hub. Manage › Collections is a table (hub-collection-table.tsx).
export function HubCollectionLine({
  row,
  analytics = false,
}: {
  row: HubCollectionRow;
  analytics?: boolean;
}) {
  return (
    <li className="mg-row ov-row">
      <span className="ov-title">
        <a href={`/c/${row.id}`}>{row.title}</a>
      </span>
      <span className="ov-facts">
        {row.views28 !== undefined && (
          <span className="set-hint ov-views">{readerPlural(row.views28, "view")}</span>
        )}
        <span className="set-hint ov-saves">{readerPlural(row.saves, "save")}</span>
        <span className="set-hint ov-updated">
          <Updated at={row.updatedAt} />
        </span>
      </span>
      {analytics && (
        <a className="linkish" href={`/manage/analytics/${row.id}`}>
          Analytics
        </a>
      )}
    </li>
  );
}
