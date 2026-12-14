# Engineering Decisions

Settled engineering decisions and their rationale (often called Architecture
Decision Records), covering architecture, security, workflow, UX and tooling
choices. They are stronger than design notes: **do not reverse one without
recording the new evidence, the trade-off and the reason**; the replaced record
is then removed (see Lifecycle).

Records are for business-process and architecture decisions that much else
depends on: the tenancy and access model, identity and authentication, how
writes are ordered, where rules live, how the team ships. Feature rules, limits,
copy and visual guidance belong in the design docs; renames and field changes
belong in `CHANGELOG.md`. A record states the decision, why, and what must hold; it
is not a task list and holds no design scope. Journeys, statuses, endpoints,
limits and screens belong in a design document (the *how*), which the record
links to; implementation belongs in an ExecPlan (the *work*).

## Lifecycle

```text
question -> design shaping -> accepted decision -> implemented in an ExecPlan
         -> changed only by a record with the new evidence, trade-off and reason
```

A record says what holds now. When a decision changes direction, the new record
states the current decision and keeps, briefly, only the earlier choice and why it
changed; the replaced record is then removed, after its still-binding parts move
into a current record, and every link to it is updated. When only part of a record
is replaced, that record is rewritten to what still holds. Git keeps the history;
there is no superseded or archive pile, and numbers are never reused. An expansion
that keeps the direction amends the existing record, dated, with its rationale.

Statuses: `accepted` (binding) or `rejected` (considered and not chosen, kept so it
is not proposed again).

## Required contents

Status and date; context; options considered; the decision; rationale;
constraints that implementation must preserve; links to design docs and plans.
Number records sequentially (`NNNN-short-slug.md`) and list them below.

Accepted records can define work that has not shipped. Check `PRODUCT.md` §5
and each linked design for implementation status. Current implementation guidance
lives in the linked design documents.

## Decision index

- [0001-drive-tenancy-model.md](0001-drive-tenancy-model.md) — Google-Drive tenancy: one hub per user, per-collection sharing.
- [0002-immutable-identities.md](0002-immutable-identities.md) — Immutable UUIDv7 identities; mutable names never in contracts.
- [0003-backend-owns-the-rules.md](0003-backend-owns-the-rules.md) — The backend owns validation, authorization and derived state; clients are delivery surfaces.
- [0004-passwordless-email-codes.md](0004-passwordless-email-codes.md) — Passwordless sign-in with six-digit email codes and their limits; better-auth owns credentials.
- [0005-serialized-writes.md](0005-serialized-writes.md) — One global write lock serializes authenticated mutations.
- [0006-pre-deployment-no-compat.md](0006-pre-deployment-no-compat.md) — Pre-deployment: no compatibility code; squash and reset freely.
- [0007-resolved-titles-read-only-items.md](0007-resolved-titles-read-only-items.md) — Link titles are resolved, never typed; what belongs to an item is read-only.
- [0008-references-grant-nothing.md](0008-references-grant-nothing.md) — References grant no access and reveal nothing unreadable.
- [0009-operator-authority.md](0009-operator-authority.md) — Separate operator authority; step-up for sensitive actions.
- [0010-one-verification-flow.md](0010-one-verification-flow.md) — One email-verification flow with purposes; actions resume for their owner.
- [0011-toolchain.md](0011-toolchain.md) — Toolchain: Bun, Biome, reviewed Prisma migrations.
- [0012-bulk-import-through-reviewed-drafts.md](0012-bulk-import-through-reviewed-drafts.md) — Bulk import through reviewed drafts: owner-only, bookmark HTML, CSV and plain text, folder-derived collections, background collection drafts.
- [0013-permission-roles-and-display-labels.md](0013-permission-roles-and-display-labels.md) — Permission roles are stable; display labels are chosen per surface.
- [0014-one-management-workspace.md](0014-one-management-workspace.md) — One Manage workspace, sections by capability, with one Collections table and one audit log.
- [0015-attribution-from-activity-records.md](0015-attribution-from-activity-records.md) — Attribution comes from activity records.
- [0017-hubs-are-entities-with-members.md](0017-hubs-are-entities-with-members.md) — Hubs as entities with members (rejected; GitHub-style organizations later if ever needed).
- [0018-people-and-hubs-are-separate.md](0018-people-and-hubs-are-separate.md) — People and hubs are separate identities; a hub comes with the first collection (amends 0001).
- [0019-copy-permission-and-source-credit.md](0019-copy-permission-and-source-credit.md) — Add to my collection requires owner permission and source credit.
- [0020-logging-after-core-operations.md](0020-logging-after-core-operations.md) — Audit strategy and wide event logging get separate milestones after core operations; existing recording remains.
- [0021-bounded-audit-effects.md](0021-bounded-audit-effects.md) — Interim core audit captures bounded state changes and no-op results; full strategy remains deferred.

