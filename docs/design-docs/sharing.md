# Contextual sharing

Status: implemented for hubs, collections and the site.

The site-wide “Share Ntumie” entry is on `/about`; site URLs point to `/`.

Share is one popup (`apps/web/src/components/share-popup.tsx`), opened from a
collection's bar, a hub's page and About. It names what is shared, then offers
WhatsApp, X, LinkedIn and Email as plain links, then the page's address in a
read-only field with **Copy**, the main action. A collection only people with
access can open leaves the apps out. On phones the button opens the phone's own
share sheet (`navigator.share`); if the browser refuses it, the popup opens
instead. The popup is a native popover, so it opens and its apps work without
JavaScript; Copy needs a script, and the field can be selected by hand.

Targets carry immutable IDs, never names or handles: `{ kind: "hub" | "collection",
id }` or `{ kind: "site" }`. Tracked addresses from the API use the configured
public origin and `/h/{hubId}`, `/c/{collectionId}` or `/`, so handle changes never
break them. A collection's popup shows `/c/{collectionId}`, with `?k=<key>` when it
is Anyone with the link; everyone who may read a link-only collection gets its full
address. A hub's popup (its page and the owner's hub) shows and
sends `/h/{hubId}`, so a shared hub link survives a handle change.

Copying a link grants no additional access. Public collection addresses omit the
key, and a key is honoured only for its own collection while its read setting is
`link`. A collection owner's access controls (people, invitations, the read
setting, Reset link, Copy link) are the **Manage access** popup in the reader's
toolbar (`apps/web/src/components/manage-access-popup.tsx`); see
[tenancy and access](tenancy-and-access.md) and
[ADR-0075](../engineering-decisions/0075-three-read-settings-and-derived-link-keys.md).

## Manage access

The owner's popup, each control also a plain form to `/forms/access-*` and
`/forms/link-reset` so it works without a script:

- **Add people by email**: an address opens the send step (more addresses as chips,
  Can view or Can contribute, an optional message). `POST /collections/:id/shares`
  adds an active account at once and invites any other address
  (`collection_invitations`, valid 30 days, a hashed token in the emailed
  `/c/invite#token=…` link). Only the invited address's verified session accepts
  (`POST /collections/invitations/accept`); signed out, the token waits in a sealed
  cookie through sign-in or sign-up and the person returns to `/c/invite/continue`.
  A share replaces any invitation to the same address.
- **People with access**: each person or open invitation has a role select and
  **Remove** (asked in the same card). Removing a person, or withdrawing an
  invitation, deletes the open invitation and cancels its email if it hasn't gone.
  Changing an invitation's role replaces an unsent email with one naming the new role
  and a new link (not charged again); one already sent keeps its link, which takes the
  invitation's role on acceptance.
- **General access**: the read setting (`PATCH /collections/:id {visibility,
  version}`), with Undo; **Reset link** (`POST /collections/:id/link/reset`).
- **Copy link**.
- **Limits**: Only people with access is premium
  ([ADR-0078](../engineering-decisions/0078-private-collections-are-premium.md)); on
  the free plan choosing it is the **Upgrade** fake door recording
  `private_collections` interest ([ADR-0070](../engineering-decisions/0070-product-analytics-and-fake-doors.md)),
  and a private collection already there is read-only: the popup shows the read-only
  line with Upgrade instead of the invite field, while people, roles and General
  access stay. Each account sends at most 10 sharing emails (new people, invitations,
  role changes) per UTC day (`invitation_limit`); see
  [transactional email](transactional-email.md). A held collection takes no new
  people.

## API contract

The API is shared infrastructure for web, extensions and authenticated API clients.
A share entry is a request to prepare a link and message, not an access grant or
proof that somebody sent or received it. Personal API analytics and service
analytics share the same evidence store with different projections.

