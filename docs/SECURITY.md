# Security

## Tenant Isolation

- The hub is the tenant boundary. Every hub-owned query carries `hubId`;
  collection-scoped lookups resolve the collection first and carry its hub.
- Route IDs never prove access. Possession of a UUID grants nothing.
- Data-access methods make unscoped queries hard to express; tenant scoping
  is verified by integration tests, not convention alone.

## Authorization

- The API is the source of truth. UI hiding is never a security rule.
- A person may own, manage or edit several hubs; each hub has exactly one owner,
  and a hub is created only with a collection, never by account creation
  ([ADR-0079](engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md); [people and hubs](design-docs/people-and-hubs.md)).
  Hub roles come only by accepted invitation; there are no administrative
  content-access bypasses, and the current hub is never a permission. The Ntumie team's authority is
  separate; it grants account operations and holds on public content, never private reads
  ([ADR-0081](engineering-decisions/0081-the-ntumie-team-and-the-account-lifecycle.md)).
- Collection access resolves through `CollectionPolicyService`: hub role
  (owner, manager, editor) → direct share (viewer/contributor) → a valid link key while the
  read setting is `link` (read and save, never comment) → `public`; grants apply
  only to that collection. References grant no access, and link keys never travel
  to referenced targets. Only a premium account makes a collection private
  (`premium_required`), and a private collection on its owner's free plan is
  read-only (`collection_read_only`); the check lives in the policy service and
  `hubs/plan.ts`, never only in the interface (ADR-0078). A reference whose target the
  reader cannot open carries no target id, title or stored title override.
  Reference creation requires source write, target read and the same hub; pasted
  query tokens never authorize conversion. Foreign or unreadable collection URLs
  remain ordinary links with only a generic address-pattern hint (ADR-0047).
  Otherwise return not found.
- `contributor` shares are content-only: no publication, no share management, no
  deletion, no wider hub access.
- A hub's block refuses the account's subscribe, comment, share and invitation in that hub
  with each action's usual neutral refusal, so blocking is never revealed; it never changes what
  a reading setting grants. Analytics, subscribers and blocks are for the hub's owner and
  managers (`runsHub`), each request checked against the named hub.
- Prefer `404` over `403` for resources the caller cannot know exist.

## The Ntumie team's boundary

[Service operations](design-docs/service-operations.md) checks current account availability and
the team role (`team_members`: one admin, managers, moderators) in the backend, at session
resolution and every content surface. The role is read inside each request's transaction, never
carried in the session; team requests need the cookie session and refuse an `Authorization` header;
team actions, like a hub's people, Hide and Delete hub, Delete both and removing someone's access,
need the session's `verified_at` within 10 minutes (a sign-in with a passkey or the authenticator, a
new account's set-up, or a Confirm it's you; otherwise `confirm_required`). Nobody acts on themselves or on someone at or above their
rank, nor works what is their own: holds, reports and comment hiding on a hub they own, manage or
edit, or on their own comment, are refused and left to another team member. The admin comes only from the server (`admin:bootstrap-admin`, `admin:transfer-admin`, at an
interactive terminal, audited); no address in configuration, startup, email allowlist, first user or
SSO claim grants a role. A team invitation is accepted only by the invited address's own session; the
role, the accepted state and the audit row commit together. Resend and Revoke invalidate old tokens.

Suspension and deactivation revoke sessions, the team role and the invitations the account sent and
was sent (hub and collection invitations included); reactivation restores none of them. Removing
someone from the team never touches their account.

The team never reads private content: no private collection, title or hub content event, a held
collection only as the hold's snapshot of what the public saw, and Verify identity only as a count
of matching answers (3 checks an account a day, 5 a week, audited with the count and reason, never
the answers). The team cannot impersonate anyone or change a credential. Every team action carries a
free-text reason (at most 500 characters), never written to the application's logs, and commits with
its audit row. A team action keeps a two-letter country, never an address or device: the web server
takes `CF-IPCountry` only from a trusted proxy, Traefik's routers accept only Cloudflare's
connections for our own zone (authenticated origin pulls, `tls.options: cloudflare-origin@file`), and
the API keeps it only when the web's signed form source verifies. Team events are kept 2 years (730 days); current suspensions and holds outlive event
cleanup. These rules preserve ordinary collection authorization and hidden/missing 404 equivalence.

