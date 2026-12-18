# ADR-0081: The Ntumie team runs the service; an account is deleted 30 days after it stops

**Status:** accepted 18 December 2026 (the owner's decisions of 17 and 18 December 2026); built in
slice 5 of the redesign ([build plan](../exec-plans/active/build-redesign-in-slices.md)). Replaces
ADR-0009 (operator authority), ADR-0013 (permission roles and display labels), ADR-0022 (operator
account profiles) and ADR-0023 (account lifecycle and unified collection actions); their
still-binding parts are restated below and those files are removed. Widens
[ADR-0080](0080-sign-in-through-the-shared-sign-in-service.md) (deletion waits 30 days).

## Context

Running the service needs people who can act on accounts, hubs and public content without becoming
readers of private content. Until slice 5 that authority was two grants (`operator_grants`,
`admin_grants`, any number of admins), a fixed catalog of reasons, an account detail page with its
session table, a unified collections list with a "restrict access" action, and an admin's Delete
account that deleted at once. The locked prototype draws one team with ranks, free-text reasons, a
row of account actions that opens in place, Holds, Hubs and Reports, and an Audit log that tells
owners what the team did to what is theirs. The owner settled the gap map's questions and the
lifecycle on 17 and 18 December 2026 (the plan's Decision Log): each product runs its own people's
lifecycle, deleting waits 30 days, and the data belongs to the person, not the admin.

## Options considered

- **Keep the grants** (ADR-0009): operators and admins as separate grants, admins managing
  operators. Flat: there was no role between the two, so work on accounts needed an admin, and any
  number of people could be admins.
- **A permission builder** (configurable capabilities per person): flexible, but every screen and
  test would have to reason about combinations; three fixed roles cover the work.
- **One team with three ranked roles (chosen).** Admin, manager, moderator; nobody acts on someone
  at or above their own rank.

For the lifecycle:

- **Delete at once** (ADR-0023 and ADR-0080 as first written; slice 4): simple, but a mistake or a
  takeover is irreversible, and an admin could erase someone's data with one click.
- **Deactivate, then delete after 30 days (chosen).** Leave Ntumie (the person's) and Deactivate
  (the admin's) both stop the account; 30 days later the maintenance job deletes it. The person can
  cancel their Leave; only the admin reactivates a deactivated account.

What replaced what: `team_members` replaced the operator and admin grants and `admin_bootstrap`
(the grant tables are read by nothing and wait for a held drop); free-text reasons replaced the
reason catalog; Accounts' rows opening in place replaced the account detail page and its session
list (ADR-0022); Holds, Hubs and Reports replaced the unified collections list and
`collection.restrict_access` (ADR-0023); the 30-day deletion replaced the immediate one (ADR-0023,
ADR-0080). The role identifier `operator` became `moderator`, which ADR-0013's rule ("roles are
not renamed for wording") would forbid; it was not a wording change but a new role with a rank and
different powers (step 1 of slice 5), so it is a new identifier with this record, as that rule asks.

## Decision

### Roles are stable identifiers; labels are chosen per surface

Roles are stable identifiers that describe capability, in three separate scopes: per hub (`owner`,
`manager`, `editor`; [ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md)), per collection
(`viewer`, `contributor`) and the service's team (`admin`, `manager`, `moderator`). A hub's
`manager` and the team's `manager` share a word and nothing else. Each surface chooses the label that
serves its reader (the discussion's **Owner**, **Manager**, **Editor**, **Contributor**; sharing's
**Can view** and **Can contribute**; the team's **Admin**, **Manager**, **Moderator**). A label
change is a client change and a changelog entry, never an API or schema rename; a label never
implies a capability the role lacks; a new role is a new identifier, an engineering decision and a
policy change. The collection's **creator** is a record, not a role: set once, used for attribution,
and consulted for access only where ADR-0079 lets an editor delete the collections they made.

### The Ntumie team

- The team is `team_members`, one row per member, its role `admin`, `manager` or `moderator`, keyed
  by the immutable user ID. There is **one admin** (a partial unique index). The team is separate
  from hub and collection roles and grants neither.
- The admin comes **only from the server**: `admin:bootstrap-admin EMAIL` invites the first admin
  while there is none, and `admin:transfer-admin EMAIL` moves the role, with the ntumie. hub, to
  someone already on the team whose sign-in is set up; the old admin stays a manager, signed out.
  Both run at an interactive terminal with the address typed again, and are audited. The admin
  role never moves in the interface; no address in configuration, startup or first sign-up makes
  anyone admin. With no admin Ntumie serves normally and says so.
- **Rank decides who acts on whom.** The admin invites managers and moderators and changes a
  member's role; a manager invites moderators; each removes, and acts on the accounts of, only
  people below their own rank, never themselves. Moderators work reports and holds; managers also
  accounts, hubs and the team below them; some actions are the admin's alone (Deactivate and
  Reactivate, handing over, closing or reopening a hub).
- The role is read **in the request's transaction** on every team request, so a removal or change
  counts at once; it is never carried in the session. Every team request needs the cookie session
  (no `Authorization` header), and every team action a sign-in within 5 minutes.
- Removing someone from the team takes only their team role and the team invitations they sent and
  were sent. **It never touches their account**: on Ntumie everyone is a reader first, so an account
  never runs out of purpose.

### What the team can never do

- **No private content, ever.** No team role opens, lists, searches or exports a private collection
  or its title, impersonates anyone, edits a credential, or reads another hub's content events. A
  held collection is seen only as the hold's snapshot of what the public saw. Verify identity
  compares answers with private records and returns only a count.
- Account reads show recorded operational facts (identity, state, hubs and roles, how the person
  signs in, devices signed in, last completed sign-in). They never return credentials, tokens, IP
  addresses, user agents or private content, and they are audited. `last_login_at` is written only
  by a completed sign-in, in its transaction.
- A team role never implies permission to edit, delete, publish or share anything in a hub; the
  team's own levers are holds, hiding a reported comment, and the account and hub actions below.

### Every team action is audited, with the member's own reason

Each action carries a **free-text reason** (required, at most 500 characters), stored with the hold
or the account state and on its audit row, never written to the application's logs. Actions,
refused attempts and the team's reads are audited in the one log
([ADR-0024](0024-one-audit-log.md)) with immutable IDs; a team action keeps the country the network
reported, never an address or device. The backend advertises each row's available actions; the
interface never decides them. Team events are kept two years.

### Owners hear it from "The Ntumie team"

The team's actions on what is someone's (holds and hub actions on every hub they own or manage,
closed ones included; account actions on their own account) appear in that person's Audit log as
**The Ntumie team**'s: who on the team acted is never sent or searchable. A hold's reason is shown to
the hub's people.

### The account lifecycle

- States: `active`; `suspended` (the team's; no sign-in, the person's hubs hidden, nothing deleted,
  no end date); `inactive`, reached by the person's **Leave Ntumie** or the admin's **Deactivate**.
- Stopping an account (suspend, deactivate) ends its sessions, its team role and the invitations it
  sent and was sent; reactivating brings none of them back. Leave keeps what the person sent until
  the deletion, since they can cancel.
- Every hub a person owns blocks Leave and Deactivate until it is handed over or deleted; the admin
  can't leave.
- **Deleted 30 days later.** After 30 days from Leave or Deactivate the maintenance job deletes the
  person and what is theirs, their comments included (one others answered stays as "[deleted]"),
  while the links, sections and collections they added to others' hubs stay without a name; within the
  30 days the person can sign in and cancel Leave, and only the admin reactivates a deactivated
  account. The account at the sign-in service is removed with `people/remove`, queued in
  `pending_removals` in the deleting transaction and retried until auth answers (ADR-0080).
- A suspended person can't sign in to leave: they write to support from the account's address,
  support checks it is them with Verify identity, and the admin deactivates the account.

### Invitations stand for as long as their sender could send them

An invitation stands for as long as its sender could send it when they did. Moving the admin role
or a hub's ownership, and any role change, keep the invitations the person sent (the new holder
withdraws any they don't want); a role change withdraws the invitations addressed to them, so an
old offer can't restore a lost role. Leaving keeps what they sent; removal from the team withdraws
the team invitations they sent, suspension and deactivation everything they sent, and reactivating
doesn't bring it back. Acceptance checks
the invitation, never the sender. Every invitation lasts 7 days; Resend starts them again.

## Rationale

- Moderation without a privacy back door: the team acts on accounts and public content, and the
  rules that keep private content private stay one policy.
- Ranks let the work be shared without making everyone an admin; one admin, set at the server, is
  someone accountable for the service and hard to take over from a browser.
- Free-text reasons say what happened; a fixed catalog only said which box was ticked.
- Thirty days makes stopping an account reversible for a mistake, a takeover or a change of mind,
  while the data still goes, as the person asked.
- Owners learn what was done to what is theirs without the team member becoming a target.

## Constraints to preserve

- The team's role is read inside the transaction of each request; never in the session or a cache.
- No team path returns private content or private titles; account reads return no credentials,
  tokens, IP addresses or user agents.
- Nobody acts on themselves or on someone at or above their own rank; the admin role moves only at
  the server.
- Nobody on the team works what is their own: holds, reports and hidden comments on a hub they own,
  manage or edit (open or closed), or on a comment they wrote, are another team member's; the API
  offers no action on them and refuses one.
- Every team action carries a reason and commits with its audit row; a failed audit write rolls the
  action back. Cleanup of old events never lifts a suspension or a hold.
- Removing a team role never deactivates or deletes an account.
- Deletion happens only 30 days after Leave or Deactivate, rechecked under the person's row lock,
  and the account at auth is queued in the same transaction.

## Links

- [Service operations](../design-docs/service-operations.md) (the design: roles, screens, limits)
- [Service operations runbook](../runbooks/service-operations.md)
- [Sign-in](../design-docs/sign-in.md), [SECURITY.md](../SECURITY.md)
- [ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md), [ADR-0080](0080-sign-in-through-the-shared-sign-in-service.md), [ADR-0024](0024-one-audit-log.md), [ADR-0002](0002-immutable-identities.md)
