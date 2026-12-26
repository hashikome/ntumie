# Service operations

Status: built (slice 5 of the redesign). Decision:
[ADR-0081](../engineering-decisions/0081-the-ntumie-team-and-the-account-lifecycle.md); the
lifecycle's sign-in side is [ADR-0080](../engineering-decisions/0080-sign-in-through-the-shared-sign-in-service.md).
Procedures: the [service operations runbook](../runbooks/service-operations.md). The team's pages
live in the shared [Manage workspace](manage-workspace.md); the prototype draws every screen.

The Ntumie team keeps the service running: reports from readers, holds on public collections and
hubs, accounts, and the team itself, each action with a free-text reason in the Audit log. Nobody
acts on someone at or above their own role, and no role reads private content. The team's API is
`/api/v1/operations/*` (Team at `/api/v1/operations/team`) and `/api/v1/manage/audit`; the code is
`apps/api/src/modules/operations/` and `apps/api/src/operations/`.

## Roles and ranks

The team is `team_members`, one row per member (`role` admin, manager or moderator, `since`),
keyed by user ID. There is one admin (a partial unique index). Ranks run moderator < manager <
admin; `team-policy.ts` holds each role's powers and the rank rule (`outranks`). Nobody works
what is their own: on a hub they own, manage or edit (open or closed), and on a comment they wrote,
Reports and Hubs offer them no action and the API refuses one (`ownStake`); another team member
handles it. Holds lists every held collection with Release, which the API refuses on their own.

| Role | Pages | May |
| --- | --- | --- |
| Moderator | Reports, Holds, Analytics, Audit log | Hold and release public collections; hide a reported comment; dismiss a report or pass a hub's to a manager |
| Manager | Those, and Hubs, Accounts, Team | Also hold and release hubs; act on accounts below their rank; invite and remove moderators; pass a hub's report to the admin |
| Admin | All of them | Also invite managers, change a member's role, Deactivate and Reactivate accounts, hand over, close and reopen a held hub |

- The role is read inside each request's transaction (`teamRoleOf`), and only while the account
  is active: a role removed or changed counts at once, and it is never carried in the session.
- Every team request needs the cookie session; a request with an `Authorization` header is refused.
  Every team action needs a proof within 10 minutes (`verified_at`: a sign-in with a passkey or the
  authenticator, a new account's set-up, or Confirm it's you); an older one answers `confirm_required`, the popup asks
  Confirm it's you as its second step, and the action goes once more with its operation ID.
- A refused request is audited (`access.denied` for a missing role, cookie or recent sign-in;
  `action.denied` for an action the API refuses).
- The side list's **Service** group holds Hubs, Holds and Reports; **Platform** holds Team and
  Accounts; Analytics and the Audit log follow.