- [0022-operator-account-profile-evidence.md](0022-operator-account-profile-evidence.md) — Operator account profiles expose recorded identity, status and session dates; no credentials, IP or user agent.

- [ADR-0023: Account lifecycle and unified collection actions](0023-account-lifecycle-and-unified-collection-actions.md)

- [ADR-0024: One audit log for every domain](0024-one-audit-log.md)

- [ADR-0025: Contextual sharing through one Share popup](0025-contextual-sharing.md)

- [0026-username-availability.md](0026-username-availability.md) — Lowercase usernames; hyphens affect spelling but not availability.


- [0028-free-public-curation-paid-private-sharing.md](0028-free-public-curation-paid-private-sharing.md) — Free public collections and ordinary imports; paid private sharing, AI and DOCX; private collections premium (amended by ADR-0075 and ADR-0078); access, analytics, API and AI constraints.

- [0029-link-health-and-approved-redirects.md](0029-link-health-and-approved-redirects.md) — Paid monitoring, unavailable/recovery updates and explicit owner-approved URL redirects.

- [0030-one-selected-item-in-the-url.md](0030-one-selected-item-in-the-url.md) — Replaced: the reader has no open item, and the item lists it governed went with the edit pages (ADR-0076); a candidate for removal.

- [0031-direct-disclosures-without-global-controls.md](0031-direct-disclosures-without-global-controls.md) — Remove global Expand/Collapse controls; direct disclosures and reload preserve the reading workflow.
- [0032-relational-item-and-collection-tags.md](0032-relational-item-and-collection-tags.md) — Shared tag identities, item assignments and a transactionally maintained collection-tag relation.

- [0033-self-service-account-lifecycle.md](0033-self-service-account-lifecycle.md) — Self-service deactivation, reactivation and deletion with a 14-day grace period; operator restrictions stay out of self-service.

- [0034-public-gravatar-avatars.md](0034-public-gravatar-avatars.md) — Public active-account pictures, server-side proxying and generated fallback.

- [0035-passwordless-account-security.md](0035-passwordless-account-security.md) — UV-required passkeys, optional TOTP and protected recovery; Google is ADR-0039.

- [0036-direct-backend-browser-routing.md](0036-direct-backend-browser-routing.md) — Direct local API requests and backend OAuth callbacks; exact-origin CORS with separate web destinations.



- [0039-google-sign-in-and-account-creation.md](0039-google-sign-in-and-account-creation.md) — Google sign-in and account creation: explicit creation consent, first proof inside sign-in for existing accounts, same email on every sign-in.

- [0040-contextual-account-recovery.md](0040-contextual-account-recovery.md) — State-specific recovery after verified email sign-in, without public recovery choices.

- [0041-fixed-account-email.md](0041-fixed-account-email.md) — Fixed account email; identity changes require a future dedicated action, never profile PUT/PATCH.

- [0042-editable-hub-handles.md](0042-editable-hub-handles.md) — Editable hub handles with stable UUID routes and an explicit Save handle.

- [0043-deliberate-hub-handle-changes.md](0043-deliberate-hub-handle-changes.md) — Retired handles are never reused, even by their owner; 30 days between renames; the reservation store.

- [0044-separate-sign-in-and-sign-up.md](0044-separate-sign-in-and-sign-up.md) — Separate sign-in and sign-up entries; account existence disclosed only after proof; explicit creation consent; no hub at sign-up.

- [0045-account-timezone-preference.md](0045-account-timezone-preference.md) — Private database-backed timezone preference, Automatic device default and consistent server/client date rendering.

- [0046-shared-authentication-completion.md](0046-shared-authentication-completion.md) — One transactional completion operation for session assurance, invitation completion and account-bound sign-in auditing across all methods.

- [0047-owner-scoped-collection-references.md](0047-owner-scoped-collection-references.md) — Same-owner references via Add a link; confirmed, atomic deletion cleanup.



- [0050-community-entities-and-intake-integration.md](0050-community-entities-and-intake-integration.md) — Join community: owner-invited membership of one community within a hub, viewer access only; reusable intake with team and client views.

- [0051-durable-interrupted-actions.md](0051-durable-interrupted-actions.md) — Immutable capture result IDs and encrypted backend overflow storage for account-bound sign-in recovery.

