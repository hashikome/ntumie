import type { ManagedCollection, ManagedCollectionAction } from "@ntumie/types";
import { collectionActionPath } from "../lib/collection-action-path";
import { readSettings } from "../lib/read-settings";
import { shortIds } from "../lib/short-id";
import { ActionPicker } from "./action-picker";
import { AuditIdValue } from "./audit-identity";
import { LocalTime } from "./local-time";
import type { ManageRow } from "./manage-table";

const collectionActionLabels: Record<ManagedCollectionAction, string> = {
  open: "View",
  edit: "Edit",
  add_link: "Add a link",
  share: "Share",
  delete: "Delete",
  hold: "Hold distribution",
  release: "Release hold",
};
export function managedCollectionsRows(items: ManagedCollection[]): ManageRow[] {
  const ids = shortIds(items.map((item) => item.id));
  return items.map((c) => ({
    id: c.id,
    content: (
      <tr key={c.id} className="collection-row">
        <td data-label="Collection">
          <ActionPicker
            label={`Actions for ${c.title ?? c.id}`}
            name={c.title ?? "Held collection"}
            options={c.availableActions.map((value) => ({
              href: collectionActionPath(c.id, value),
              label: collectionActionLabels[value],
            }))}
          />
          <span className="ops-secondary">
            <AuditIdValue id={c.id} kind="Collection" display={ids.get(c.id)} />
          </span>
        </td>
        <td data-label="Hub">@{c.hubHandle}</td>
        <td data-label="Visibility">
          {c.visibility ? readSettings[c.visibility].label : "Not available"}
        </td>
        <td data-label="Status">{c.held ? "On hold" : "Active"}</td>
        <td data-label="Updated">
          {c.updatedAt ? <LocalTime at={c.updatedAt} variant="international" /> : "—"}
        </td>
      </tr>
    ),
  }));
}