The admin comes only from the server (`admin:bootstrap-admin EMAIL`, then `admin:transfer-admin
EMAIL`, [below](#the-admin)). The team is separate from hub and collection roles and grants neither.

## What the team never does

- Open, list, search or export a private collection or its title, read another hub's content
  events, impersonate anyone, or change a credential. Resetting a sign-in and changing an email
  stay in the sign-in service's console.
- See a held collection's content: Holds shows the hold's snapshot of what the public saw.
- Read Verify identity's records: it returns a count.
- Read IP addresses, user agents, tokens or credentials: account rows show operational facts only.

## Team

`/manage/team`, for managers and the admin (`team-list.tsx`).

- **Filters**: Search (name, username or email), Role and Status (Everyone, Active, Invitations),
  kept in the address, with the count ("4 people · 2 invitations").
- **People**: each member as a row that opens into Person (name, username, email, "{Role} since
  {date}", their Audit log) and On the team (invited by whom and when, their last action and how
  many in the last 30 days, reads left out), then the actions. The admin's **Change role** is a
  dialog of the roles (Moderator or Manager, each with what it does) that takes effect at once after
  Confirm it's you; a role change keeps the invitations the member sent and withdraws those
  addressed to them. **Remove** (red, quiet) asks first, with a
  required reason: "They keep their account, but lose the team's pages and audit events at once.
  Inviting them again is the only way back." Removing withdraws the team invitations they sent and
  were sent, and never touches their account. Each row offers only what the reader may do: someone below
  them, never themselves.
- **Invite** (top right): an address and a role below the reader's (the admin a manager or a
  moderator, a manager a moderator). An address already on the team (`already_on_team`) or already
  invited (`already_invited`) is said so. The email names the inviter ("Zawadi Said, a manager on
  the Ntumie team, invited you…").
- **Invitations**: "Expires {date}" while waiting; "Expired {date}" or "Revoked {date}" in red,
  kept 30 days from that date with Resend only; accepted ones are not shown. Resend (a new token and
  7 days from now; the earlier link stops working) and Revoke (the link stops working at once) both
  ask first. Hub invitations on Manage › People follow the same states. A revoked invitation keeps
  its row (`revoked_at`, with a token hash nobody holds), because `cancelled` also covers a
  replacement, a removal and the admin transfer; after the 30 days the API's maintenance deletes it,
  and an expired one, with the address it was sent to.

Every invitation lasts 7 days. The emailed token travels only in the fragment of
`/invitations/accept#token=…` and only its digest is stored. The card
(`POST /api/v1/invitations/preview`, consuming nothing) is shared with hub invitations and
transfers: a new address gives a first and last name, confirms an emailed code and chooses how it
signs in; an existing account signs in. Its button is **Continue to Ntumie**. Acceptance
(`POST /api/v1/invitations/team/accept`) runs with the invited address's own session, writes the
role, the accepted state and the audit row in one transaction, and checks the invitation, never its
sender.

**An invitation stands for as long as its sender could send it.** Moving the admin role or a hub's
ownership, and any role change, keep what the person sent; leaving Ntumie keeps it until the
deletion. Removal from the team withdraws the team invitations they sent; suspension and
deactivation withdraw everything they sent (team, hub and collection invitations); reactivating
doesn't bring it back. A role change withdraws the invitations addressed to the person, so an old offer
can't restore a lost role. The admin's invitation stands while there is no active admin.

## Accounts

`/manage/accounts`, for managers and the admin. A search takes an exact user ID, or words matched
in the name, username, email or the handle of a hub they own; with three letters or more it also
lists the invitations waiting for an address that contains them, each with the role it offers and
where to (a hub by name, the team, or a collection by title with its hub). **Role** (Admin,
Manager, Moderator, No team role) and **Status** (Active, Suspended, Deactivated, Leaving Ntumie)
narrow the list (`role` and `state` on `GET /operations/accounts`, kept in the page's address and the
cursor), and the count says "{matching} of {total} accounts" while filtered (`meta.total`,
`meta.matching`). The search text is never written to the audit; a lookup records its outcome, and the
one account it found.

A row opens in place (`/manage/accounts/<id>`, `GET /operations/accounts/:id`) with: every hub
with the person's role in it, owned first; how they sign in (passkeys, password, authenticator, as
the sign-in service's `person` answers, read outside the transaction; nothing if it can't answer);
devices signed in now; their team role and since when; their state, with the team's reason and the
deletion date where there is one; and the last completed sign-in (`last_login_at`, written only by a
completed sign-in, in its transaction). Opening a row is audited (`account.read`).

Its **one row of actions**, least to most severe, comes from the API (`availableActions`,
`account-actions.ts`); each asks first, with a required reason:

| State | Actions |
| --- | --- |
| Active | Sign out (when they have a session), Verify identity, Suspend, Deactivate |
| Suspended | Verify identity, Lift the suspension, Deactivate |
| Deactivated | Reactivate |
| Leaving (their own Leave Ntumie) | None: only they can cancel it |

- Managers and the admin act only on accounts below their own rank, never their own; Deactivate and
  Reactivate are the admin's.
- **Sign out** ends their sessions on Ntumie only; they can sign in again at once.
- **Suspend** stops the account with no end date: sessions, team role and the invitations they sent
  and were sent end; sign-in is refused (`sign_in_suspended`); their hubs and collections are out
  of sight for everyone outside them. Nothing is deleted. **Lift the suspension** lets them sign in
  fresh; nothing that ended comes back, and holds still apply.
- **Deactivate** (admin) stops the account the same way (`inactive`), refuses sign-in
  (`sign_in_deactivated`) and schedules the deletion in 30 days. Every hub the person owns blocks
  it: pressed then, Deactivate opens a popup naming the hubs to hand over or delete first (the API
  refuses with `hand_over_required`). During the 30 days what they wrote in others' hubs stays under
  their name, marked Deactivated; at the deletion their comments go (one others answered stays as
  "[deleted]"), and what they added to others' hubs (links, sections, collections) stays without a
  name. **Reactivate** (admin) cancels the deletion; they sign in fresh.
- Each command takes the account's version and an operation ID: a stale version answers 409, the
  same ID with the same payload returns the recorded result, and with another payload conflicts.

A suspended person can't sign in to leave: they write to support from the account's address, support
checks it's them with Verify identity, and the admin deactivates the account.

## Verify identity

Someone who lost their way in writes to support from the account's address with three answers.
The admin, and only the admin, types them in Accounts (`POST /operations/accounts/:id/identity`,
`identity-check.ts`, `identity-check-popup.tsx`) and learns only how many matched, never the
account's records or which answer was wrong. The admin is the one who resets a sign-in in the
sign-in service's console, so no one else probes an account's records through the count. It runs
for active or suspended accounts, never the admin's own; the API refuses anyone else (403) and
offers no check to them (`identity: null`).

- The three answers are things the person recorded themselves and can read off their own
  collections; none is public or shown to the team:
  - **the title of one of their private collections** that only they can read;
  - **an email address they shared a collection with or invited**: any share on a collection in a
    hub they own, or any collection or hub invitation they sent, or anyone who joined a hub on their
    invitation;
  - **a link they saved in the last 30 days** in a collection only they can read, where **the site
    is enough**: the host, without a scheme or a leading `www.` ("rhs.org.uk" matches
    `https://www.rhs.org.uk/advice`).
- A collection only they can read is private and has never been read by anyone else: never made
  public or link, shared, invited to, or in a hub with managers or editors (`collections.shared_at`,
  set by database triggers on each of those and never cleared). Anyone who has read a collection,
  now or before, knows its title, its links and their own address, so counting it would hand one
  collaborator every answer. Collections made before `shared_at` existed count as shared: who read
  them was not recorded.
- A title Ntumie gave ("Saved links, 7 Oct", for a collection made by saving a link) never counts:
  anyone can guess it.
- When they joined is not asked: it is Ntumie's own record, shown to the team, and nothing the
  person would know.
- Only whole values match, after trimming and case-folding; a fragment of a title or an address
  matches nothing, and a link's site must be the whole host.
- **Two of three** say it is the person, and **one of them must be the title**: it is the answer no
  one else holds. Without it, the address and the site (each guessable by someone who knows the
  person) count once at most, so someone with no collection only they can read can't be verified
  this way. The
  popup shows the last check's count and the checks left.
- **3 checks an account a day and 5 a week** (rolling 24 hours and 7 days, counted from the audit),
  one at a time under the person's row lock; with none left, Verify identity opens a popup that says
  so ("No checks left today", or "this week").
- Each check needs a reason and is audited (`account.verify_identity`) with the count and the reason,
  never the answers.

A match lets the admin reset the person's sign-in in the sign-in service's console.

## Holds

`/manage/holds`, for the whole team. A hold hides one public collection from everyone outside its hub
until it is released.

- The count ("3 held collections", "1 of 3" while searching), then one **Search** (Title, hub, link or
  ID): words narrow the held list (its snapshot's title, hub handle or reason); a pasted `/c/<id>`
  address or bare ID of a public collection in an open hub that isn't held shows it as a row to hold
  (anything else isn't shown, and the lookup records `no_match`).
- **Hold** with a reason. The hold (`collection_holds`) keeps what the public saw: title, hub handle
  and link count; the team never opens a held collection. Holding closes the reports it answers.
- **The held list**, newest first, 20 a page, as rows that open: Collection (Title, Hub, Collection
  ID, Size) and Hold (Status "Held by … Reason: …", then Reason details), with **Release** under them,
  with a reason.
- Outside the hub nobody can read, list, search, save or export it; references show a neutral
  unavailable entry. Its owner, and the managers and editors who were in the hub when it was held,
  keep their access and see the hold's reason; someone who joins later is outside it until the
  release ([tenancy and access](tenancy-and-access.md)). Nobody can open its read setting wider, add
  people or have invitations accepted while it is held.
- Releasing restores only what the current read setting, shares and account state allow. Holds and
  suspensions compose: releasing one never bypasses the other.

## Hubs

`/manage/hubs`, for managers and the admin (`hub-operations.ts`). The count ("7 hubs", "1 of 7" while
filtered), then the filter row: Search takes a hub's ID (bare or `hub-<id>`) or words in its name,
handle, or its owner's name or username; Status is All hubs, Public, Held or Closed (by the team). A
row opens in place (`/manage/hubs/<id>`, the filters kept in the address) with its facts: handle and earlier handles, owner and their state, managers and
editors, subscribers, public collections and how many are held, and open reports on the hub. Its
state is one Status row: Public, Hidden or deleted by its owner, or Held / Closed by whom and when
with the reason's short part (the rest under Reason details), as an account's.

- **Hold hub** and **Release hub** (managers and the admin), with a reason (`hub_holds`, one row a
  hub, its version the hub's). A held hub is out of sight for everyone outside it, takes no one new
  (invite, resend, accept, a collection's invitation), can't widen a read setting, reset a link or
  share; its people see the reason on the hub's page. Holding closes the hub's waiting reports.
- On a held hub the admin also **hands it over** to one of its managers or editors whose account is
  active (the old owner leaves the hub; with none, a popup says to close it instead), or **closes**
  it: deleted like a hub, out of sight for its owner too, purged with its content after 30 days unless
  the admin **reopens** it, still held.
- The ntumie. hub has no actions here; it moves only with the admin role. A moderator has no hub
  commands. Every hub action is audited with the hub's ID.

## Reports

A signed-in reader reports what anyone can read: a hub that is open, a collection that isn't
private (as the reader can read it), or a visible comment on one (`POST /api/v1/reports`), never the
ntumie. hub or its guides. The reasons are Spam or scam, Harmful or misleading link, Impersonation,
Harassment or hate, and Something else, with up to 500 characters. One waiting report per person on
the same thing (asking again says when it was sent), at most 20 a day. Whoever was reported is never
told who.

`/manage/reports`, for the whole team, groups reports by what was reported: the count ("3 reported
things"), the filter row (Search by title or reason, Kind, Status: Waiting or Done), then waiting
first and those done in the last 30 days under Done; an opened row keeps the filters in the address. Actions on a group, each with a reason and audited:

- a comment: **Hide comment** (it stays hidden from readers; its hub's people see it marked hidden by
  the Ntumie team and can't show it again) or **Dismiss**;
- a collection: **Hold** (while it is public and not held) or **Dismiss**;
- a hub: **Hold hub** (managers and the admin), **Dismiss**, **Pass to a manager** (a moderator) or
  **Pass to an admin** (a manager), who hands it over or closes it in Hubs.

Holding in Hubs or Holds closes the reports it answers, and a hub's row shows its open reports. Each
report keeps its outcome; telling the reporter waits for notifications as events.

## Audit log

The one log ([ADR-0024](../engineering-decisions/0024-one-audit-log.md)), read at
`/manage/audit` through `GET /api/v1/manage/audit`; who reads what is `team-audit.ts`.

| Reader | Team events (`operation`) | Sign-ins and security (`authentication`) |
| --- | --- | --- |
| Admin | All | Their own and the team's |
| Manager | Their own, and Accounts, Hubs, Holds, Reports and Team actions | Their own |
| Moderator | Their own, and Hubs, Holds and Reports actions | Their own |
| Anyone | The team's done actions on what is theirs, as **The Ntumie team** | Their own |

- **What is theirs**: holds and hub actions (hold, release, hand over, close, reopen) on every hub
  they own or manage, open or closed, and its collections; account actions (sign out, suspend, lift,
  deactivate, reactivate) on their own account. Successes only; a refused attempt or a look stays in
  the team's log. Such a row shows "The Ntumie team": who acted is never sent, nor found by search,
  and it carries no country. Those who run the hub see its collections' titles on them.
- A hub's own content events follow [the hub's Audit log](manage-workspace.md) (its owner and
  managers everything in it, an editor their own).
- **Reasons** are the team member's own words, at most 500 characters, kept on the hold or the
  account and on the audit row (`audit_logs.reason`); never written to the application's logs.
- **Country**: a team action keeps the two-letter country the network reports
  (`audit_logs.country`), never an address or device. The web server takes Cloudflare's
  `CF-IPCountry` only from a trusted proxy (unknown and Tor dropped) and passes it on; the API keeps
  it only when the web's signed form source verifies.
- Every read records `audit.read`. Rows hold immutable IDs with no cascading foreign keys, so they
  outlive what they name; usernames are joined at read time.
- **Kept**: team events (`operation`) two years (730 days), deleted by the API's maintenance in
  batches of 1,000 a minute; sign-ins and security events (`authentication`), the team's included,
  90 days; content events stay. Cleanup never lifts a suspension or a hold.

The feed's search: `q` matches the rows' displayed content (partial IDs too; every word must
match); `actor` (exact username or full UUID), `targetId`, `hub` (handle or UUID), `action`, `from`
and `to` combine with AND; reads are left out unless `include=reads`
([ADR-0072](../engineering-decisions/0072-audit-log-leaves-reads-out.md)). A missing explicit
identity resolves to the nil UUID, never to no filter. Cursors bind the reader, filters and a
snapshot cutoff. Rows carry full immutable IDs; current usernames are labels joined at read time,
and a shortened ID shown on screen is never accepted as an identity. An event keeps the hub it
happened in, so a rename or deletion never moves it.

## The 30-day deletion

An account stops by the person's **Leave Ntumie** (Settings; [sign-in](sign-in.md#leaving-ntumie))
or the admin's **Deactivate**; both set `inactive` and `deletion_scheduled_for` 30 days on
(`self_deactivated` tells them apart). Within the 30 days the person can sign in and cancel Leave;
only the admin reactivates a deactivated account.

The job (`deleteDueAccounts`, `operations/account-deletion.ts`) runs in the API's maintenance every
minute, 25 accounts a run, oldest first, each in its own authority transaction that locks the person
and checks again, so a reactivation or a cancelled Leave that won the race keeps them. In that
transaction:

1. their access goes: sessions, team role, and every invitation they sent or were sent (a hub's, a
   collection's, the team's) with its unsent email;
2. their account at the sign-in service is queued in `pending_removals` (only its subject);
3. the person is deleted, and with them what is theirs: profile, contact details, settings, sign-in
   records, hub roles, shares and saves, share history, import drafts, any hub they own (none
   remain but one already being deleted), and their comments: their replies go, a question others
   answered stays as a "[deleted]" placeholder (no longer hidden, if the team had hidden it), and
   the rest go;
4. an `account.deleted` row is written (actor the deployment, authority `account-maintenance`,
   before state `leaving` or `deactivated`).

What stays, without their name: collections they made in others' hubs, and links and sections they
added; reports keep no reporter; audit rows keep IDs only. Issued hub handles
stay reserved.

`retryRemovals` then calls `people/remove` for each queued subject (25 a run), deleting the row when
auth answers; auth answers the same for an account already gone, so a retry is safe. A failure waits
longer each time (2, 4, 8 minutes, up to a day) and is reported (`accounts.removal_retried`). Each
account is deleted in its own transaction: one that fails is reported (`accounts.deletion_failed`,
warn) and tried again next run, without stopping the others.
Without a sign-in service configured the queue waits. Until the removal is done, a sign-in with that
subject is refused (`sign_in_deleted`), so nobody comes back as a new, empty person.

## The admin

There is no admin address in configuration, no invitation at startup and no first sign-up as admin.
With no admin Ntumie serves normally: health stays 200, `GET /api/v1/status` says
`admin: "missing"` with `adminHint` "no admin: run bootstrap-admin EMAIL", every start logs
`admin.missing`, and `admin:status` prints the admin or the hint.

- `admin:bootstrap-admin EMAIL` (an interactive terminal only, the address typed again) invites that
  address to be the admin while there is none, audited (`admin.bootstrap_invited`, the terminal's
  `user@host` as authority). It creates no role; run again it sends a new invitation and the old
  link stops working; another address replaces it; once there is an admin it does nothing.
- `admin:transfer-admin EMAIL` (the same way) moves the role and the ntumie. hub to someone already
  on the team, active, whose sign-in is set up; someone new is invited to the team first. The old
  admin keeps their own hubs, stays a manager and is signed out everywhere; the invitations they sent
  stand; any admin invitation waiting is cancelled. Audited as `admin.transferred`. The role never
  moves in the interface. The admin can't leave Ntumie.

## The ntumie. hub and its official guides

The ntumie. hub (@ntumie) and its five public official guides, whose links point at Help topics,
go with the admin role: whoever is the admin owns the hub, on top of their own hubs, and the guides
are published by the hub, not the person (`apps/api/src/operations/official-hub.ts`, content in
`official-guides.ts`, fixed IDs). At startup (outside tests), and when the first admin accepts their
invitation, the API makes them if the hub's ID is missing, owned by the admin, in one transaction
under an advisory lock, so one replica creates them; when present nothing is touched, so edits made
live are never overwritten. A change to guides that already exist is a migration that rewrites a
text only where it is still the one first written, so an edit made since stays. With no admin yet they wait (`official_hub.ensured`, outcome
`no_admin`). If another hub holds the @ntumie handle or its reservation, the outcome is `conflict`
(warn) and nothing is created; a deleted official hub is not brought back. A failure logs
`official_hub.failed` and never stops the API. `ntumie` is a reserved handle and username. Nobody can
report the ntumie. hub, the team has no actions on it in Hubs, and its Transfer is refused: it moves
only with the role.

## Sharing analytics

The whole team reads service-wide aggregate counts (`/api/v1/share/analytics?scope=service`, audited
`sharing.analytics`) in Manage › Analytics: all-time totals with resource and destination breakdowns.
The admin can also read individual service-wide share metadata (`/api/v1/share?scope=service`): IDs,
creation dates and reported-open counts, never authored messages, creator context or content. See
[sharing](sharing.md).

## Enforcement

- Account availability is checked at `resolveSessionUser`, at the sign-in finish and by the
  collection policy before any grant; every list, reference and export path uses the same rule.
  Account lookup is an explicit cross-user metadata query, never an exception to hub scoping for
  content.
- Team actions run under the authority advisory lock with the actor's role and the target's state
  rechecked inside the transaction (`OperationsService.run`), in the shared lock order of
  [RELIABILITY.md](../RELIABILITY.md). A newly applied hold or suspension can't be escaped by a
  concurrent read-setting, reference or share change.
- An action and its audit row commit together; a failed audit write rolls the action back. UI
  actions never retry automatically.
- Public content that is held, or belongs to a suspended owner, is indistinguishable from missing
  (404), without the reason.

## Acceptance

The API's e2e suites cover it (`apps/api/test/`: `operations`, `team`, `team-invitations`,
`hub-operations`, `reports`, `team-audit`, `identity` and `account-deletion`), with
`team-policy.test.ts` for the rank table. Run `bun run verify`, then `bun run api:test:e2e` and
`bun run test:browser`, sequentially.
