# Tenancy and access

Status: implemented. A person may own, manage or edit several hubs; each has one owner plus
managers and editors ([ADR-0079](../engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md)).
Collections are independent, with per-collection access through one policy service: hub role →
direct share → link key → public; product behavior in [PRODUCT.md](../../PRODUCT.md).

## Private is premium

[ADR-0078](../engineering-decisions/0078-private-collections-are-premium.md) amends
[ADR-0075](../engineering-decisions/0075-three-read-settings-and-derived-link-keys.md):
an account has a plan, `free` (the default) or `premium` (`users.plan`; no plans are
sold yet). Public and link-only collections are free and unlimited. The hub owner's plan decides:
only a premium owner's hub takes private collections, whoever makes them; otherwise the API refuses with
`premium_required` (`requirePlanFor`, `apps/api/src/modules/hubs/plan.ts`). A
remembered default of private falls back to Public for a free account.

A private collection whose owner is on the free plan is **read-only**: the policy
resolves `canWriteContent: false` and `readOnly: true` for the hub's people and its contributors,
who keep `keeps` (Export and comment moderation). Its people keep reading and
commenting; content writes and adding people fail with `collection_read_only`, and
accepting an open invitation is refused inside the transaction (`requireUnlocked`), so
the invitation is kept. Those who run the hub may still delete it, remove people, change roles, or
make it public or link-only, which unlocks it. Premium private collections have no
people limit. The operator's Set to Only people with access works whatever the plan.
Payment never grants access by itself.

## Collaborators

[People and hubs](people-and-hubs.md) implements optional hubs and separate
person usernames. Collection grants use `viewer` / `contributor`, with **Can
view** / **Can contribute** labels. [Manage](manage-workspace.md) is the shared owner/operator/admin workspace at
`/manage`. Its context-aware navigation does not alter the policy order or grant
operators private-content access.

## Access model

A single policy service (`CollectionPolicyService`) is the one source of truth.
For a collection it resolves the strongest independent grant:

1. **Hub role** — in the collection's hub: the owner, managers and editors read and write
   content (unless read-only, or the hub is deleted); the owner and managers manage.
2. **Direct share** — viewer or contributor on that collection.
3. **Link key** — a valid key (`?k=` or the `x-link-key` header) while the read
   setting is `link`: read and save, never comment.
4. **Public** — the read setting is `public`: read.