| Request | Result and authority |
| --- | --- |
| `GET /api/v1/share/resolve?kind=collection&id={uuid}` | Read-only preview; optional authentication and existing resource policy. Does not create an entry. |
| `POST /api/v1/share` | Authenticated creation; `201` with the complete entry and `Location: /api/v1/share/{shareId}`. Cookie or bearer authentication. |
| `GET /api/v1/share?q=value` | Creator's entries, cursor paginated, always an array. |
| `GET /api/v1/share/{shareId}` | One creator-owned entry, or 404. |
| `POST /api/v1/share/{shareId}/opens` | Report a successfully loaded matching resource; optional authentication, current resource authorization required. |
| `GET /api/v1/share/analytics` | Aggregate the caller's created entries. |
| `GET /api/v1/share/analytics?scope=service` | Operators/admins: aggregate service counts under audited cookie authority. |
| `GET /api/v1/share/analytics?scope=resource&kind=collection&resourceId={uuid}` | Current resource owner's aggregate counts, including entries created by others. No messages or sharer identities. Also supports an owned hub. |
| `GET /api/v1/share?scope=service` | Admin-only service metadata, without messages or resource content. Same scope supported for detail. |

### Creation and resolution

Kinds are `site`, `hub` and `collection`. Resource IDs are immutable
UUIDs; site has no ID. POST accepts this JSON:

```json
{
  "kind": "collection",
  "id": "019a0000-0000-7000-8000-000000000001",
  "message": "Useful references for our team.",
  "context": { "destination": "WhatsApp", "campaign": "reading-week" },
  "operationId": "019a0000-0000-7000-8000-000000000002"
}
```

`message` is optional trimmed plain text, bounded at 1000 characters. Blank
message uses the default `Share {kind}`: Share hub, Share collection or Share site. Optional `context` is a JSON object for sharing intent and client
metadata, including nested objects/arrays. It is limited to 8 KiB, depth 6 and
256 total JSON values. `context.destination`, when supplied, is a trimmed string
of at most 100 characters; blank/null is omitted. Unknown destination stays absent.
Campaigns and other custom data need no dedicated columns. Context does not add
UTM parameters to the generated URL. Optional
`operationId` makes retries safe per authenticated creator: the same normalized
payload reuses the entry; a changed payload returns conflict. Without it, each
POST creates a new entry. There is no extra GET required after creation:

```json
{
  "data": {
    "id": "019a0000-0000-7000-8000-000000000003",
    "kind": "collection",
    "resourceId": "019a0000-0000-7000-8000-000000000001",
    "createdByUserId": "019a0000-0000-7000-8000-000000000004",
    "createdAt": "2026-10-09T07:00:00.000Z",
    "openCount": 0,
    "message": "Useful references for our team.",
    "context": { "destination": "WhatsApp", "campaign": "reading-week" },
    "resource": {
      "kind": "collection",
      "id": "019a0000-0000-7000-8000-000000000001",
      "name": "Backend building blocks",
      "url": "https://links.example.com/c/019a0000-0000-7000-8000-000000000001?via=019a0000-0000-7000-8000-000000000003",
      "path": "/c/019a0000-0000-7000-8000-000000000001?via=019a0000-0000-7000-8000-000000000003",
      "access": "public",
      "capabilities": { "canManageAccess": false }
    }
  }
}
```

Preview returns `ShareDescriptor` directly inside `data`: resource fields plus a
default `message`, without a tracking ID. Custom message text belongs in POST
JSON and the response, never URL parameters. Clients render messages as text.
The API owns configured public origin (`BETTER_AUTH_URL`, fallback
`http://localhost:3004`), URL construction, visibility, link-key validation and
capabilities. `access` is public, link (the collection is Anyone with the link and
the address carries its key), or restricted (recipients need existing access).
Unknown/inaccessible resources return 404 without a name. Public URLs never carry a
key.

### Entry search and analytics

Personal `q` searches exact share/resource UUIDs and case-insensitive literal
message/context.destination substrings. Explicit `id`, `resourceId`, `kind`, `message`
and `destination` filters can be combined. Limits are 1–100 (default 20); cursor
scope includes caller and filters. A single matching record remains a list.
Service `q` searches IDs and destinations only and rejects the `message` filter.
Service metadata includes IDs, creator, creation date and open count;
`message`, `context` and `resource` are null. Arbitrary creator context is private. Individual service entries use existing audited
admin cookie authority; aggregate service analytics accepts operators and admins.
Service access never accepts an ordinary user's or a service role's bearer token.

