# Architecture

## Purpose

Ntumie turns the links people collect into curated, shareable collections.
A hub is a publishing space and the tenant root; a person may own, manage or edit
several hubs. Each collection belongs to one hub, is Public (on Discover), Anyone
with the link or Only people with access, and is shared per collection,
Google-Drive style.

This is the repository's stable system-architecture authority. Product purpose,
users, scope and acceptance criteria belong in `PRODUCT.md`; the visual system
in `DESIGN.md`; detailed subject designs in `docs/design-docs/`; settled
foundations and their rationale in `docs/engineering-decisions/`; repeatable
procedures in `docs/runbooks/`.

```txt
User —owns (1:n)→ Hub ←manager/editor (n:m)— User
Hub → Collections → Resources (links, references, headings)
```

People have usernames and names; a person has no page of their own, and a name links to the
oldest visible hub its person owns, else it is plain text. Hubs have independent handles and
names and their own pages.
Each hub has exactly one owner, plus managers and editors who join by emailed
invitation ([ADR-0079](docs/engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md)). A hub is created only with a collection, in the same
transaction, and is never empty. The owner may transfer the hub to a manager;
collections never move between hubs (ADR-0077). The hub a person is in is a
remembered preference (`users.current_hub_id`), never a permission. People outside
a hub collaborate per collection. See [people and hubs](docs/design-docs/people-and-hubs.md).

The collection URL contract ([ADR-0053](docs/engineering-decisions/0053-id-only-collection-addresses.md))
uses `/c/<collectionId>` for all collection addresses and handles only for hub
resolution. Collection IDs and addresses survive renames; current
authorization still applies.

## System Shape

A Bun-managed TypeScript monorepo. The backend is a NestJS modular monolith
backed by PostgreSQL 18 (Prisma 7 with the pg driver adapter); BullMQ on Redis
delivers email from a PostgreSQL outbox through a separate worker. Sign-in goes through
Hashikome's sign-in service (auth, on Zitadel), called server to server; Ntumie keeps its own
sessions ([sign-in](docs/design-docs/sign-in.md)). The Next.js web app is an
HTTP-only client; an MV3 browser extension is planned. Browser API requests reach Nest directly:
distinct local ports with exact-origin CORS, production ingress path routing. API_PUBLIC_ORIGIN
addresses the backend and
WEB_ORIGIN addresses web destinations. Native forms/SSR remain delivery adapters
(ADR-0036); Gravatar and all authentication/business rules stay in the API.

```txt
apps/
  api/
    src/
      modules/     domain modules (controllers, services, DTOs)
      common/      guards, audit, request budgets, telemetry, utils
      signin/      the sign-in service's client, OIDC, sign-in and Settings routes
      sessions/    Ntumie's sessions and cookies
      database/    PrismaModule / PrismaService
      generated/   Prisma client (gitignored; regenerated on install)
      entrypoint.ts telemetry-first source/compiled startup and shutdown
      app.setup.ts shared HTTP stack (request budget, auth, parsers, validation)
    prisma/        schema, migrations (prisma.config.ts beside them), seed
    test/          e2e specs (production HTTP stack) and browser journeys
  web/             Next.js client: reading, Discover, Save a link, discussion,
                   settings, verification, operations; native forms at /forms
  extension/       MV3 capture companion (planned, Track W4)
packages/
  config/          TypeScript base plus separate web server/browser configuration
  types/           @ntumie/types — shared API wire contracts for clients
  email/           @ntumie/email — backend-owned React Email templates
tooling/           boundaries, docs, guide pin, isolated test runner, image rehearsal
compose.yml        local dev services
docker-stack*.yml  production topology and the one-shot migration
docs/              design docs, decisions, exec plans, runbooks, guides
ref/               disposable, git-ignored implementation context
```

## Codemap