- [0052-mandatory-visitor-attribution.md](0052-mandatory-visitor-attribution.md) — Mandatory source attribution in one server transport, enforced by the web boundary gate.

- [0053-id-only-collection-addresses.md](0053-id-only-collection-addresses.md) — All collection URLs use `/c/<id>`; handles resolve hubs only; remove collection slugs.

- [0054-progressive-input-and-browser-evidence.md](0054-progressive-input-and-browser-evidence.md) — Preserve early native input; pinned browser, sanitized failure artifacts and measured production readiness.

- [0055-allocated-local-host-ports.md](0055-allocated-local-host-ports.md) — Consistent +4 local web/API allocation, env precedence and occupied-port refusal.



- [0058-curated-guides-positioning.md](0058-curated-guides-positioning.md) — Maintained guides and context between resources define the product.

- [0059-ntumie-product-name.md](0059-ntumie-product-name.md) — The name Ntumie (wordmark `ntumie.`), the domain ntumie.link and the slogan, applied across product and repository.


- [0061-shared-platform-deployment-baseline.md](0061-shared-platform-deployment-baseline.md) — Registered ntumie.link, shared product database/queue isolation, capacity and migration-before-serve deployment gates.

- [0062-focused-release-browser-gate.md](0062-focused-release-browser-gate.md) — Code/integration verification and four critical browser journeys gate releases; full browser coverage runs deliberately through manual dispatch.

- [0063-wordmark-and-account-appearance.md](0063-wordmark-and-account-appearance.md) — The typographic wordmark and appearance in signed-in device settings.

- [0064 — Client navigation and interactive forms](0064-client-navigation-and-interactive-forms.md): smooth navigation and saves; JavaScript-free parity is no longer required.

- [0065 — Account state loaded with the session user](0065-account-state-in-session-user.md): one query fewer per signed-in request; session cookie cache stays off.

- [0066 — Edge-cached public pages for signed-out visitors](0066-edge-cached-public-pages.md): origin-decided public caching with a Cloudflare cookie bypass.
- [0067 — Cobalt visual system](0067-cobalt-visual-system.md): one cobalt hue per theme with separate fill and link roles, pill controls and orange only for annotation.
- [0068 — Partner hub credit](0068-partner-hub-credit.md): one owning hub credits partner hubs on a collection after they accept; display only, no access; narrows 0017.
- [0069 — Hubs come with the first collection](0069-hubs-come-with-the-first-collection.md): no empty hubs; a hub is created only with a first collection; sign-up hub and Create hub removed.
- [0070 — Product analytics and fake doors](0070-product-analytics-and-fake-doors.md): unbuilt designed features record interest (`feature_interest`) and say they are coming; PostHog (US Cloud) in the web client when its token is set, cookieless, no replay.
- [0071 — Bound unnoticed failure, not recovery](0071-bound-unnoticed-failure-not-recovery.md): jobs retry a bounded number of times and keep failures; durable rows report when stuck; a lost Redis connection is detected within `REDIS_OUTAGE_LIMIT_MS`, logged fatal and ends the worker, which production restarts every 30 s with no cap.
- [0073 — A failed update rolls back](0073-failed-updates-roll-back.md): api, web and worker take `failure_action: rollback` with a 30s monitor; Swarm rolls back, the release action's own rollback stays off. Supersedes ADR-0061's pause-for-review rule.
- [0072 — The audit log leaves reads out](0072-audit-log-leaves-reads-out.md): routine reads are recorded but left out unless a request asks with `include=reads`; the Manage page never asks. Supersedes ADR-0021's all-events API default and its checkbox.
- [0074 — Search runs in Postgres](0074-search-in-postgres.md): full-text search with trigram typo tolerance behind `SearchService`; in-hub search through the policy service; search text never logged or sent to analytics; when a dedicated engine is warranted.
- [0075-three-read-settings-and-derived-link-keys.md](0075-three-read-settings-and-derived-link-keys.md) — One read setting (Public, Anyone with the link, Only people with access); link keys derived from a nonce, Reset link; a private collection free for up to 3 people.
- [0076-editing-in-place.md](0076-editing-in-place.md) — Collections are edited in the reader; section titles are editable; a section may be empty and readers see it once it holds a link; contributors rename.
- [0077-collections-stay-in-their-hub-and-comments-are-always-on.md](0077-collections-stay-in-their-hub-and-comments-are-always-on.md) — A collection stays in the hub where it was made; every collection takes comments (no switch).
- [0078-private-collections-are-premium.md](0078-private-collections-are-premium.md) — Public and link-only are free and unlimited; private is premium; a free account's private collections stay private and read-only.
