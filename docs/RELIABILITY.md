# Reliability

## Idempotency

- Background jobs are idempotent; consumers assume at-least-once delivery.
- URL capture deduplicates by canonical URL hash, so repeated captures of the
  same resource converge instead of duplicating.

## Concurrency

- Collection and resource updates use version checks (optimistic
  concurrency); stale writes fail with `409` rather than overwriting.
- Reorder writes use the two-pass temporary-offset transaction to respect the
  unique `(collection, position)` constraint without transient conflicts.

- Reviewed import edits carry a draft revision; stale mutations fail with 409.
  Commit takes at most 100 ready rows under the authority transaction, rechecks
  owner access, and atomically writes collections, sections, resources,
  audit entries and immutable import receipts. Failures/pending rows remain in
  the draft; a database or audit failure rolls back the whole batch. Completed
  replay imports zero rows. Source order within each import group survives later repairs and batches.
  Bookmark collections place direct links before child references and then flat
  sections; sibling references keep source order across partial commits. Separate
  source folders sharing a destination also retain their relative order.
  Import batches plan all section/resource insertions against one snapshot per
  destination collection. Existing resources move through collision-free temporary
  positions with two bulk writes, then receive final positions and one version
  increment. This bounds position-shift queries independently of the number of
  repaired folders and preserves atomic rollback and unique positions.
- Draft expiry runs every minute in the worker, deleting at most 100 expired
  drafts under the authority lock. Draft removal never deletes imported resources.
  Lookup requests share durable metadata jobs; no network fetch holds this lock.
- Sign-in flow issuance and resend eligibility are separate timestamps. A
  refused resend preserves issuance/expiry and stores the server cooldown as
  a retry deadline, including waits longer than the normal resend interval.

## Jobs And Queues

- Email uses an encrypted PostgreSQL transactional outbox relayed to BullMQ,
  with delivery in a separate worker process. PostgreSQL stays authoritative;
  Redis dispatches opaque outbox IDs and is never the source of truth.
- Link-metadata lookups use durable `link_metadata` rows, leases and BullMQ
  dispatch; network fetches stay outside the authority transaction.
- Deleted hubs are purged by the API's maintenance tick once their 30 days pass:
  at most 25 a run, each in its own authority transaction that locks the hub and
  checks its deadline again (a Restore that won the race keeps it), so a rerun is a
  no-op; each purge is a deployment operation in the audit.
- Exports are synchronous (programmatic renderers, file in the response) and
  do not queue.
- Notices are written in their event's transaction (a publish reaches every unmuted subscriber in
  one statement, once, guarded by `collections.published_at`), so an event never commits without
  its notices ([ADR-0082](engineering-decisions/0082-notifications-are-stored-events.md)).
- Reading beacons are idempotent: each carries a random event id recorded once in `reading_events`
  (`createMany` with `skipDuplicates`) before its daily row is incremented by one upsert, so a
  retried view or click counts once
  ([ADR-0083](engineering-decisions/0083-first-party-reading-counts.md)). A failed beacon is
  dropped; counting never delays reading or opening a link.
- Queue Redis (when production-shaped) runs with AOF persistence and
  `noeviction`, and is never reused as a cache.
- Email delivery includes leases, bounded retries, crash recovery, terminal
  failure handling, and credential-retention cleanup. Provider success and
  database bookkeeping are separate outcomes; an external send is not an
  exactly-once database transaction. See `docs/design-docs/transactional-email.md`.
- Tests of relays and workers require disposable databases and queue namespaces;
  never let a test relay claim development work or erase a shared queue.

## Data

- PostgreSQL 18 is the single source of truth. `timestamptz` UTC everywhere;
  `created_at` is the authoritative audit timestamp (never inferred from
  UUIDv7 values).
- Schema changes go through reviewed Prisma migrations
  (`docs/runbooks/migrations.md`); database objects that Prisma cannot model
  live in migration SQL and must never be dropped by an auto-generated diff.
- Production databases get off-host backups with tested restores before
  launch (`docs/design-docs/infra-deployment.md`).

## Audit and abuse budgets

- Sensitive collection management commits its audit row atomically; audit
  failure rolls back the action. History remains in its original hub.
- Request budgets use atomic PostgreSQL upsert/count rollover across replicas.
  Store failure is fail-closed (503); dependency probes bypass the budget.
  Contact support's budget is 3 a day per source.
- Daily counters in `request_budgets` (the same upsert) bound mail: 10 sharing
  emails per account per UTC day, spent in the transaction that queues them so a
  refused batch queues and counts nothing; and Ntumie's daily mail share, with 5
  reserved for support, charged once per email however many delivery tries
  (`email_outbox.charged_at`) ([transactional email](design-docs/transactional-email.md)).