| Area | Owns |
| --- | --- |
| `signin` (`apps/api/src/signin`) | the sign-in service's client and OIDC application, sign-in and account creation (`/api/v1/auth`), linking a person (`accounts.ts`), Settings › Sign-in and security and Leave Ntumie (`/api/v1/me/sign-in`, `/api/v1/me/leave`) |
| `sessions` (`apps/api/src/sessions`) | `user_sessions`, the `session` and `signin` cookies, sealing with the server's key, revoking an account's access |
| `common/guards` | `AuthGuard`/`OptionalAuthGuard` via `resolveSessionUser` |
| `hubs` | hubs, their owner, managers and editors, and handle management (`HubsService`), the hub owner's plan (`plan.ts`: private is premium, read-only on the free plan), collection access policy — hub role → direct share → link key → public, independently for each collection (`CollectionPolicyService`); subscriptions (`hub_subscriptions`, the mute, subscriber counts) and blocks in a hub (`blockedIn`) |
| `email` (`apps/api/src/email`) | encrypted PostgreSQL outbox, BullMQ relay/worker, capture/Resend providers, signed delivery webhooks and cleanup |
| `sharing` | canonical previews (`site`, `hub`, `collection`), share entries and reported opens at `/share`; creator/resource-owner analytics and admin metadata obey existing access boundaries |
| `users` | self-service profile at `/profile` (username, full name, optional hub identity); there is no public person endpoint |
| `collections` | collection CRUD, Save a link (`/capture`), read settings and derived link keys, people and invitations by email, saves, `/discover`, public hub pages + handle resolution (`/hubs/by-handle/:handle`), `/me/{shared,saved,people}`, the immutable ID lookup (`GET /collections/:id`) |
| `resources` | items (links with server-resolved titles, same-owner collection references, headings that may be empty), notes, tags, moves with version checks, public-address rule, link preview |
| `imports` | private reviewed bookmarks/CSV/TXT drafts, shared metadata lookups and owner-authorized batched commits |
| `recovery` | service-authenticated, encrypted temporary payload storage for oversized interrupted web actions; no domain access authority |
| `exports` | synchronous export (`POST /exports`): markdown/PDF/Word, one document per collection, zipped when several — programmatic renderers, no queue |
| `avatars` | public active-account Gravatar proxy at immutable user-ID URLs; deterministic SVG fallback from safe seeds |
| `health` | liveness (`/health`) + per-dependency readiness (`/status`: postgres, queue Redis → ready/degraded/unavailable; 503 when postgres is down) |
| `comments` | collection discussion: questions, replies, accepted answers, one pinned question, hiding |
| `operations` | the Ntumie team (one admin, managers, moderators; `team-policy.ts` ranks): Team, Accounts and Verify identity, Holds, Hubs, Reports, the Audit log's team scopes, invitations |
| `notifications` | notices as id-only events written in their event's transaction (`notify.ts`) and drawn for their reader when read, the groups a person turns off, What's new (`/me/whats-new`) |
| `analytics` | reading counts: view and click beacons (once per event id) and a hub's Analytics for its owner and managers (`/hubs/:hubId/analytics`) |
| `support` | Help's Contact support (`POST /api/v1/support`): a message to the `SUPPORT_EMAIL` inbox through the email outbox, Reply-To the writer |
| `operations/` (`apps/api/src/operations`) | release and account jobs (the 30-day deletion and retried removal at the sign-in service, `account-deletion.ts`); the admin's server commands (`bootstrap-admin`, `transfer-admin`); at startup, creates the ntumie. hub and five official guides for the admin when missing, never overwriting them |

## Domain Model

