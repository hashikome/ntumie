# Attribution and activity

Status: the API's attribution and the bar's Contributors list are implemented; the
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
and audit reads. `auditActions` in `packages/types/src/audit.ts` defines the
contract; its `contentActions` subset defines who counts as a contributor.
Notes, blocking and reviewed-import commits add events when those workflows ship.

## Attribution and history

- Collections return their immutable creator and contributors: up to five
  people, most recent first, plus the total. Attribution grants no access.
- Resources return `addedBy`; `addedByUserId` is a read-efficient projection
  of the creating action. Unknown authorship stays null rather than fabricated.
- The collection's part of the bar shows its contributors: up to three avatars,
  with every username in the button's label, opening a Contributors list of
  avatar + username rows. Names are plain text (a person has no page). Never
  show display names.
- The owner reads a collection's record in Manage's audit log. Optional
  `resource_id` has no cascading foreign key, so deleting an item cannot erase its
  history.

`PersonRef` uses `{ userId, username }`; people appear as plain-text usernames
(a person has no page), without names or email. A person needs no hub to receive
attribution. See [people and hubs](people-and-hubs.md).

## Unified audit timeline

`GET /api/v1/manage/audit` returns the authorized timeline and records its own
reads. Content history is restricted to the signed-in owner's hub; own authentication
events and permitted service evidence share the same model and endpoint. Hub audit has no automatic expiry; deletion
and retention requirements are tracked in [SECURITY.md](../SECURITY.md).

[Manage › Audit Log](manage-workspace.md) presents this history across the hub
with Load more, one Search field for displayed row content, Action and From/To
dates. Search matches current actor labels/IDs, actions, target IDs, outcomes
and recorded changes within the owner's feed before pagination.

The log is for actions that change something: the API leaves successful routine
reads out unless a request asks with `include=reads`, and the Manage page never
asks. Selecting a specific read action still finds those reads. The filter
precedes pagination and is part of cursor scope.
Read events are still recorded, for an investigation or an export. Rows show the actual collection/item/invitation
target, affected share recipient, known effects and results. Missing historical
details are explicitly labelled. Timestamps show local `YYYY-MM-DD HH:mm:ss`;
the no-JavaScript fallback is labelled UTC. Current usernames accompany stable IDs.
The date range follows those same local days, with UTC as the native fallback.
