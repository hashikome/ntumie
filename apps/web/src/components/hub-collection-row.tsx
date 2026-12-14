import type { HubCollectionRow } from "@ntumie/types";
import { readSettings } from "../lib/read-settings";
import { plural } from "../lib/words";
import { Icon } from "./icon";
import { Updated } from "./local-time";

// A collection's row in Manage (prototype manage.js content and overview): its title, then, in
// Collections, its read setting when it isn't public and Held; its counts and when it was updated;
// Access (Manage › Access filtered to it) for those who run the hub.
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
      <a href={`/c/${row.id}`}>{row.title}</a>
      {full &&
        (row.visibility === "public" ? (
          <span />
        ) : (
          <span className="hpill">
            <Icon name={read.icon} />
            {read.label}
          </span>
        ))}
      {full && row.held && <span className="mg-pill held">Held</span>}
      <span className="set-hint">
        {full && `${plural(row.links, "link")} · `}
        {plural(row.saves, "save")} · updated <Updated at={row.updatedAt} />
      </span>
      {access && (
        <a className="linkish" href={`/manage/access/${row.id}`}>
          Access
        </a>
      )}
    </li>
  );
}
