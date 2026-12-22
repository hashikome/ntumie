# Manage

Status: shared workspace implemented at `/manage`.
Decision: [ADR-0079](../engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md) (one workspace; its hub sections act on the current hub).

One workspace serves hubs' owners, managers and editors and the Ntumie team
([service operations](service-operations.md)). Navigation shows the
union of their implemented capabilities. A hub has one owner; collection
contributors and viewers work from their collection, not an owner's Manage.
The API owns every permission, including direct requests to hidden sections.

Manage sections live in a left sidebar at desktop widths. Below 1024px they
use a native collapsible Manage menu. The global site header stays in place;
page headings and filters remain in the content area. Import’s New import and
Review subsections sit beneath Import in the sidebar.
Navigation is server-rendered and permission-scoped, including without JavaScript.

## Implemented sections

| Section | Audience and context |
| --- | --- |
| Accounts | The team's managers and admin: search by user ID, name, username, email or hub handle; a row opens in place with the person's hubs, how they sign in, devices, team role and state, and one row of actions ([service operations](service-operations.md#accounts)) |
| Overview | `/manage`, for the current hub's people: Subscribers, Views (the last 28 days, across its collections) and Saves; its latest collections, each with its views, saves and an Analytics link; the discussions waiting for an answer |
| Access | Those who run the current hub (owner, managers): everyone with access across its collections, by person (each collection with Reader / Contributor / Remove; managers and editors with their fixed hub role; invited addresses), and Shared by link (Copy link, Reset link, Turn off). For the whole hub, also **Subscribers** (newest first, with Remove and Block) and **Blocked** (with Unblock). `/manage/access/<collection>` filters it to one collection; Find a person narrows the list in the browser only. Changes go through the collection's own share and setting forms |
| Comments | Those who run the current hub: every discussion on its collections, newest first, with a collection select and All / Waiting / Answered / Hidden (counted across the hub); Hide or Show through the discussion's own moderation; a row opens its discussion |
| Collections | Those in the current hub: its collections, visibility and edit links |
| Hubs, Holds, Reports | The team's Service group: Hubs (managers and the admin), Holds and Reports (everyone on the team) ([service operations](service-operations.md)) |
| Import | Those who run the current hub: reviewed bookmarks/CSV/TXT imports into it, folder destinations, repairs and partial commits. A draft started through the API by someone with no hub waits on them, and its hub is made with its first committed collection (a hub is never empty) |
| People | Everyone in the current hub (editors read only, with Leave): its owner, managers and editors (those who run it also see inactive ones, marked "Inactive", to remove them), invitations waiting, and for the owner the Ownership card: Transfer to a manager of at least 7 days (the popup warns about the free plan when the hub has private collections), or the transfer waiting with Cancel transfer; the transfer's manager keeps no role menu meanwhile |
| Profile | Those who run the current hub: picture, name, description, handle (owner). The owner's Hide hub (or Hidden, with Show hub) and Delete hub (its handle typed; which answers on the hub's own page; then "Deleted on …" with Restore hub while it is the hub chosen in the switcher) |
| Team | The team's managers and admin: the team by role, Invite, Remove, the admin's role menu, and pending invitations with Resend and Revoke ([service operations](service-operations.md#team)) |
| Analytics | Those who run the current hub, after Comments: how its collections are read ([below](#analytics)). The team's pages add **The service** (`/manage/analytics/service`): all-time share requests and reported opens, by resource kind and destination, with Refresh; a team member who also runs a hub sees both as tabs |
| Audit log | The current hub's events (owner and managers: everyone's; editors: their own), each person's own sign-ins and security events, the team's events by role, and the team's actions on what is the reader's as "The Ntumie team" ([service operations](service-operations.md#audit-log)). Days as headings, one sentence a row that opens in place (what happened, what changed, who, when, the event ID). Search (actor, action, collection title in the hub, outcome, change), Kind, and When (All time, Today, Last 7 or 30 days, Custom days in the reader's time zone) |

Audit Log is one permission-scoped timeline with no context tabs, backed by one AuditLog model. Collections uses one viewer-scoped list with an ID/link search and backend-provided actions.
Audit Log shows actions and decisions only, with no switch for routine reads. It
shows captured changes/results instead of a mostly empty Access column; the
[bounded effects contract](../engineering-decisions/0021-bounded-audit-effects.md)
defines its limited coverage and treatment of older records.
Hub-only accounts see their own context automatically. Access contains no
service-wide email search or account suspension controls. Service
roles never grant access to someone else's private content. A team member with no hub
still has the team's pages; an ordinary hubless reader does not need Manage.

## Planned owner capabilities

| Section | What |
| --- | --- |
| Collection extensions | Bulk export and richer filtering; single-collection actions are implemented |
| Invitations | Send and track collection-access invitations; show the invited collection, viewer/contributor access, recipient and status; resend or revoke pending invitations |
| Export extensions | Several collections at once (one document each, zipped), optionally including referenced collections; API export exists, web downloads remain planned |
| Audit extensions | Richer item labels for the implemented hub audit ([attribution-and-activity.md](attribution-and-activity.md)); identity filters and current person usernames are implemented |

Every section uses the pattern of the implemented operations tables: minimal tables,
one filter row, row actions, and "Confirm it's you" for sensitive actions.
Import review uses the same bounded table pattern: counted status filters, Load
more, Select / Link / Tags / Section / Collection / Status / Edit columns and automatic folder-derived
placement. First-column checkboxes and row clicks expose counted actions for the
selection: import, retry, confirmed removal, or collection assignment for unfiled
links. Clear selection hides these actions. Refresh stays available as a button in
the same footer; whole-draft discard belongs on the imports list. Edit opens inputs in the same row, preserving the bulk workflow. Desktop tables scroll within the workspace; narrow/zoomed screens keep
controls reachable. Imported rows are partial-commit history.

## Invitations and people

Use the same invitation/list pattern as service operations: Invitations owns
sending and pending/expired/revoked history; Access shows accepted collaborators
and their current access. Reuse suitable presentation and delivery primitives,
while keeping the authorization contracts distinct. Team invitations grant a
role on the Ntumie team; owner invitations grant access to a specific collection
and its resources. Acceptance does not create hub membership or grant access to
other collections. The collection policy remains authoritative.

## Blocking someone from a hub

The hub's owner or a manager blocks an account from its subscriber row in Manage › Access;
**Blocked** lists blocked accounts to unblock. The block applies to the whole hub and ends the
account's subscription, its direct shares of the hub's collections, its invitations to them, and
the hub invitations the blocker could revoke (audited as revoked); a blocked account can't accept
the rest.
While blocked, the account cannot subscribe to the hub, comment in it, or be shared with or
invited into it, and each refusal is the one the action already gives, so blocking stays private
(the blocked person is not told). The hub's own people are removed, never blocked. Public and
link-only collections stay readable as before: a reading setting is for everyone it names.
Block and Unblock are audited (`hub.block`, `hub.unblock`, under Access); when someone in the hub
shares with or invites a blocked account, they are told it is blocked. Blocking from a comment's
menu, an access request or a collaborator row is not built.

## Analytics

`/manage/analytics` for the whole hub, `/manage/analytics/<collection>` for one of its
collections (the reader's toolbar links there for those who run the hub); owners and managers
only. A period of 7, 28 (the default) or 90 days, each tile compared with the period before:
**Views**, **Link clicks**, **Saves** and, for the whole hub, **New subscribers**. Pressing a tile
charts its count by day, with the numbers as a table. Then **Top collections** (or **This
collection**), **Where readers come from** (Discover, Shared links, Search, Your hub page, Other
sites, as shares of the period's views), **Links readers open most** and, for the whole hub,
**Subscribers** (now, gained and lost, net).

Counts only, never who ([ADR-0083](../engineering-decisions/0083-first-party-reading-counts.md)):
a view is one beacon from a collection page shown to a reader, a click one opened external link;
the hub's own people and the collection's contributors are not counted, link-key readers are.
Saves are readers' saves (the hub's people and the collection's contributors left out); a count of saves from 1 to 4 reads "fewer
than 5", here, on Overview, in Collections and in What's new, and its change is then not shown.
Views, clicks and subscribers are exact. Days are UTC dates; rows are kept 180 days.

## Routes

`/manage` opens the current hub's pages for its people; with no hub, a moderator opens Holds and
the team's managers and admin Hubs. The team's sections are
`/manage/{hubs,holds,reports,team,accounts,analytics/service,audit}`; the service's Analytics
reads `/api/v1/share/analytics?scope=service`, and empty activity shows zero totals. A hub's
Analytics reads `/api/v1/hubs/:hubId/analytics?period&collection`. Audit Log uses
`/api/v1/manage/audit` with one set of filters and one chronological cursor. Owner reads derive scope server-side through the current session.
Service APIs stay under `/api/v1/operations/*`; the hub's pages read
`/api/v1/hubs/:hubId/manage/{overview,collections,comments,access,subscribers,blocked}`, each checking the
reader's role in the named hub, and collection reads use the existing hub policy.
Future owner invitations will share the Invitations section with explicit
context, without conflating team roles and collection access.


## Collection actions

Share is the collection's own [Share popup](sharing.md), in the reader's bar, so
the Share action opens the collection. Its owner's access controls (people,
invitations, the read setting, the link) are the reader toolbar's Manage access
popup, and Delete collection is in the same toolbar
(`apps/web/src/lib/collection-action-path.ts` maps each action to its place).

Collections lists Collection, Hub, Visibility, Status and Updated without
context tabs or an Action column. Clicking a row opens its action dialog; the
plain-text collection name is a keyboard-accessible button, disabled until the
dialog is ready. Clicking the ID only copies it. The first enabled click opens
the popup without expanding the table row. The dialog
uses the site's canvas, typography, blue links and separated header/footer, with
Escape/Close returning focus to the collection name. Native disclosure links are available only
without JavaScript. Choosing a permitted action closes the popup immediately and
navigates directly to its destination, including when the destination loads slowly.
Actions follow the API's `availableActions`: anyone who can read gets Open and
Share; the owner and contributors get **Edit** (`/c/<id>?mode=editing`) and **Add a
link** (`/capture?collection=<id>`); the owner gets **Delete**, which opens the
collection, whose toolbar has the Delete collection popup. The team holds public collections from
Holds, never from here ([service operations](service-operations.md#holds)).

Collection pagination preserves PostgreSQL creation-time precision by anchoring
the next page to a currently authorized row. If that row is deleted or becomes
inaccessible, the API returns `invalid_cursor` and the list offers Reload list.
It never silently skips the rest of a timestamp boundary.

## Account navigation

Clicking an account row opens its detail page. The plain-text name is a native form button for
keyboard and JavaScript-free navigation, with no anchor or link styling; ID copying does not navigate. No Select
or Action column is needed. Detail shows the permitted action buttons at the
bottom, followed by the selected operation's consequence/reason form, without a
chooser dialog. Member since and Last login use viewer-local timestamps to seconds; Sessions is a count.

Account detail places the username beneath the name as plain text; its
metadata rows begin User ID, Email, Hub, followed by the existing profile facts.

Account detail uses compact metadata spacing and links the hub name to `/h/{hubId}` without displaying its handle or ID. Longer profiles and session lists retain normal page scrolling.


Audit Log places Apply filters on a left-aligned row below the search/action/date
fields. It uses the standard secondary button, matching Search. Clear filters
appears beside it only when filters are applied and returns to the default log.
Additional optional filters go above the buttons; a personal-only option is
deferred.


### Import workspace views

Import has two permanent subsections: **New import** for uploading a file and **Review**
for all unfinished imports, including those still processing. Opening a draft keeps
Review active; selecting Review returns to the list without discarding work.
The former `?tab=drafts` address redirects to `?tab=review`.
The draft list owns whole-draft discard; New import links there when all three
slots are occupied. Upload file opens the file picker and displays the selected
filename; native file input remains available without JavaScript. File-preparation
instructions live in Help at `/help/imports`, linked from New import.
There is no completed-history tab while drafts remain temporary working state.

Navigation sections with children use native expand/collapse controls; expanding
Import never navigates. New import and Review are the navigation links. Sections
without children remain direct links. The current section starts expanded.
