import type { ManagedCollection, ManagedCollectionAction, OperatorAccount } from "@ntumie/types";
import { collectionActionPath } from "../lib/collection-action-path";
import { readSettings } from "../lib/read-settings";
import { shortIds } from "../lib/short-id";
import { teamRoleLabel } from "../lib/team-roles";
import { ActionPicker } from "./action-picker";
import { AppForm } from "./app-form";
import { AuditIdValue } from "./audit-identity";
import { LocalTime } from "./local-time";
import type { ManageRow } from "./manage-table";

const role = (a: OperatorAccount) => (a.teamRole ? teamRoleLabel[a.teamRole] : "Member");

export function accountsRows(items: OperatorAccount[]): ManageRow[] {
  return items.map((a) => ({
    id: a.id,
    content: (
      <tr key={a.id} className="account-row">
        <td data-label="Account">
          <div className="ops-account-identity">
            <AppForm action={`/manage/accounts/${a.id}`} method="get">
              <button type="submit" className="ops-primary account-open">
                {a.name || "Unnamed account"}
              </button>
            </AppForm>
            <span className="ops-secondary">{a.username}</span>
          </div>
        </td>
        <td data-label="Email">{a.email}</td>
        <td data-label="Role">{role(a)}</td>
        <td data-label="Status">
          <span className={`ops-status ${a.state}`}>
            {{ active: "Active", inactive: "Inactive", suspended: "Suspended" }[a.state]}
          </span>
        </td>
        <td data-label="Member since">
          <LocalTime at={a.createdAt} variant="international" />
        </td>
        <td data-label="Last login">
          {a.lastLoginAt ? (
            <LocalTime at={a.lastLoginAt} variant="international" />
          ) : (
            "Not recorded"
          )}
        </td>
        <td data-label="Sessions">{a.sessions}</td>
      </tr>
    ),
  }));
}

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