```txt
User            — global identity, linked to auth by auth_subject. userId immutable; name
                  (the display name) and username editable; the full name and email
                  are the sign-in service's, changed in Settings.
                  Private timeZone preference is nullable (Automatic/device); explicit
                  IANA choices persist across devices (ADR-0045). plan free|premium:
                  only premium makes a collection private (ADR-0078).
                  Avatars use the backend Gravatar/generated projection; stored vendor
                  image URLs do not select the displayed picture. No role column.
Hub             — a publishing space and the tenant root. hubId immutable; ownerUserId
                  (exactly one owner; a person may own several); managers and editors
                  (ADR-0079); handle (unique, editable every 30 days; no reuse,
                  ADR-0043) — the public identity; name and description. Never empty;
                  may be hidden, or deleted after 30 days.
HubHandleReservation — issued handle and originating hub ID; survives hub deletion.
Collection      — belongs to a hub (hubId = owner). creatorUserId immutable
                  (provenance). title (not unique), description,
                  visibility (public|link|private), link_nonce (the link key is
                  derived from it, never stored), version.
Resource        — an item in a collection; the smallest unit of content.
                  kind = external_link (its own canonical `url`, one per
                  collection) | collection_link (linkedCollectionId) | heading.
                  title_override holds a section's text (never a link's
                  title), added_by_user_id (who added it), tags (ItemTag relation),
                  position, version. What belongs to
                  an item (address, page title, target) is fixed; a heading's
                  text and description, a link's note, tags and position are
                  editable (ADR-0076).
Tag             — UUIDv7 identity with a unique normalized name.
ItemTag         — item/tag association, retaining the item's tag order.
CollectionTag   — stored collection/tag association with an internal item count;
                  database triggers synchronize it with item assignments.
AuditLog        — unified content, operation and authentication evidence.
                  Actor/action/target/effect, with category-based access and
                  retention. Content events drive collection attribution.
LinkMetadata    — one row per canonical address: page title, description,
                  site name (text only); a pending row is the durable lookup
                  job the worker claims (docs/design-docs/collections-and-resources.md).
ShareEntry/ShareOpen — authenticated share requests and idempotent reported opens;
separate from grants, with creator history, owner aggregates and admin metadata.

CollectionShare — (collectionId, userId, role viewer|contributor). Per-collection
                  access for people outside the hub; kept while a hub role covers it. Feeds the shared/ surface.
CollectionInvitation — (collectionId, email, role, tokenHash, expiresAt). An
                  invitation to an address; accepted, it becomes a share.
CollectionSave  — (collectionId, userId, savedAt, linkNonce, title). A bookmark of
                  any collection the person can read; the last-seen title is
                  what an unavailable save shows. Feeds the saved/ surface.
CollectionComment — the collection's discussion (`docs/design-docs/discussion.md`).
CaptureReceipt  — user-scoped retry identity for Save a link (ids and an input
                  fingerprint only).
Team tables     — TeamMember, ServiceInvitation, CollectionHold, HubHold, Report,
                  PendingRemoval (`docs/design-docs/service-operations.md`).
HubSubscription — (hubId, userId, muted). A person's subscription to a hub;
                  hubs.subscriber_count follows it by trigger, HubDailySubscribers
                  keeps each day's gained and lost. HubBlock — (hubId, userId).
Notification    — one notice: recipient, kind, ids and a small detail, never text
                  (ADR-0082).
CollectionDailyViews/ResourceDailyClicks — daily reading totals, never who;
                  ReadingEvent makes a beacon count once (ADR-0083).
```

(No export entity: exports are synchronous and stateless — see `docs/design-docs/exports.md`.)

## Dependency Rules

- Controllers depend on services; services depend on `PrismaService` and
  policy helpers. Modules do not reach into another module's persistence.
- The sign-in client's types stay in `signin/` and `sessions/`; everything downstream
  consumes `AuthUser` from `resolveSessionUser`.
- Prisma schema, migrations, generated client, and `PrismaService` are
  backend-private. Clients consume the API over HTTP and the
  `@ntumie/types` wire contract only; `tooling/check-client-boundaries.ts`
  (run by `bun run verify`) fails if a client imports `apps/api` internals or
  Prisma.
- The raw-body Resend webhook mounts before the body parsers (`app.setup.ts`);
  global middleware must respect that ordering.
- Packages use the `@ntumie/*` scope.

## Client Surfaces

**Web** is the full surface (explore, hub page, collections, resources, tags,
sharing, saves, account); `PRODUCT.md` §5 lists what it has today. **Extension** is a
constrained capture companion (authenticate, pick collection, capture the tab
or selection via popup/context-menu/shortcut) using the existing
external-resource endpoint; no management surface, no reimplementation of
dedupe or publication rules; its authentication is still to be designed (the API takes the
session cookie only).

## Runtime Architecture

1. Request hits a controller under `/api/v1`.
2. Global `ValidationPipe` validates/transforms DTOs
   (whitelist + forbidNonWhitelisted).
3. Guards resolve the session (`resolveSessionUser`) and attach `AuthUser`.
4. Services enforce access and business rules, reading/writing through
   Prisma.
5. Successes use the `{ data, meta? }` envelope; failures use the stable
   error envelope `{ error: { code, message, requestId, details } }`, and
   every response carries a server-generated `X-Request-Id`. Growth-prone
   lists paginate by opaque cursor (`meta: { limit, nextCursor }`).

File responses (exports) bypass the JSON envelope: the body is the document
itself with `Content-Disposition: attachment`.

Authenticated mutations run inside one transaction holding a single advisory
lock and recheck the session under it (see `docs/RELIABILITY.md`); network
calls such as page lookups run in the worker, from rows written in the same
transaction (the outbox shape, as for email). Web forms submit asynchronously to
`/forms/[action]`, which checks Origin and calls the API. Interactive requests
receive cookie-preserving JSON continuations; native fallbacks receive redirects.
Next.js navigation and refreshed server output preserve the browser document.
The API remains authoritative; JavaScript-free parity is not required (ADR-0064).

