# Attribution and activity

Status: the API's attribution is implemented, and the bar's Contributors list shows who can edit
by role ([ADR-0079](../engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md)); the
reader shows no per-item credit and there is no per-collection history page. Manage's
hub audit view is implemented but provisional; notes and blocking are planned. Decision:
[ADR-0015](../engineering-decisions/0015-attribution-from-activity-records.md).

Audit strategy and redesign are deferred to a dedicated milestone after
fundamental operations ([ADR-0020](../engineering-decisions/0020-logging-after-core-operations.md)).
The existing attribution contract continues. Its use of audit rows
does not settle the future relationship between activity and audit evidence.

The [bounded effect contract](../engineering-decisions/0021-bounded-audit-effects.md)
captures actual changes for core management operations below.

## Activity entries

Content-category records in `audit_logs` are the append-only source for attribution and hub audit. Each
entry records the hub, actor, action, target IDs and database time in the same
transaction as the change. It contains no names, emails, tokens or authored text.

Read-setting, direct-access and invitation entries also retain nullable
`beforeState`, `afterState` and `outcome` columns, exposed as `effect` (or null) in
the hub audit API. State values are validated per action: the read setting
(`collection.visibility_changed`: public, link or private) and the share role (or
none). Outcome distinguishes
success from no change. The mutation's locked state supplies the evidence;
audit failure rolls back the operation. Generic field diffs are not captured.
Historical entries and uncovered actions keep null effects.

Implemented actions cover collection creation/details/read setting/deletion, Reset
link (`link.reset`), direct shares and invitations (`share.invited`,
`share.invitation_changed`, `share.invitation_revoked`), item
additions/updates/removal/reorder/import, discussion moderation and answer selection, hub name/handle changes,
hub people (`hub.member_*`: invited, invitation resent or revoked, joined, role changed, removed,
left; a role change records the manager/editor before and after), and audit reads. `auditActions`
in `packages/types/src/audit.ts` defines the contract.
An import is audited when it completes (`import.complete`) and when it is undone (`import.undo`),
and a hub's export when it is made (`collections.export`), each with what it held as counts
([ADR-0021](../engineering-decisions/0021-bounded-audit-effects.md));
notes and blocking add events when those workflows ship.

## Attribution and history

- Collections return their immutable creator. Attribution grants no access.
- Resources return `addedBy`; `addedByUserId` is a read-efficient projection
  of the creating action. Unknown authorship stays null rather than fabricated.
- The collection's part of the bar shows who can edit it (`keepers`, by role, not from
  activity): the hub's owner, managers and editors, then the collection's own contributors. Up to
  three avatars, every username in the button's label, opening a Contributors list of avatar,
  username and role rows; a username links to the oldest hub its person owns, else it is plain
  text. Never show display names.
- The owner reads a collection's record in Manage's audit log. Optional
  `resource_id` has no cascading foreign key, so deleting an item cannot erase its
  history.

`PersonRef` uses `{ userId, username }`; people appear as plain-text usernames
(a person has no page), without names or email. A person needs no hub to receive
attribution. See [people and hubs](people-and-hubs.md).

## Unified audit timeline

`GET /api/v1/manage/audit` returns the authorized timeline and records its own
reads. Content history is restricted to the reader's current hub (everyone's events for
its owner and managers, an editor's own); own authentication
events and permitted service evidence share the same model and endpoint. Hub audit has no automatic expiry; deletion
and retention requirements are tracked in [SECURITY.md](../SECURITY.md).

[Manage › Audit log](manage-workspace.md) presents this history across the hub
with Load more, one Search field for displayed row content, Kind and When.
Search matches current actor labels/IDs, actions, target IDs, the hub's own
collection titles, outcomes and recorded changes within the reader's feed before
pagination.

The log is for actions that change something: the API leaves successful routine
reads out unless a request asks with `include=reads`, and the Manage page never
asks. Selecting a specific read action still finds those reads. The filter
precedes pagination and is part of cursor scope.
Read events are still recorded, for an investigation or an export. Rows show the actual collection/item/invitation
target, affected share recipient, known effects and results. Missing historical
details are explicitly labelled. Timestamps show local `YYYY-MM-DD HH:mm:ss`;
the no-JavaScript fallback is labelled UTC. Current usernames accompany stable IDs.
The date range follows those same local days, with UTC as the native fallback.
