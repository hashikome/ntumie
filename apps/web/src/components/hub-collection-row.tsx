import type { HubCollectionRow } from "@ntumie/types";
import { readSettings } from "../lib/read-settings";
import { plural } from "../lib/words";
import { Icon } from "./icon";
import { Updated } from "./local-time";

// A collection's row in Manage (prototype manage.js content and overview): its title, with Held
// in Collections; then its read setting (there too) when it isn't public, its counts and when it was
// updated, in columns the rows share; Access (Manage › Access filtered to it) for those who run the hub.
export function HubCollectionLine({
  row,
  full = false,
  access = false,
}: {
  row: HubCollectionRow;
  full?: boolean;
  access?: boolean;
}) {
  const read = readSettings[row.visibility];
  return (
    <li className="mg-row ov-row">
      <span className="ov-title">
        <a href={`/c/${row.id}`}>{row.title}</a>
        {full && row.held && (
          <>
            {" "}
            <span className="mg-pill held">Held</span>
          </>
        )}
      </span>
      <span className="ov-facts">
        {full && row.visibility !== "public" && (
          <span className="hpill ov-read">
            <Icon name={read.icon} />
            {read.label}
          </span>
        )}
        {full && <span className="set-hint ov-links">{plural(row.links, "link")}</span>}
        <span className="set-hint ov-saves">{plural(row.saves, "save")}</span>
        <span className="set-hint ov-updated">
          <Updated at={row.updatedAt} />
        </span>
      </span>
      {access && (
        <a className="linkish" href={`/manage/access/${row.id}`}>
          Access
        </a>
      )}
    </li>
  );
}