## Deployment Shape

Production runs on shared Hashikome infrastructure under Docker Swarm. Each push to
`main` records a GitHub release of prebuilt, SHA-pinned GHCR images, which infra's
deploy agent pulls and applies; nothing builds on the server and secrets arrive as
`_FILE` inputs. See `docs/design-docs/infra-deployment.md`
and `docs/runbooks/release.md`.

## Cross-Cutting Concerns

Authentication, authorization policy, validation, request identity, auditing,
request budgets and telemetry cross module boundaries; the transactional email
outbox joins them. Shared infrastructure belongs under `src/common` or another
explicit shared boundary.

## Architectural Invariants

1. **Immutable IDs are the only identity.** Every entity keys on an immutable
   UUIDv7 (`userId`, `hubId`, `collectionId`, `resourceId`). Human-facing
   values — person **username**, hub **handle**, **display name**, emails — are human-facing
   attributes and never appear in authorization rules, foreign keys, or durable
   route contracts. A durable link uses `hubId`/`collectionId`; renaming a
   handle never breaks a saved reference.
2. **The hub is the tenant root, with exactly one owner.** A person may own,
   manage or edit several hubs (`hub.ownerUserId`, plus managers and editors).
   Every hub-owned query carries `hubId`; a route id or the current hub never
   proves access. Accounts may read, comment, receive shares and save collections without a hub.
3. **Ownership is a relationship, not identity.** A collection's owner is its
   `hubId`; a resource belongs to its collection. Collections never move between
   hubs; a hub passes to a new owner only by an accepted transfer to one of its
   managers. The immutable **creator** (`collection.creatorUserId`) is a record,
   not a role; it decides only which collections an editor may delete.
4. **Access is hub role first, then per collection.** The ways in are a hub
   role (owner, manager, editor), then a direct share (viewer/contributor), a
   valid link key while the read setting is `link`, or the `public` setting. There
   is no content-admin bypass. The hub owner's plan decides whether its
   collections may be private. Hubs are run subject to service availability
   restrictions; the Ntumie team's authority never grants a hub role or collection access.
5. **Collections are independent.** A grant applies to one collection and its
   resources. Referencing another collection grants no authority over it. There
   are no parent/child relationships or recursive ownership operations.
6. **Backend authority.** Business rules, validation, authorization, and
   derived state live in the API. Clients are replaceable delivery surfaces; a
   hidden control is not a permission check.
7. **Auth boundary.** Hashikome's sign-in service owns credentials and proofs; the
   product owns identity, its sessions, authorization, and workflows. Session
   resolution goes through `resolveSessionUser`; services consume `AuthUser`.
   Sign-up onboarding (the names and a generated username) is app-owned and
   callable from any sign-in path. A finished sign-in links the person, starts the
   session and records it in one transaction
   ([ADR-0080](docs/engineering-decisions/0080-sign-in-through-the-shared-sign-in-service.md)).
8. **Stable envelopes.** Success `{ data, meta? }`; failure
   `{ error: { code, message, requestId, details } }`; every response carries a
   server-generated PII-free `X-Request-Id`. Growth-prone lists paginate by
   opaque cursor.
9. **Naming boundaries.** Product branding stays out of schemas, table/column
   names, API fields, and env-var names.

Conventions: Bun toolchain + runtime; Prisma as the
backend-only persistence boundary behind a Nest `PrismaService`; PostgreSQL 18
with `uuidv7()` defaults; `timestamptz` UTC; camelCase API / snake_case
DB; global `ValidationPipe`; sign-in through Hashikome's sign-in service; Biome; `bun test`; committed `bun.lock`.

The non-negotiable invariants for contributors are listed in `AGENTS.md`;
security and reliability rules in `docs/SECURITY.md` and `docs/RELIABILITY.md`.

## Further Reading

- `PRODUCT.md`, `DESIGN.md`
- `docs/README.md` — the documentation map
- `docs/design-docs/README.md` — focused designs
- `docs/engineering-decisions/README.md`
- `docs/CORE_BELIEFS.md`, `docs/SECURITY.md`, `docs/RELIABILITY.md`
- `docs/runbooks/local-development.md`, `verification.md`, `migrations.md`
- `docs/exec-plans/tech-debt-tracker.md`