## Credentials

Secrets never enter the repository, `ref/` or logs. The application gets its
configuration in two ways and needs nothing else to start:

- **Docker secrets** for values that should not sit even in an env file
  (database URLs, signing and encryption keys, provider keys, error-reporting
  DSNs): mounted by the stack at `/run/secrets/<name>` and passed as
  `<NAME>_FILE`. A set `<NAME>_FILE` wins; if it cannot be read or is empty, the
  application fails at startup. The stack receives each secret's versioned name
  (`<product>_<name>_YYYYMMDD_vN`), never its value.
- **Environment variables** for everything else, and for local development.

There is one template, `.env.example` at the repository root, listing each key.

Each product stands alone: a credential shared between products still reaches
this one as its own Docker secret, and the application never reads another
product's configuration. Where an operator keeps these values is their own
concern, so no document, script or application code names a password manager or
a path on someone's machine. The running application never receives migrator or
administrator database credentials; migrations get their own `DATABASE_URL_FILE`.

## Tokens And Secrets

- UUIDv7 identifiers are not secrets. A link-only collection's key (`?k=`) is
  derived from the collection's id and a per-collection nonce with the server
  secret, never stored; Reset link replaces the nonce (ADR-0075). The key is
  returned only to callers who may read the collection, compared in constant
  time, and kept out of logs, telemetry and caches (allowlisted query parameters
  only) and referrers (`strict-origin`) on the web. Auth verification challenges are expiring and purpose-bound; consuming
  proof requires POST, never a state-changing GET. Do not conflate link-key
  reads with the one-time auth challenge lifecycle.
- Reset link and a change of read setting take effect immediately; opening a
  link never grants a share.
- A collection invitation's token travels only in the emailed link's fragment
  (`/c/invite#token=…`); only its hash is stored, it expires after 7 days, and
  only a verified session of the invited address accepts it. A share or a removal
  deletes the person's open invitation, so an old link can't bring them back.
- A hub's invitations and its ownership transfer travel the same way
  (`/invitations/accept#token=…`; the API says only whether a token is a hub
  invitation's or a transfer's). Only hashes are stored. A transfer is accepted only by
  the session of the manager it names, under the hub's row lock, and ends on Cancel, on
  the hub's deletion, or when that person stops being a manager. It is refused (404), and
  keeps waiting, while the current owner's account isn't active.
- Hiding, deleting, restoring and transferring a hub are its owner's alone, checked
  under the hub's row lock in the write's transaction; the team gains nothing from them (its admin
  hands over or closes only a hub the team holds).
- Application secrets reach services through deployment-secret `_FILE`
  inputs; never logged, never baked into images, never committed.

An account opened in Manage › Accounts shows recorded operational facts (hubs and roles, how the
person signs in, devices signed in, state, last completed sign-in) under the team's cookie guard.
Credentials, tokens, IP addresses, user agents and private content are excluded; opening one is
audited. See [ADR-0081](engineering-decisions/0081-the-ntumie-team-and-the-account-lifecycle.md).

## Authentication Boundary

- Hashikome's sign-in service (auth's product API in front of Zitadel) owns credentials, proofs,
  the account's email and full name, and their change notices. Ntumie owns identity
  (`users`, linked by `auth_subject`), its sessions, authorization and workflows; see
  [sign-in](design-docs/sign-in.md).
- The API calls the service on the private network with the product's key, and verifies auth's ID
  token (`jose`) after a PKCE, state-checked code exchange whose callback must be Ntumie's own.
  The key and the OIDC client secret arrive as `_FILE` inputs and are never logged.
