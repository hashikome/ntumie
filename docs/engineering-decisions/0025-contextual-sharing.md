# ADR-0025: Contextual sharing through one Share popup

Status: Accepted (2026-10-09); the Share page replaced by one popup and person
profiles dropped as a share kind (2026-12-08).

## Context

Sharing is useful from hubs, collections and the site. Duplicated screens would
diverge in clipboard behavior and URL handling, and username- or handle-based
URLs cannot provide permanent share addresses.

## Decision

Share is one reusable popup (`share-popup.tsx`) opened in place: the sharing apps
(WhatsApp, X, LinkedIn, Email) as plain links, then the address with Copy; on
phones, the phone's own share sheet. Targets are typed (`site`, `hub`,
`collection`) and carry immutable IDs; never take arbitrary share URLs or titles
from query parameters. Copied addresses are `/`, `/h/{hubId}` or
`/c/{collectionId}`; a link-only collection's carries its key, `?k=<key>`, which
the API gives anyone who may read it (ADR-0075) and which grants no new
permission. The read setting and Reset link live in Share.

Earlier choice: one `/share` page with ShareAction/ShareScreen components and a
contextual return link, also serving person profiles at `/people/{userId}`. The
locked redesign prototype replaced the page with the popup, and person profiles
were removed from the product with the owner's go, so `profile` is not a kind
(migration `20261208190000_drop_person_profiles` deleted past profile entries).

## Consequences

A new shareable resource reuses the popup with an explicit server resolver. Hub
and collection links survive renames. The API-owned entries, `via` tracking,
reported opens and analytics below are unchanged by the move to a popup.

## Amendment: API-owned sharing and scoped analytics (2026-10-09)

The resolver is `GET /api/v1/share/resolve`, exposing a shared ShareDescriptor.
POST `/share` creates a ShareEntry and returns its complete representation
immediately with 201; GET lists creator-owned entries. Messages remain plain-text
JSON, separate from generated URLs. An optional destination, kept at
`context.destination`, is a label, not a recipient or delivery instruction. Optional operation UUIDs make creation retries
idempotent.

The user expanded the service into a foundation for authenticated API clients
and potential paid API analytics. Separate three boundaries: creator entries and
counts, current resource owner's aggregate counts (no other people's messages),
and audited admin service metadata/counts (no private content). Existing API
bearer authentication serves personal/resource analytics; service authority keeps
its existing cookie restriction. This does not introduce API keys or billing.

Generated URLs carry `via`, the sole tracking parameter; database relationships
keep the name `share_id`. Matching resource opens are recorded by an
idempotent event endpoint after current access checks. These are reported opens,
not unique humans or delivery evidence. ShareEntry and ShareOpen never grant
access, store private bearer tokens, or retain recipient IDs/IP/user-agent data.
Creator deletion cascades these records. Resource references can outlive deletion;
creator history then returns null resource context. Admin history does not expose
messages or resource descriptors.

The web creates an entry on authenticated Copy and reports visible,
successfully loaded destinations. Preview GET, server rendering/prefetch and
no-JavaScript visits do not record opens. Anonymous/manual copying remains
available. These choices make the API reusable without turning page rendering
into a write or introducing a private-content bypass. See the
[sharing design](../design-docs/sharing.md) for the full contract and measurement
limits. A dashboard, paid credentials, retention/rollup policy and wider activity
measurement remain separate milestones.


## Amendment: Manage service analytics for operators (2026-10-09)

The user clarified that the Analytics section belongs to operators as well as
admins, like Audit Log, so aggregate service analytics are open to both.
`GET /api/v1/share/analytics?scope=service` now accepts either live service grant
through existing audited cookie authority. Individual service entry list/detail
remain admin-only; operators receive counts and destination/kind groups without
messages, creator identities or resource content. Personal/resource scopes retain
their existing rules. Grant revocation applies on every request. (Since slice 5 the operators are
the Ntumie team's moderators and managers, and the role is read on every request:
[ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md).)

The web tab sits immediately before Audit Log. It shows all-time totals and
breakdown tables with native Refresh and last-loaded time. Manual refresh makes
newly copied links and reported opens observable without background polling or
repeated audit traffic. Counts retain their reported-open semantics; no unique
visitor, delivery or conversion claims are introduced.

## Clarification: event detail and maintained counters (2026-10-09)

Keep both `share_entries` and `share_opens`. The former holds the original share
context and its incremented `open_count`; the latter holds individual opening
events and their timestamps. Future event-specific metadata belongs on
`share_opens`, allowing that model to expand without corresponding fields or
metadata-update logic on `share_entries`.

The stored counter is a deliberate read-performance choice. Entry reads use it
directly and aggregate analytics sums it, avoiding a recount of opening events
for every list, detail or dashboard request as event volume grows. The cost is a
counter update alongside each new event. We accept that write cost and maintain
consistency by committing the event insert and atomic increment together. Unique
`(share_id, event_id)` plus increment-on-insert makes retries count once; rollback
undoes both writes. Replacing this counter with per-request derivation is not the
intended design. This clarification changes no schema, behavior or collected data.


## Amendment: sharing intent and forgiving event metadata (2026-10-09)

Optional ShareEntry.context JSON records creation intent (it replaced a standalone
destination field); destination lives at context.destination and campaigns
are optional custom context. Destination search and grouping read that key rather
than grouping entire objects. Keep arbitrary context private in service metadata.

ShareOpen gains separate attribution and context JSON, optional client occurredAt,
and a nonunique analytical payloadHash. Attribution accepts common utm_* keys only;
custom data belongs in context. Save valid optional evidence, ignore invalid fields
with successful-response warnings, and never lose an otherwise authorized valid
open because optional metadata was malformed. Transport parsing/size limits and
required target/event identity remain strict. New events return 201, retries 200;
warnings do not change those statuses (opens first always returned 200).

Maintain open_count. Deduplicate solely by share ID and client UUID event ID, not
payload hashes or timestamps. Hash normalized content without timestamps or event
ID to compare matching content; this is not evidence of fraud or a real visit.
Record server received time separately from optional, untrusted client occurrence
time. Provide a shared event factory and UTM selector; no server round trip to mint
an event ID. The web submits recognized attribution and timezone context only.

Attribution labels are received claims and forwarding can preserve old labels.
Referral-specific rewards and new attribution analytics UI remain deferred. This is preproduction: schema changes still receive reviewed migrations
and parity checks, but no experimental payload/digest compatibility layer is needed.

Copy uses the API default message and puts only the URL on the clipboard. The
popup's app links carry the plain address and a short line of text, never `via`.