- The plan's read-only rule is checked inside the transaction that adds people or
  accepts an invitation (`requireUnlocked`), so a refused acceptance keeps the
  invitation.
- Every minute each API replica removes at most 1,000 counters expired for
  more than a day using `SKIP LOCKED`; maintenance failure emits a sanitized
  event and retries on the next interval. No overlapping maintenance per
  process. Monitor backlog before raising limits or public traffic.
- Auth audit records expire after 90 days; delivery metadata expires after
  30 days; the team's events expire after 2 years (730 days). Content audit has no automatic
  expiry. Notices expire after 90 days; daily reading counts and daily subscriber totals after
  180 days; beacon event ids after 2 days. Thirty days after Leave Ntumie or the admin's Deactivate, the maintenance job deletes the
  account (at most 25 a run, each in its own transaction that locks the person and checks again),
  erasing their comments (one others answered stays as a "[deleted]" placeholder) and leaving
  their other contributions without a name, and queues its removal at the sign-in service in
  the same transaction (`pending_removals`), retried with a growing wait until it answers; retained
  audit identities do not cascade. Review the retention policy before public exposure; see
  [service operations](design-docs/service-operations.md#the-30-day-deletion).

## Service operations

The [Ntumie team's contract](design-docs/service-operations.md) is implemented.
Account restrictions, the revocation of sessions, team roles and invitations, and audit writes
commit atomically under the authority lock. Content holds
serialize with read-setting, resource-reference and sharing mutations. Actions
use expected versions and scoped operation IDs; stale/conflicting submissions
fail safely. The web never retries uncertain network outcomes automatically;
sign-in can resume an explicitly submitted action once for its original
account and operation ID ([interrupted actions](design-docs/sign-in.md#interrupted-actions)). The team's
events expire after 2 years in bounded cleanup, independently of active restrictions
and the existing auth/hub audit policies.

Authenticated product mutations, auth mutations and the team's invitations and commands
acquire the same PostgreSQL transaction advisory lock before domain row locks.
The product request transaction rechecks the live session after acquiring it;
existing nested service transactions join that transaction. This deliberately
serializes writes at the current scale. Read-only product traffic remains
concurrent. A controller or route opts out of the lock only through
`@Authority(mode)` (`apps/api/src/common/authority.interceptor.ts`): `read-only`
for a POST that only reads (exports), so slow rendering never queues other writes
or meets the transaction timeout; `after-parse` for uploads, which take the lock
once parsing is done; `owns-transaction` for operations, whose service opens its
own audited transaction, so the team's reads also serialize and access decisions
and audit commit together. Revisit contention with measured traffic before increasing scale.

## Observability and release verification

- LogTape console/Sentry logs and one manual incoming span carry isolated
  server-generated request IDs; unexpected exceptions are sanitized and
  correlated once. Telemetry sink/collector failure does not fail requests.
- API shutdown has a five-second bound including at most two seconds of
  telemetry flushing; the email worker has a ten-second shutdown bound.
  API startup uses the same entrypoint for source and compiled output;
  image checks exercise compiled API/worker startup and secret files.
- The [release runbook](runbooks/release.md) separates disposable local
  migration/backup/restore and outage proof from outstanding live Swarm,
  off-host restore, routing and collector checks.

## Collection reference cleanup

Delete confirmations bind to a fingerprint of the target and affected
collection/resource state. Recompute under the authority transaction; conflicts
return to a fresh preview. Remove only the owner's reference rows, keeping their
sections' headings, audit those removals, and commit with the lifecycle change.
A failed cleanup or audit rolls everything back. Ordinary URLs have no reference
lifecycle. See [ADR-0047](engineering-decisions/0047-owner-scoped-collection-references.md).

Collection imports persist queued ready-row IDs before responding. The worker
processes at most 100 links per authority transaction and records continuation
state with receipts. Failed batches roll back to a savepoint before recording
failure under the same lock. Multiple workers and restart retries cannot duplicate
receipts. Queued/running collections are frozen against edits; each batch checks
account status, ownership, expiry and current collection policy. Publication is a
per-draft creation preference and never overwrites an existing destination.


Capture receipts persist the exact immutable resource IDs returned by a save.
Retries check those resources still exist in the destination and recheck access;
target handle/title changes do not change the result. Legacy receipts without IDs
are upgraded on a resolvable retry; aliases already lost before migration cannot
be reconstructed reliably. See
[ADR-0051](engineering-decisions/0051-durable-interrupted-actions.md).