- Session resolution goes through `resolveSessionUser`
  (`apps/api/src/common/guards/auth.guard.ts`); services consume `AuthUser`, never the sign-in
  client's types. The cookie (`__Host-session` over HTTPS) holds a random token whose hash the
  database keeps; requests authenticate by the cookie alone.
- A finished sign-in links the person, starts the session, records last login and writes one
  `security.sign_in.<method>` or `security.sign_up` row in one transaction. Accounts link only to
  their own subject or, once, by a proved address; a link never moves, and grants never carry over a
  first link.
- Sign-up onboarding is app-owned and auth-path-agnostic
  (`docs/design-docs/identity-sso.md`).

## Origins, CORS, and CSRF

The API receives browser requests directly. Local development uses web port
3000 and API port 4000; production ingress routes `/api/*` directly to Nest on
one public origin. Next never proxies API paths (ADR-0036).

- `API_PUBLIC_ORIGIN` is the public backend origin;
  `WEB_ORIGIN` is the web
  destination and the sole allowed browser Origin. Exact-origin credentialed
  CORS allows GET/HEAD/POST/PUT/PATCH/DELETE, with content-type, x-link-key
  and idempotency-key headers. Only X-Request-Id and Retry-After are exposed.
  Preflight is handled before auth and request budgets; no wildcard or suffix
  origin matching is allowed. Unapproved origins get no CORS permission.
- CORS never grants product access. Sessions and backend policy services
  remain authoritative for every request.
- CSRF remains independent: every unsafe cookie-authenticated request must
  carry exactly WEB_ORIGIN, including multipart and bodyless requests.
  Missing/null/foreign origins fail closed, the sign-in routes included.
- Backend callbacks set host-only cookies. Local API/web addresses must use the
  same hostname and scheme (`ntumie.localhost` on different ports); production keeps
  one public origin. No cross-site cookie attributes or sibling-domain cookie
  sharing are introduced. The sign-in service verifies passkeys for the product's own origin and
  hostname RP ID.
- Browser config contains only the validated public API origin. Private
  API_INTERNAL_ORIGIN, source attribution and credentials remain server-only.
  Native web forms still accept only the exact web origin and adapt input to
  backend requests; business rules and the OIDC exchange remain backend-owned.

## Boundary Validation

- External input is validated at HTTP and upload boundaries (global
  `ValidationPipe` with whitelist + forbidNonWhitelisted; file size/type
  checks on imports). Multipart import parsing enforces a 10 MiB file limit,
  one file, one field and three parts before acquiring the shared authority
  lock. The authenticated session is rechecked under that lock after parsing.
  The file's content is read under the lock, so reading it is linear: the check
  that tells bookmarks from CSV can't run past the next tag, the CSV reader is a
  bounded state machine, and names from the file are kept in dictionaries with no
  prototype (a folder named `__proto__` is a folder).
- An import runs in the hub it names, for that hub's owner and managers; someone
  without a hub, or naming a deleted one, is refused and nothing is made
  (ADR-0084). An import is its person's: anyone else, or its person once they no
  longer run the hub, gets 404. No service-role bypass. Every Import and Undo
  batch checks again that the account is active and the person runs the hub, and
  adds only to collections they can still write into (not held from them, not
  read-only); a row bound for one that can't is held back as unavailable.
  Invalid addresses remain rows to leave out; malformed file structure rejects
  the upload. Shared metadata workers enforce DNS/redirect/SSRF rules outside
  the lock.
- Import lookups have a separate account budget of 15,000 a day, taken before an
  import is made; Retry counts again. Files are parsed in memory and not
  retained; imports expire 30 days after their last change.
