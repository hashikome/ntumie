# Identity and handles

Status: implemented. Hub identity, the account's names, sign-in identity and the web URL
scheme. Settled in [ADR-0002](../engineering-decisions/0002-immutable-identities.md); sign-in in
[ADR-0080](../engineering-decisions/0080-sign-in-through-the-shared-sign-in-service.md).

[People and hubs](people-and-hubs.md) defines implemented separate usernames and
optional hubs; a person has no public page. Signup creates no hub; a hub comes with a
collection (ADR-0079).

## Identity

- **Handle** — a hub's public, unique editable address (YouTube-handle style,
  lowercase `[a-z0-9-]`, 3–60 chars, reserved words blocked, `ntumie` among them). It is a *handy
  way to reach a known hub* — `/@handle` resolves to the hub's page — never a
  key. The durable key is `hubId`. Owners may rename once every 30 days.
  Retired spellings cannot be reused even by the original owner and remain
  reserved after deletion (ADR-0043).
- **Hub display name** — free-form `hub.name`, the public name of the hub,
  independent of its owner, email and handle. It is neither unique nor a lookup key.
- **Hub description** — optional `hub.description`, shown on the public hub and
  edited in Manage › Hub › Profile.
- **Username** — the person's unique mutable identity (3–20 characters; ADR-0026), independent of the hub
  handle. It shows as plain text and opens no page; app routes and `ntumie` are
  reserved. Person references carry immutable `userId` plus the current username.
- **Display name** — `user.name`, exposed as `displayName` in the self-service
  profile (Settings › Account). The **full name** (`given_name`, `family_name`) is the account's at
  the sign-in service, used for its emails and changed in Settings › Sign-in and security. A public hub never names its owner. Comments, contributors and History show the username. The owner's
  direct-share list includes the invitee's name and email for managing access.
- **Sign-in** goes through Hashikome's sign-in service: a passkey, or a password with an optional
  authenticator; a new account proves its address with an emailed code. Usernames are not login
  credentials. See [sign-in](sign-in.md).
- **Account email** is the sign-in service's. It changes only in Settings › Sign-in and security,
  after Confirm it's you and a code to the new address; profile PUT/PATCH cannot change it or the
  user UUID. No hub or account transfer is implied.
- **Shared identity** keeps Ntumie's userId authoritative and its authorization its own; the
  identity provider never decides who may edit a collection ([identity-sso](identity-sso.md)).

## Web URL scheme

**Implemented:** [ADR-0053](../engineering-decisions/0053-id-only-collection-addresses.md)
makes `/c/<collectionId>` the only collection address, including browse links.
`/@handle` resolves hubs only; no hub or handle is embedded in collection URLs.
Collections are never transferred; access remains subject to current policy. Collection slugs and their uniqueness/lookup contracts are
removed; obsolete routes return 404 without aliases.

Durable references carry only the immutable id of the thing itself; every
mutable attribute — handle, title, owning hub — lives in the payload, never
the address. The public URL shapes are:

| URL | Job |
| --- | --- |
| `/c/<collectionId>` | **Permalink** — any collection. Survives title renames. Backed by `GET /api/v1/collections/:id`. |
| `/c/<collectionId>#item-<resourceId>` | One link within its authorized collection (an anchor; the reader shows every link, so it lands there). |
| `/h/<hubId>` | Stable hub page, backed by `GET /api/v1/hubs/:hubId`. Survives handle and name changes; hubs are not transferable. |
| `/@handle` | Hub page. Backed by `GET /api/v1/hubs/by-handle/:handle`. |

Both hub address forms show the same page to everyone: the hub's public
collections, sorted by Last updated or Name (`?sort=name`). Someone with a role in
the hub sees it as visitors do, with "Back to your hub" to Your home (`/home`);
Your home opens on the person's current hub. Nothing on the page grants API
access.

Rules that keep it drift-proof:

- Collection references navigate directly to `/c/<id>` with no parent context.
- Hub cards, discovery, copied links and references all emit `/c/<id>`.
- A bare top-level path is either the app's own route or a hub's `/@handle`;
  no bare word is a person ([people-and-hubs.md](people-and-hubs.md)).

## Account lifecycle

Leave Ntumie (Settings › Account), after every hub the person owns is handed over or deleted, signs
them out and schedules the account's deletion in 30 days; until then they can sign in and cancel it.
The admin's Deactivate ends in the same deletion. Then Ntumie's data is deleted and the account at
the sign-in service removed (retried until it answers). What the person added to others' hubs stays
without their name. Hub handles remain reserved permanently. Download your data is planned (a fake
door). See [sign-in](sign-in.md#leaving-ntumie),
[the 30-day deletion](service-operations.md#the-30-day-deletion) and
[ADR-0081](../engineering-decisions/0081-the-ntumie-team-and-the-account-lifecycle.md).

## Profile pictures

The shared avatar endpoint is public and viewer-neutral under
[ADR-0034](../engineering-decisions/0034-public-gravatar-avatars.md). For an active
account with a verified email, it serves proxied Gravatar
image bytes. Missing images or provider failure use a generated portrait, DiceBear's Notionists
(CC0) drawn from the account's id or its Shuffle seed (`/api/v1/portraits/<seed>.svg`); missing,
unverified, inactive and suspended accounts use that same fallback without contacting the provider.
A hub's generated picture is shapes on a square, never a portrait. Stored chosen-image URLs no longer
participate in selection. Existing vendor image fields are not erased.

Contributor lists, the collection bar's people and account navigation use the
same immutable `/api/v1/users/:id/avatar` address. Settings › Account shows the picture and links
to `/help/profile-picture`; Shuffle is a fake door. Help
explains that the picture is public and associated with the account email, and
offers an optional link to create or update a Gravatar. Registration is never
required, and missing images are never described as evidence that no Gravatar
account exists. Picture management remains at the provider; no upload/editor or
provider selector is added.

The API reads current eligibility and email for every request, then checks them
again after image retrieval to discard in-flight results from changed accounts.
User-ID responses remain private/no-store. The provider cache is keyed by the
normalized-email hash, not user ID. The post-fetch identity check rejects results if the stored
email or state changed during the request. An inactive account gets no cached picture. Cache entries are bounded
to 128; TTLs are one hour for pictures, 15 minutes for missing images and one minute
for failures.

Keep the existing fixed HTTPS origin, SHA256 normalization, `d=404`, G rating,
128px requests, five-second timeout, 256KB response limit, content-type/signature
checks and 16-request concurrency cap. Provider redirects are rejected. Hashes
stay server-side and never appear in browser markup or redirects. Provider
requests carry no viewer cookies or referrers; no profile API credentials,
profile requests or provider scripts are needed.

Richer Gravatar profile information is a later optional paid feature; field
selection, consent and backend entitlements remain to be designed. Local names,
display names, usernames, hub handles and authorization remain product-owned.

Official references (checked 2026-10-10):

- [Gravatar v3 LLMS.TXT guide](https://docs.gravatar.com/guides/llms-txt/)
- [Avatar requests](https://docs.gravatar.com/sdk/images/)
- [Email identifier normalization and SHA256](https://docs.gravatar.com/rest/hash/)
- [Profile API and authentication](https://docs.gravatar.com/rest-api/)

Avatar image requests and profile API calls are distinct; review the relevant
provider contract for each rather than assuming avatar display needs full-profile
access. Repository privacy and identity rules remain authoritative.
