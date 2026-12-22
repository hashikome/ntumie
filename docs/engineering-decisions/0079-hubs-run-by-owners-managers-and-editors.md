# ADR-0079: Hubs are run by an owner, managers and editors

**Status:** accepted 14 December 2026 (owner decisions of 7 and 14 December 2026); built in slice 3 of
the redesign ([build plan](../exec-plans/active/build-redesign-in-slices.md)); the owner's account,
invitations and the team's part brought up to date with slice 5 on 18 December 2026
([ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)); widened with subscriptions and
blocking in slice 6 on 23 December 2026

**Replaces:** ADR-0001 (Google-Drive tenancy, one hub per user), ADR-0014 (one management workspace),
ADR-0017 (hubs as entities with members, rejected), ADR-0018 (people and hubs are separate
identities) and ADR-0069 (hubs come with the first collection). Their still-binding parts are restated
below; those files are removed. **Amends:** [ADR-0077](0077-collections-stay-in-their-hub-and-comments-are-always-on.md)
(a hub's ownership may pass to a manager) and [ADR-0078](0078-private-collections-are-premium.md)
(the hub owner's plan decides).

## Context

Until now a hub was one person's optional publishing space: at most one per person, created with their
first collection, never transferred, with no memberships or hub roles. Collaboration happened only per
collection, through viewers and contributors (Google Drive's model). Hubs with members, managers and
transfer had been explored and rejected as an organizations feature belonging to another product.

The locked redesign prototype treats hubs as YouTube treats channels and Google Drive its shared drives:
a person owns, manages or edits several hubs and switches between them, and a hub keeps going when
the people working on it change. The owner decided the roles, then settled the remaining questions
(the slice 3 gap map's twelve questions, "proceed as recommended"; the build plan's Decision Log).
Production already has real hubs, each with one owner.

## Options considered

- **One hub per person, per-collection sharing only** (ADR-0001, ADR-0018; the replaced model).
  Simple authorization with no membership state, but a hub could not be run by more than one person,
  outlive its owner's involvement, or be one of several spaces a person keeps; every hub screen assumed
  "the signed-in person's hub".
- **Organizations with members** (ADR-0017's rejected option): people keep personal accounts and join
  organizations that own hubs. Brings a second tenant layer, organization settings and billing that
  the product does not need.
- **Several hubs per person, each with one owner plus managers and editors (chosen).** Roles are scoped
  to one hub; there is no organization above it. Per-collection sharing stays for people outside the
  hub. The earlier objection to memberships (organizations are another product's scope) no longer
  applies: no organization layer, billing or settings come with it, only roles on one hub.

**Trade-off.** Membership state returns, which ADR-0001 was written to avoid: the policy service reads
the viewer's hub roles for every batch it resolves, and invitations, leaving, removal and transfer must
stay consistent with it. In return a hub can be run by several people and outlive any one of them.

## Decision

### People and hubs

- A **person** (the account) has an **@username** and a name. A **hub** is a publishing space with its
  own **name**, **@handle** and description. People act as themselves: they comment, contribute and are
  invited by email, with or without a hub. Others **subscribe to hubs**; people are not followed.
- Only hubs have addresses: `/@handle` and `/h/<hubId>`. A person has no page of their own. A public
  hub never names its owner. A person's name, wherever it appears beside what they wrote, links to the
  oldest visible hub they own, else it is plain text; never to the hub they happen to be in.
- Usernames and handles are separate namespaces, and neither takes the app's reserved route names
  (username availability: [ADR-0026](0026-username-availability.md)). A new hub's handle avoids
  other people's usernames as well as existing handles and reservations; a person's first hub takes
  their own username as its handle when free (else numbered, by the same rule), and a person may rename their own hub to it. Retired handles stay reserved forever, including after a hub is deleted
  ([ADR-0043](0043-deliberate-hub-handle-changes.md)); handle edits follow
  [ADR-0042](0042-editable-hub-handles.md).
- A person may own, manage or edit any number of hubs. There is no total limit; a creation budget
  (about five new hubs a day per person) stops handle squatting.
- The hub a person is working in is remembered per person (`users.current_hub_id`). It chooses what
  Your home and Manage show; it is a preference, never a permission.

### Roles

Each hub has exactly one **owner** (`hubs.owner_user_id`), and any number of **managers** and
**editors**. The owner is never also a manager or editor of the same hub.

- **Owner:** everything. Only the owner adds or removes managers, changes anyone's hub role, changes
  the handle, hides, deletes, restores or transfers the hub, and deletes the hub's last collection
  (with the hub).
- **Managers:** run the hub with the owner: every collection (read settings, Manage access, delete),
  the hub's profile (name, description, picture), Manage, and inviting and removing editors.
- **Editors:** read and edit every collection in the hub, private ones included; delete only the
  collections they made; Manage shows them Collections, People (read only, with Leave) and their own
  Audit log events. The creator of a collection (`collections.creator_user_id`) is an access input for
  this one rule and nothing else.
- Managers and editors join only by an emailed invitation that lapses after 7 days (Resend restarts
  it). An address with no account can be invited and accepts at sign-up. Managers and editors may
  leave; removing someone keeps what they made in the hub. Hub roles never reset anyone's sign-in.
- A member whose account isn't active keeps their role. Those who run the hub see them in People,
  marked only "Inactive", and can remove them; they can't be given the hub, and everyone else's
  lists of the hub's people leave them out.
- The team's stopping an account (suspension, deactivation) and its deletion cancel the hub and
  collection invitations it sent, and their unsent emails, as they do the team invitations it sent;
  Leave Ntumie keeps them until the deletion, since the person can cancel it
  ([ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)).
- Someone who already had collections shared with them directly keeps those shares when they join the
  hub; the hub role covers them while it lasts, and they apply again if the person leaves.

### Collection access

- Collections are the unit of sharing with people outside the hub. One policy service
  (`CollectionPolicyService`) resolves access for each collection independently, in this order:
  **hub role** (owner, manager, editor) → **direct share** (viewer, contributor) → **link key** (read
  setting Anyone with the link, [ADR-0075](0075-three-read-settings-and-derived-link-keys.md)) →
  **public**. There is no content-admin bypass.
- The hub owner's plan decides whether the hub's collections may be private, whoever chooses the
  setting ("the owner pays", [ADR-0078](0078-private-collections-are-premium.md)): a manager makes a
  collection private only in a premium owner's hub, and a free owner's private collections are
  read-only for everyone in the hub.
- A collection on hold is for the people who were in its hub when the hold was placed, and always for
  its owner. Someone who joins (or comes back) after it can't open, list, search, save to or export
  it, see its discussion or its title in the Audit log, until the release; the rest of the hub is
  theirs as usual. The date that counts is when they joined (`hub_members.created_at`), never
  `since`, so a change of role moves nobody either way; an owner who hands the hub over counts from
  the hub's start. Joining must not be a way around a hold.
- Collections stay in the hub where they were made ([ADR-0077](0077-collections-stay-in-their-hub-and-comments-are-always-on.md)).

### A hub's life

- **Creation.** A hub is created only together with a collection, atomically: a person's first hub
  with their first collection (a first saved link, Start a collection, or an import's first committed
  collection), further hubs through Start a hub, which names the hub and starts its first collection.
  A first hub is named "<First>'s collections" from the first word of the person's display name (else
  their username), with its handle from the username; both are editable at once, and nothing asks for
  a hub name before the first save. Account creation (email or Google) never creates a hub. Reading,
  saving (bookmarking) a collection, accepting a collection invitation and commenting never create or
  require one. Creation is idempotent
  under concurrent first saves.
- **Never empty.** A hub always has at least one collection. Its last collection is deleted only with
  the hub, by the owner ("Delete both": the hub's 30-day deletion, the collection staying in it
  until the purge, both restorable); anyone else is told why, and the API refuses
  (`hub_never_empty`) under the hub's row lock. An import draft started by someone with no hub waits
  on them (`import_drafts.hub_id` null) and its hub is made, or chosen, with its first committed
  collection, in that commit's transaction. Existing empty hubs are deleted by their own migration
  only with the owner's go at the time, and only those holding no import draft.
- **Visible.** A hub with no public collections still opens for visitors ("No public collections
  yet"); its page lists only its public collections. **Hide** (owner only) is the explicit way out of
  sight: the hub and every collection in it disappear for everyone but its owner, managers and editors,
  including people a collection was shared with; it is left out of Discover, search, counts and name
  links; its handle stays reserved; subscriptions are kept but leave the subscriber's list, and saves
  show "Currently unavailable". Nothing is deleted, and the hub's people keep working. Show reverses it.
- **Delete** (owner only, its handle typed): the hub, its collections and its subscribers go after
  30 days (`hubs.deleted_at`, `delete_after`); until then only the owner sees it and can restore it,
  and its managers and editors hold no role in it. It takes no new collections, links or imports,
  and stops being its owner's current hub: what they make next goes to another live hub of theirs,
  or, with none, starts a new one as a first hub would. The switcher still lists it, and choosing it
  opens it to be restored. A purge job deletes hubs past `delete_after`,
  batched and rechecked under each hub's row lock, recorded as a deployment operation; the handle
  stays reserved.
- **Transfer** (owner only): to a manager of at least 7 days, who accepts by email; the old owner stays
  on as a manager. At most one waits per hub (`hub_transfers`, a hashed single-use token, no
  expiry). A transfer lapses if the target stops being a manager (role change, removal, leaving)
  and ends with Cancel or the hub's deletion. A transfer to a free-plan owner goes ahead with a
  warning (the popup and the email, when the hub has private collections) and makes the hub's
  private collections read-only. While the owner's account isn't active the transfer can't be
  accepted, since it would open a hub the team has closed; it waits and works again if they return.
- **The owner's account.** A person cannot leave, and the admin cannot deactivate them, while they
  own any hub (one being deleted aside); it is transferred or deleted first. The API refuses with
  `hand_over_required`. A suspended owner's hub stays open to its people and is out of sight for
  everyone else. A hub whose owner is gone or abusive is held by the Ntumie team, then handed by the
  admin to one of its managers or editors, or closed (deleted with its content after 30 days unless
  reopened).
- **Out of sight**, holds included, is one rule in one home (`modules/hubs/availability.ts`), used by
  the policy, the hub's page, Manage, the Audit log, imports, Discover, search and name links.

### Subscribers and blocking

- A person **subscribes** to a hub, never to a person. A subscription is the person's
  (`hub_subscriptions`, keyed by the hub's id, so a rename never breaks it) and carries a mute (the
  bell): muted, they stay subscribed without its notices. The hub's own people don't subscribe to
  it: joining a hub ends a subscription to it. A hub's subscriber count is public
  (`hubs.subscriber_count`, kept by a trigger); who subscribes is seen only by its owner and
  managers, who can remove a subscriber.
- **Blocking** is the hub's, by its owner or a manager: it ends the account's subscription, direct
  shares and collection invitations in the hub, and the hub invitations its blocker could revoke
  (a manager's block leaves the owner's invitation to be a manager, which a blocked account can't
  accept); while it lasts the hub refuses the account's subscribe,
  comment, share and invitation with each action's own neutral refusal, so the person is never told.
  Reading settings still apply to it as to everyone: blocking is not a way to unpublish. The hub's
  own people are removed, never blocked. Block and Unblock are audited.

### Manage and the audit log

- One workspace, Manage at `/manage`, serves hub owners, managers, editors and the Ntumie team; its
  sections and actions follow the person's capabilities, with no separate service console. Its hub
  sections act on the current hub. Owner and service API contracts stay separate.
- Every hub request names the hub (`hubId`), and the API resolves the caller's hub role in the same
  transaction as the read or write; owner-only writes and every change to the hub's people lock the
  hub row, because a transfer or another change to its people can change the caller's role.
- A hub's Audit log: the owner and managers see every event in the hub and its collections, editors
  their own; sign-in and security events stay personal ([ADR-0024](0024-one-audit-log.md)).
- Manage › Access (everyone with access across the hub's collections, by person, and its link-only
  collections with their links) and Manage › Comments (every discussion on them) are for those who
  run the hub. Their changes go through each collection's own share, setting and moderation rules;
  the hub-wide lists only gather them.

## Rationale

- People already run channels and shared drives this way: a space with one accountable owner that
  others help run, and that can change hands without moving its content.
- Roles scoped to one hub give teams what they need without an organization layer; the owner stays
  the one who pays, deletes and hands over.
- Keeping one policy chain, with the hub role as its first step, keeps authorization in one tested
  place; per-collection grants still cover everyone outside the hub.
- A never-empty hub, a visible page and an explicit Hide replace inferred states (hidden when empty,
  not found until public) with ones the owner chose.

## Constraints to preserve

- Every hub-owned query carries `hubId`; route IDs and the current hub never prove access. Durable
  references use `hubId` and `collectionId`, never a handle or username ([ADR-0002](0002-immutable-identities.md)).
- Collection access goes only through `CollectionPolicyService`. A grant applies to one collection;
  references and links never inherit it ([ADR-0008](0008-references-grant-nothing.md)).
- Hubs and collections are owned; people never are. Contributors, viewers, managers and editors are
  people, never hubs; access never comes from a username or handle.
- Exactly one owner per hub at every moment; a transfer swaps owner and manager in one transaction.
- The plan check is the API's, read from the hub owner's account.
- The API authorizes every read and action; navigation and the current hub are never permissions.
- The Ntumie team's authority is separate and never grants a hub role or private reads; service
  sections never expose private titles or content ([ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)).
- No path deletes a hub or a person's data without its owner's action or the owner's go at the time,
  except the Ntumie admin's Close hub (on a hub the team holds) and Deactivate, each of which waits
  30 days and can be reversed within them ([ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)).

## Consequences

- The schema drops the one-hub-per-owner constraint and gains hub membership, invitation and transfer
  state, hidden and deleting states, and `users.current_hub_id`; existing hubs keep their owners and
  gain no members.
- Every screen and endpoint that found "the signed-in person's hub" takes a hub and checks the role.
- `AGENTS.md`, `ARCHITECTURE.md`, `PRODUCT.md`, `docs/SECURITY.md` and the design docs for tenancy,
  people and hubs, identity and handles, Manage and bulk import are made current with the slice.
- Imports (a new draft, its review and its commits) are for those who run the hub, the owner and its
  managers, as [ADR-0012](0012-bulk-import-through-reviewed-drafts.md)'s management authority; editors
  have no Import.

## Links

- [Tenancy and access](../design-docs/tenancy-and-access.md)
- [People and hubs](../design-docs/people-and-hubs.md)
- [Manage](../design-docs/manage-workspace.md)
- [Monetization](../design-docs/monetization.md)
- [Build the redesign in slices](../exec-plans/active/build-redesign-in-slices.md) (slice 3)
