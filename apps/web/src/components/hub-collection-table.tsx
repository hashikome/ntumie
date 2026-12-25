import type { HubCollectionRow } from "@ntumie/types";
import { readSettings } from "../lib/read-settings";
import { plural, readerNumber } from "../lib/words";
import { Avatar } from "./avatar";
import { Icon } from "./icon";
import { Updated } from "./local-time";

/**
 * Manage › Collections as a table, as Drive's list and YouTube Studio's Content: Title (with Held),
 * Visibility (every row, public too), Owner (who started it), Updated, Size and Saves under their
 * headings. The whole row opens the collection (its toolbar has Manage access). Below 44rem each
 * row is its title, then its visibility and owner, then when, its size and its saves.
 */
export function HubCollectionTable({ rows }: { rows: HubCollectionRow[] }) {
  return (
    <div className="card mg-card ct-wrap">
      <table className="ct">
        <thead>
          <tr>
            <th scope="col">Title</th>
            <th scope="col">Visibility</th>
            <th scope="col">Owner</th>
            <th scope="col">Updated</th>
            <th scope="col" className="num">
              Size
            </th>
            <th scope="col" className="num">
              Saves
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const read = readSettings[row.visibility];
            return (
              <tr key={row.id}>
                <th scope="row">
                  <a href={`/c/${row.id}`}>{row.title}</a>
                  {row.held && (
                    <>
                      {" "}
                      <span className="mg-pill held">Held</span>
                    </>
                  )}
                </th>
                <td className="ct-read">
                  <Icon name={read.icon} />
                  {read.label}
                </td>
                <td className="ct-who">
                  {row.madeBy ? (
                    <>
                      <Avatar userId={row.madeBy.id} />
                      {row.madeBy.name}
                    </>
                  ) : (
                    "Deleted account"
                  )}
                </td>
                <td className="ct-when">
                  <Updated at={row.updatedAt} />
                </td>
                <td className="num">{plural(row.links, "link")}</td>
                <td className="num">
                  {readerNumber(row.saves)}
                  <span className="ct-unit">{row.saves === 1 ? " save" : " saves"}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