Analytics supports optional `kind`, `resourceId`, inclusive `from` and exclusive
`to` timestamps. Time filters select share creation times; `opens` and grouped
open counts are lifetime opens for those selected entries. Results include
`total` share requests, `opens`, `byKind`, and the top 100 `byDestination` groups
with counts and opens. `otherDestinationCount` counts requests outside those
groups. Destination groups read only context.destination, so differing custom
context does not split one destination group. Labels are client-supplied, so spelling/case differences are separate
groups. Resource analytics checks current ownership, not authorship or a direct
collection grant. Service-wide analytics requires operator or admin authority.

### Why share entries and opens are separate tables

`share_entries` (`ShareEntry`) stores the original sharing context and the
maintained `open_count` counter, exposed as `openCount` in the API.
`share_opens` (`ShareOpen`) stores one row per accepted opening event, linked by
`share_id`, with its event ID and timestamp.

The counter is intentional: entry reads use it directly, and aggregate analytics
sums entry counters rather than recounting an ever-growing set of open events on
every request. This exchanges one small counter update per new event for cheaper
repeated list, detail and analytics reads. Keep incrementing the counter; event
storage is not a reason to replace it with an on-demand count.

Event-specific detail belongs in `share_opens`. Future fields about an individual
open can extend that table without changing the original share context or adding
corresponding fields and update logic to `share_entries`. Apart from its counter,
the share entry does not change when somebody opens the link. Opener identity is
not currently recorded; any future addition is a separate feature decision.

The event insert and counter increment commit in the same transaction. A unique
`(share_id, event_id)` prevents duplicate retry events, and the counter increments
only when a new event row is inserted. A failed transaction rolls back both.
This keeps the event history and maintained count consistent without normal reads
having to reconstruct the count.

### Open attribution and event context

Generated URLs add `via=<share entry UUID>`, which grants no resource or history
access. Only `via` is accepted for web tracking; experimental `share_id` URLs are retired.
After successfully loading the resource clients POST to `/api/v1/share/{id}/opens`:

```json
{
  "kind": "collection",
  "id": "019a0000-0000-7000-8000-000000000001",
  "eventId": "550e8400-e29b-41d4-a716-446655440000",
  "occurredAt": "2026-10-09T20:00:00+03:00",
  "attribution": { "utm_source": "newsletter", "utm_medium": "email" },
  "context": { "timezone": "Africa/Dar_es_Salaam", "placement": "footer" }
}
```

The backend matches target kind/ID, rechecks current visibility/access and
atomically inserts the event and increments its entry's count. Required target,
share ID and UUID event ID remain strict. The unique `(share_id, event_id)` is the
only deduplication key; a retry never replaces existing event metadata or increments
again. Two matching payloads with different event IDs are separate opens.

A newly inserted open returns **201 Created**, a retry **200 OK**, regardless of
optional metadata warnings. The body is `{ data: { recorded: true, created: true },
warnings: [] }`; retries have `created: false`. Warnings use stable
`optional_field_ignored` codes, safe field paths and explanations, never submitted
values. Unsupported attribution names produce one generic attribution warning.
No dedicated warning HTTP status is used; 202 would mean unfinished processing.

`share_opens.attribution` is optional JSON accepting only `utm_source`,
`utm_medium`, `utm_campaign`, `utm_id`, `utm_term` and `utm_content`. These standard
names retain their UTM spelling. Each nonblank string is trimmed, capped at 256
characters and stored. Unknown keys and invalid values are ignored with warnings;
other valid keys survive. Null/omitted/empty metadata is normal, with no warning.
UTM values are client-supplied attribution claims, not verified arrival channels.

`share_opens.context` is a separate optional JSON object for additional client
information, bounded like entry context. Malformed, oversized, excessively nested
or database-unsafe context is omitted as a field with a warning. Malformed
attribution is likewise omitted. This forgiveness applies after parsing the request:
invalid JSON, overall request size/rate limits, required identity and access checks
still apply. No optional metadata validator may reject an otherwise valid open.