- Prepared exports and Download your data are their owner's alone: `GET
  /exports/:id` and its file answer only the person who asked, while the file
  works (7 days), and a hub export only while they still run its hub; anyone
  else, or an expired file, gets the same 404. A file is made as its owner can
  see it now (the collection policy decides each collection); a data copy leaves
  out the titles of collections they can no longer open, and the team's audit
  records about them.
- Product HTTP errors use a shared catalog and an explicit trusted exception
  boundary. Arbitrary framework messages/details are discarded; validation
  exposes only declared DTO field paths and bounded rule identifiers. Unknown
  input field names, submitted values and SQL errors are never reflected in
  error envelopes.

## Auditability

Content changes, discussion moderation, collection management, sharing
and hub name/handle changes write content-category records in `audit_logs` in the action’s PostgreSQL
transaction. [Attribution and activity](design-docs/attribution-and-activity.md)
owns the action catalog and reader-facing history contract.
The audit row has typed action, immutable actor/hub/collection/target-user IDs,
optional role and database timestamp; no email, handle, token or authored text.
Core management entries additionally hold bounded before/after state and outcome
under [ADR-0021](engineering-decisions/0021-bounded-audit-effects.md); the writer
allowlists states by action. No arbitrary payloads or historical content snapshots.
Collection management rechecks ownership under a row lock before mutation.

`GET /api/v1/manage/audit` derives access from the current session and the reader's
role in their current hub: its owner and managers see every content event in it, an
editor their own; everyone sees their own authentication events; service authority
adds the team's events by role (`team-audit.ts`) and, for the admin, the team's sign-ins; anyone
reads the team's actions on what is theirs as "The Ntumie team", never who on it acted. None of it
opens foreign private content.
Collection titles are attached to (and searched in) only the current hub's own content
events, for collections still in it and not held from the reader. Caller
hub IDs and foreign pagination cursors cannot widen access. Each read also
records `audit.read`. Historical rows stay with their original hub. Audit identifiers deliberately have no
cascading foreign keys: deleting a collection cannot erase its history.

Content audit evidence is durable; authentication events are kept 90 days and the team's
(operation) events 2 years (730 days). Profile writes cannot change a user UUID, email or credential.
Sign-in changes go only through Settings › Sign-in and security, after a fresh proof (a passkey or
authenticator sign-in, or Confirm it's you, within 10 minutes); each is audited, emailed by the
sign-in service and ends the person's other sessions. Removing the last way in is refused. Leave
Ntumie and the admin's Deactivate, after every hub the person owns is handed over or deleted, sign
the person out and stop the account; 30 days later the maintenance job deletes Ntumie's data, under
the authority lock and the person's row lock with its audit row, and queues the account's removal at
the sign-in service (`pending_removals`, in the same transaction), retried until it answers; a
sign-in with a subject still queued is refused. The admin cannot leave. Issued hub handles remain
reserved after deletion. See [sign-in](design-docs/sign-in.md) and
[service operations](design-docs/service-operations.md#the-30-day-deletion).

## Shared caching

Documents are `private, no-store` except fully rendered signed-out public pages,
which the web origin may mark for about a minute of edge caching (ADR-0066). The
origin refuses that for any app cookie, Authorization, client-router request,
query parameter outside the allowlist (a link key among them), preview, non-200, Set-Cookie or failed/writing API call; Cloudflare
must also bypass its cache on session, appearance and device-preference cookies
([runbook](runbooks/edge-cache.md)). Signed-in responses are never shared.

## Abuse protection

Every non-probe request admitted by the browser-origin boundary consumes an atomic PostgreSQL-backed source budget,
shared by replicas: auth 30/minute, import creation/exports 10/minute, link
lookups 30/minute, Contact support (`POST /api/v1/support`) 3 a day per source (within its daily reserve of 5, `email/daily-share.ts`), other writes
60/minute, reads 300/minute. The HTTP boundary runs before body parsing, returns 429 plus Retry-After, and fails closed with a safe 503 when
the budget store fails. Liveness/readiness GETs remain available.

Store only a namespaced HMAC of scope/source using the auth secret, not raw IP
addresses. Rotating the secret resets effective budgets. Trust no forwarded
source by default; `TRUSTED_PROXY_CIDRS` accepts explicit addresses/CIDRs only.
Configure the actual ingress boundary before deployment. These conservative
per-source limits share capacity for users behind NAT and are not a distributed
attack solution. Auth delivery also enforces account/challenge budgets. Configure ingress
connection/body limits during live deployment.

Web server rendering preserves the visitor's source budget through signed
attribution. `apps/web/server.ts` derives the source from its socket, walking
forwarded addresses only through explicit `WEB_TRUSTED_PROXY_CIDRS` hops, and
overwrites caller-supplied read and form attribution headers. The shared transport
authenticates this server-stamped request context and signs fresh 30-second HMAC
proofs immediately before API forwarding, including after slow body uploads. Only the read budget accepts `x-web-read-source` proofs;
invalid/absent proofs use the normal API socket/proxy source. Native web POST
forms use a separate `x-web-form-source` proof/HMAC domain for source budgets,
including the POST, PATCH and DELETE API requests they forward.
All visitor-triggered server API calls use the mandatory attributed transport,
including recovery-storage POSTs during SSR. It renews both entry-point proofs,
requires valid signed context before sending, and overwrites outgoing proof values;
the API chooses the applicable proof domain. Feature code cannot call the low-level
HTTP adapter directly (`check:web`). Background calls require a separately reviewed
service policy, never a missing-context bypass. See
[ADR-0052](engineering-decisions/0052-mandatory-visitor-attribution.md).

Documents use `strict-origin` referrers so native browser POSTs retain Origin
without disclosing paths or query tokens; external resource links still use
`no-referrer`. The web validates the browser Origin before forwarding JSON, and the API
independently checks Origin, sessions and current authority. Read proofs cannot
be used as form proofs. They carry no
authentication or authorization. API and web share an independent
`WEB_SOURCE_SECRET` (at least 32 random characters, `_FILE` in production).
Do not log the proof or expose it in browser data. The web entry point requires
this secret; invoking `next start` directly bypasses this boundary and is unsupported.
Ingress must overwrite incoming forwarding headers and both services must trust
only its actual addresses. Until that topology is configured, no forwarded IP
is trusted. Root `bun run dev` supplies an ephemeral shared secret with no web
proxy trust, so direct local connections work without extra setup.

Expired counters are pruned in bounded batches; audit history is retained
until its separate policy is decided. Both stores are product persistence,
never external telemetry payloads.

## Personal Data

- Store the minimum: email, username, full name and optional image. The public description
  belongs to the hub.
- Logs and API telemetry use a strict allowlist; request IDs are
  server-generated and never echo caller input.
- Reading counts keep no reader: daily totals by collection and source category, and by link;
  no referrer, address, browser, account or link key (the beacon's key travels as `k` only to be
  checked). Who subscribes to a hub is seen only by its owner and managers; who saved a
  collection by no one. A count of saves under 5 is shown as "fewer than 5"
  ([ADR-0083](engineering-decisions/0083-first-party-reading-counts.md)).
- A notice stores ids, never text, and is drawn for its reader through the same access rules as
  what it names; a notice about what the reader can no longer read is not shown
  ([ADR-0082](engineering-decisions/0082-notifications-are-stored-events.md)).


## Interrupted actions and step-up verification

An action interrupted by sign-in (a form action whose session ended) is encrypted with AES-GCM for 15 minutes and replayed once after the
next sign-in, with the new session. Only same-origin form posts can create it (`formData()` rejects
other origins and cross-site requests), it never targets `/api/v1/auth/*`, and an action the page's script sends
(Settings, Manage, the team's operations) is not kept: the person signs in again. A waiting action belongs to someone: every
sign-in leaves a keyed one-way fingerprint of the email in an HttpOnly `last_account` cookie, an
interrupted action records it, and the replay runs only if the same email signs in again. A
different person signing in on that browser gets an ordinary sign-in and the action is discarded;
with no known owner, nothing is kept. Signing out and leaving clear both cookies.

## Public link addresses

Saved links are for sharing, so a link's host must be reachable on the public
web: `isPublicLinkHost` (`packages/types/src/links.ts`) refuses IP literals,
single-label names, local/internal suffixes and RFC 2606 / 6761 reserved names.
The API enforces it through `publicLinkUrl` on capture, add-link, imports
(row error `not_public_url`) and link previews (`link_not_public`); the web
form applies the same rule for early feedback. This is a product rule, not the
SSRF boundary: title fetches still check every resolved address below.

## Outbound fetches for link metadata

A saved link's page is fetched only to read its text metadata — title,
description and site name, never images or icons
(`apps/api/src/modules/resources/page-metadata.ts`). The worker does it for
pending `link_metadata` rows (written by saves, imports and reads of links
without metadata; at most one request per site per second per worker, retries
at 1 minute, 10 minutes, 1 hour and 6 hours), and the API does it for the
save form before and after sign-in through `GET /api/v1/link-preview` (its own 30/min request
budget), which answers from stored metadata first. YouTube addresses
are asked through YouTube's oEmbed endpoint (a small JSON document, 64 KB cap)
under the same guards. Because the URL is
user-supplied, the fetch is treated as an SSRF surface: http(s) only, default
ports only, no credentials in the URL, every DNS answer must be a public
unicast address (private, loopback, link-local, CGNAT, multicast, documentation
and IPv4-mapped forms are refused) and the connection is pinned to the vetted
address so DNS rebinding cannot redirect it. Redirects are followed manually
(max 3) with the same checks; one aborting 3 s wall-clock deadline covers DNS
waiting, all redirects and body consumption, with a 256 KB body cap. Expiry
closes the active socket; a late DNS answer cannot start a connection,
and only `text/html` (or, for oEmbed, JSON) responses are parsed. The request carries no cookies,
tokens or user identity. Nothing but the title, description and site name is
stored, once per address. `LINK_TITLES=off`
disables it; tests disable it unless `LINK_TITLES=on`.

Account deactivation blocks authentication and distribution just as suspension does. Deletion
serializes through the authority lock and the person's row lock
([ADR-0081](engineering-decisions/0081-the-ntumie-team-and-the-account-lifecycle.md)). No team
role is granted private content access.

Public avatar images follow [ADR-0034](engineering-decisions/0034-public-gravatar-avatars.md):
only active accounts with a verified email may serve a Gravatar.
Eligibility and email are rechecked after provider resolution; all other cases
use the same generated fallback. User-ID responses are no-store, provider hashes
stay server-side, and provider caches never bypass current account checks.

## Credentials

Passkeys, passwords, the authenticator, lockout and address proofs are checked by the sign-in
service; Ntumie stores none of their secrets and only shows each passkey's name and dates. A
password-only sign-in never opens sign-in changes. Confirm it's you starts from an ID token refreshed
at that moment; a refused refresh ends the session. A completed password reset ends the person's
other sessions here and at auth. An address another Ntumie person holds is refused at email change as
a wrong code, so the step never says who holds it. Tests use the contract's stand-in
(`apps/api/test/fixtures/signin-fake.ts`) and synthetic credentials only.

### Oversized interrupted actions and Save a link drafts

Actions too large for a 3,800-character cookie value, and every Save a link draft, use
an opaque 256-bit reference cookie. The API stores only the encrypted payload under a
SHA-256 hash of that reference, with a 64 KiB payload ceiling and an expiry the web
chooses within 60 seconds to 30 minutes (15 minutes for actions, the rest of a draft's
30 minutes for drafts); the lifetime is part of the signed command. The web service
signs storage commands with `WEB_SOURCE_SECRET` in a separate cryptographic domain;
proofs bind operation, token, payload, lifetime and a timestamp valid for 60 seconds.
Browsers cannot issue authorized storage commands. Reads never grant domain access;
replay still requires the matching account fingerprint and current API policy.
Storage outages surface as failures. Consumed payloads are deleted; API maintenance
prunes expired records in bounded batches. See
[ADR-0051](engineering-decisions/0051-durable-interrupted-actions.md).