Otherwise the collection is **not found** (404, so callers cannot probe for
things they can't access). Reads that fail resolve to 404; writes a viewer may
not perform resolve to 403.

- **Manage** (import, read setting, Reset link, people, delete) is for **those who run the hub**,
  its owner and managers. An editor also deletes the collections they made.
- **Contributor** scope is content: the collection's title and description, its
  items, sections, notes and tags, unless the collection is read-only. Contributors
  never manage.
- Opening a link never creates a share: the key is checked on each request and
  nothing is remembered, so Shared with me lists only people added. A held
  collection can be made private, never opened wider.
- The link key is derived (HMAC of the collection ID and its `link_nonce`), never
  stored, and compared in constant time; Reset link replaces the nonce.
- Collection-reference metadata and exports authorize the destination separately.
  A source's link key is never forwarded to another collection.

`resolveMany` evaluates a batch using fresh account, availability, hub-owner and
share reads within that operation. It uses the same policy as single-collection
resolution, with no cache across operations. For a GET/HEAD request, the session
resolution that admitted the viewer already required an active account; the policy
reuses that proof for the same principal object for at most one second instead of
reading the account again. Writes, workers, copied principals and longer reads
re-read it; availability, ownership and share state are always read. Resource pages and exports share
the policy's batched reference projection: source and target must still belong
to the same hub, and only independently readable targets enter the projection.

## Roles and labels

Roles come in two separate scopes ([ADR-0013](../engineering-decisions/0013-permission-roles-and-display-labels.md)):

| Role | Scope | Comes from | Can |
| --- | --- | --- | --- |
| `owner` | Every collection in the hub | Owning the hub (`hub.ownerUserId`) | Read, write content, manage; hub-wide management in [Manage](manage-workspace.md); the hub's people, roles and handle; blocking is planned |
| `manager` | Every collection in the hub | Membership (`hub_members`), by an accepted invitation | As the owner, except managers, roles, the handle, hide, delete and transfer; invites and removes editors |
| `editor` | Every collection in the hub | Membership (`hub_members`), by an accepted invitation | Read and write content of every collection, private included; delete the collections they made; no Manage access or settings |
| `contributor` | One collection | A direct share (`CollectionShare`) | Read, write content |
| `viewer` | One collection | A direct share (`CollectionShare`) | Read |
| `operator`, `admin` | The service, site-wide | An accepted, verified invitation (`OperatorGrant`, `AdminGrant`) | Run service operations; never read private collections ([service-operations.md](service-operations.md)) |

The collection's **creator** (`creatorUserId`) is a record, not a role: set once and shown as
attribution. It is consulted for access in one place only: an editor deletes the collections they
made ([ADR-0079](../engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md)).
A hub role comes first in the policy; a direct share held by someone in the hub is kept, unlisted,
and counts again once they leave it.

Role names are stable identifiers in the API and database; each surface picks
its own label: the discussion badges authors **Owner**, **Manager**, **Editor** or
**Contributor**, the sharing surface reads **Can view** / **Can contribute**, operations reads
"service operator" / "service admin". Changing a label never renames a role.

## Service operations

The [service-operator contract](service-operations.md) adds explicit
product authority for account lookup, suspension/reactivation, all-session
revocation, public-content distribution holds and operator audit. Grants use
immutable user IDs, separate from collection roles. Startup invites an initial
admin; emailed-token consent creates only new recipients' named accounts.
Every recipient then verifies a fresh invitation-bound email OTP, including
matching signed-in sessions. Only successful verification creates the role and
session, atomically with proof consumption and audit. Admins invite/revoke
operators, whose verified acceptance is also required. Emergency zero-admin
recovery issues a fresh invitation instead of granting access. No private-content inspection, impersonation or credential override.

Account/collection restrictions are evaluated before the access grants
above, and on list/export/auth paths. A suspended owner cannot authenticate and
their hub's content is unavailable to others. A held collection remains
available to its active owner, and to the managers and editors who were in the hub when the hold was
placed, for correction, but to nobody else, anyone who joins the hub later included;
no read setting change, new person or accepted invitation can bypass the hold. References confer no access.
Recovery preserves owner settings without restoring revoked sessions/grants.
Actions and audit are atomic. The linked contract owns concurrency, authority
lifecycle, privacy and retention details. The web console (`/manage`) searches
accounts by email or handle, resolves a public collection from its link, manages
the operator team and filters the audit; search text never appears in URLs.

## Search and discovery

Discover and in-hub search are built ([ADR-0074](../engineering-decisions/0074-search-in-postgres.md)):
visitors' indexes cover `visibility = 'public'` collections only, and in-hub search
covers what the viewer can read. **Popular tags** come from public collections
active in the last 90 days; other collections never contribute. No date-range filter.

## Out of sight

One rule, in one home (`modules/hubs/availability.ts`), serves the policy, the hub's page, Discover,
search and name links ([ADR-0079](../engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md)).
A hub is open to everyone while its owner's account is active and it is neither **hidden** nor
**deleted**. Otherwise only its people see it and its collections: its owner, managers and editors
while it is hidden or its owner is suspended or deactivated, its owner alone while it is deleted
(during the 30 days before the purge, managers and editors hold no role in it). A hold keeps a
collection out of sight for everyone outside its hub, and for a manager or editor who joined after it
was placed: their `hub_members.created_at` is later than the active hold's `updated_at`, which only
hold and release write. `heldFromMember` finds those collections; `availableCollections` (reads) and
`hubCollectionsFor` (Manage, the Audit log's titles, imports) leave them out. A change of role never
touches `created_at`, and a transfer gives the old owner the hub's own, so neither shuts anyone out.

A deleted hub also takes no new work: the policy refuses content writes in it, creating a collection
locks and checks the hub, and new collections, saves and imports go to `hubForNewWork` (the current
hub, else another live one, else a new one), never to a deleted current hub. Its owner still opens it
to restore it. An import draft already in it is out of reach until then.

Out of sight means: the hub's page and its
collections answer not found, Discover and search leave them out, a save shows "Currently
unavailable", and a name links to the next open hub its person owns, or none.

## Ownership

Collections never change hubs
([ADR-0077](../engineering-decisions/0077-collections-stay-in-their-hub-and-comments-are-always-on.md)),
and the account email is fixed (see [identity and handles](identity-and-handles.md)). A hub's
ownership passes only by **transfer**: its owner names a manager of at least 7 days, who accepts
from an emailed link (`/invitations/accept`, a hashed single-use token in `hub_transfers`, at most
one per hub, no expiry). Accepting swaps owner and manager in one transaction under the hub's row
lock; the old owner stays on as a manager from that day. The transfer lapses when its manager stops
being one (made an editor, removed, or leaving) and ends when its owner cancels it or deletes the
hub. A new owner on the free plan makes the hub's private collections read-only; the popup and the
email warn when the hub has any.

## Public collections and saves

- **Public** puts a collection on **Discover** (`GET /discover`) and its hub's
  page; Anyone with the link and Only people with access are never listed. A hub's
  page opens for everyone, also while it has no public collection ("No public
  collections yet."); `hubs.public_collection_count` counts them.
- **Each setting is independent.** A public source does not expose any referenced
  collection; its unreadable references remain neutral unavailable entries.
- **Saves.** Anyone who can read a collection can save it, link readers included;
  a save made through a link keeps that link's nonce and opens only while the link
  works. A save the person can no longer read stays in Saved as "Currently
  unavailable", showing only `collection_saves.title` (the title as they last saw
  it) and when they saved it, with no live title, setting or activity; it revives
  when they can read it again.
- The handle is not a global search facet: someone who knows the hub goes to
  `/@handle`, and a collection's page links to its hub.
- **shared/ vs saved/** — never mixed. shared/ is access *granted to you*
  (`CollectionShare`); saved/ is what *you chose to keep* from what you can
  read (`CollectionSave`). A share grants access; a save grants nothing.