`createdAt` records server receipt/transaction time. Optional `occurredAt` stores a
client-reported ISO timestamp with explicit timezone (normalized to UTC), allowing
delayed submissions. Invalid timestamps are ignored with a warning. Client times
are untrusted; stored UTC receipt time remains independent. Nighttime analytics
must choose a reporting timezone or use explicitly supplied timezone context.

`payloadHash` is a backend SHA-256 of normalized kind, resource ID, attribution and
context, with recursively sorted object keys. It excludes event ID, occurredAt and
server timestamps so repeated content can be compared. It is neither unique nor
an acceptance/rejection rule. It is not returned as a public credential. No opener
identity, IP or user agent is automatically recorded. Clients choose their metadata
and should not submit secrets or private access tokens in context.

`createShareOpenEvent(payload)` in `@ntumie/types` snapshots the payload, generates
a UUID event ID and defaults occurredAt to the current time. Call it once per open
and reuse the complete returned object on retries; a fresh visit/reload gets a new
event. `shareAttributionFromParams` explicitly selects recognized URL parameters.
No additional server call is needed to generate event IDs. These are reported
opens, not unique humans, confirmed delivery, referral credit or all page views.

Link keys use the `x-link-key` header or `k` query fallback, with the header
taking precedence. Keys are never stored in share records, open events, request
telemetry or idempotency input digests. The creator must supply a still valid key
when re-resolving a link-only collection; history cannot restore a reset link. A deleted/inaccessible resource becomes `resource: null` in the creator's
entry; their stored message remains their historical content. Service metadata
never resolves resource content. Creator account deletion cascades entries and
open events. All responses are private/no-store; cookie POSTs require matching
Origin. Recording/reading never creates an access grant or resets a link.

### Web flow and extension points

Opening the popup records nothing. With JavaScript and a signed-in session, Copy
posts once through the `/forms/share-create` form route (`POST /api/v1/share` with
`context.destination: "copy_link"` and an operation UUID), updates the field with
the tracked `via` URL, and copies it. Repeated copies reuse that entry.
Copying a link-only collection's address uses this same flow with its key. Reset
link resets copy state; repeated copies of the same key reuse its share entry.
Copy omits the message, so its entry uses the API fallback `Share {kind}`; the
clipboard receives only the URL. A retry after failure reuses the operation UUID.
If preparing or copying fails, the field is selected for copying by hand.
Anonymous and no-JavaScript visitors get the ordinary canonical link. The app
links (WhatsApp, X, LinkedIn, Email) carry the plain address and a short line of
text, never a tracked `via`; message editing is not offered.

Resource pages mount an open reporter only after a successful read. It reports
when visible, never during metadata generation or server prefetch. A per-mount
event ID avoids duplicate effect/retry counts; a reload is a new open. The reporter submits recognized UTM values, a client occurredAt and timezone
context; it does not collect arbitrary query parameters, referrer URLs, IPs or user
agents. Analytics failure cannot block reading. No-JavaScript visits are not counted. Return
navigation remains client-owned, validated and contextual. Private collection
sign-in returns preserve a valid `via` and recognized UTM values, so a successful read after login can
report the original share. Manage › Analytics gives operators and admins all-time
service totals and resource/destination breakdowns with a Refresh button and
last-loaded timestamp. It works without JavaScript and does not poll. A personal
analytics dashboard remains deferred; the API supports that client.

Paid API keys, application attribution, quotas/billing, retention/rollups,
fraud-resistant traffic measurement and wider page activity analytics require
separate decisions. Existing authenticated user IDs and explicit resource/scope
boundaries are the foundation; this milestone does not promise a billing-grade
analytics system.

## Interrupted sharing tasks

If a Manage access form returns 401, the web keeps its command and inputs in the
15-minute encrypted, account-bound pending-action cookie. Successful verification
replays it only for that account through the API, which checks current permissions.
Form writes use the same signed per-visitor request budget attribution as other
form mutations.
