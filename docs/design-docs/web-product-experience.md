# Web product experience

Status: public reading, passwordless sign-in, account settings, Save a link,
Editing in place, Manage access, Export, discussion and service operations are
implemented. Planned journeys are listed below;
[PRODUCT.md](../../PRODUCT.md#5-delivery) owns delivery status and order.
The [interface system](web-interface-system.md) owns components and interaction;
[DESIGN.md](../../DESIGN.md) owns visual tokens.

## People and purpose

A reader arrives through a shared link or Discover, understands a collection,
and opens a useful resource. An owner maintains their library and shares durable
references. A collaborator works on a specific collection without joining a hub.
The experience should feel like a dependable personal library: legible titles,
clear destinations and visible structure, with most space given to reading.
Never invent counts, covers, recommendations or social proof to fill a page.

People appear by username as plain text; a person has no page of their own.
Their optional hub has its own name, @handle and page; subscriptions are a later
slice. See
[people and hubs](people-and-hubs.md).

## Navigation and entry

One bar (`apps/web/src/components/bar.tsx`) runs across every page. Signed out it
shows the lowercase `ntumie.` wordmark (to `/`), Discover, then About on the
pages whose hero offers Start a collection (`/`, `/about`, `/start`) or, on every
other page, the same + as signed in (it starts a collection), then Sign in. Signed in it shows the app icon (to Your home,
`/home`), Discover, Save a link and the avatar-only account menu: Your hubs (choosing
one makes it current and opens Your home), Start a hub (`/hubs/new`, a single-task
page with no bar), Notifications, Your account (`/settings`), Manage for service
staff and Sign out, with Privacy, Terms and Help at its foot. A page adds its own part to the bar
through the parallel route slot `app/@bar`: a collection adds its title (opening
the side list as a drawer on tablets and phones), Discussion, its contributors and
Share; Help adds its section link.

The landing page (`/`) leads with “Good links belong together.”, Start a
collection (`/start`) and a link to a featured guide (or Discover), then a
labelled sample collection under “How to read a collection”, then “Guides worth
following” (ranked by completeness, then saves) with Discover more. About
(`/about`) explains what a guide is, offers Start a collection and Share Ntumie.
The public pages share one footer (Privacy, Terms, Help, Send feedback): Landing
and About always; Privacy, Terms and Help only signed out, when the account menu
holds those links.

| Surface | Route and data | Main action |
| --- | --- | --- |
| Landing | `/` | Start a collection; Discover in the bar |
| About | `/about` | Start a collection; Share Ntumie |
| Help | `/help`, `/help/<topic>`, `/help/<question>`, `/help/search?q=`; content in `apps/web/src/lib/help-topics.tsx` | Find an answer; Was this helpful? |
| Contact support | `/help/contact`; `POST /api/v1/support` | Send a message to support |
| Privacy, Terms | `/privacy`, `/terms` (drafts with points marked to confirm) | Read |
| Discover | `/discover`; `GET /api/v1/discover` | Open a collection |
| Hub | `/@handle` or `/h/<hubId>`; hub lookup and authorized collection list | Open a collection; Share |
| Collection | `/c/<id>`; collection, resources, outline and discussion APIs; view state in the address | Open a resource or referenced collection |
| Editing | `/c/<id>?mode=editing` (owner and contributors) | Change the collection in place |
| Capture | `/capture`, `/capture/<draftId>` | Save a link (also a panel over the page) |
| Start a collection | `/start` (signed out; signed in it is `/capture?new=1`) | Start a collection with a first link |
| Collection invitation | `/c/invite`, `/c/invite/continue` | Accept an invitation to a collection |
| Account | `/settings`, `/notifications` | Edit profile/hub; read invitation notices |
| Manage | `/manage` and its sections | Authorized account/moderation work |

The [Share popup](sharing.md) serves collections, hubs and the site. Controls
emit immutable subject addresses; only a link-only collection's own address
carries its key (`k`). Never attach it to an external URL or referenced
collection. A failed optional hub lookup must not hide an otherwise authorized
collection read.

### The reader

The reader (`/c/<id>`) reads the whole collection, in pages of 100 and at most 50
pages; a longer collection says that only its first 5,000 links are shown. How the
reader is looking at it lives in the address (`apps/web/src/lib/reader-view.ts`),
so every control works without JavaScript and a view can be shared: `view=compact`
(Detailed by default), `mode=editing` (Editing, for the owner and contributors), `tag=` (repeatable, at most ten, narrowing together),
`q=` (the words found), `find=1` (Find open), `tags=all` (all tags shown) and
`focus=1` (Focus). The server draws the chosen view. Sign-in returns keep these
keys with the collection's `k` and `via`. The side list comes from the outline API,
which carries the hub's collections the reader can see (each with its read
setting), the open collection's sections that hold a link and whether the reader
saved it.

The toolbar (`apps/web/src/components/reader-toolbar.tsx`) differs by who is
looking. A reader's holds the mode menu (Detailed, Compact), Save and Focus. A
keeper's (the owner and contributors) holds, at its left end, the owner's **Manage
access** and **Delete collection**, then the mode menu with **Editing** first,
**Export** (PDF, Word, Markdown; see [exports](exports.md)) and Focus. Manage access
and Delete collection are popups over the reader; see [sharing](sharing.md) and
[collections and resources](collections-and-resources.md).

**Editing** ([ADR-0076](../engineering-decisions/0076-editing-in-place.md),
`apps/web/src/components/collection-edit.tsx`) edits the collection in the reader:
the title and description, section titles and descriptions, a link's note and tags
each edit as their kind; the empty line at the end or the + beside a line adds a
link, section, description, note or tag, and "/" lists only the kinds that fit. A
handle drags a line or opens Move up, Move down and Remove; Alt+↑/↓ moves it. Every
change saves on its own with its version; a stale one makes the editor reload the
list and say so, and a failed save offers Retry. Empty sections show only here.
Editing needs JavaScript: without it the mode menu offers Compact and Detailed. A
collection started from Save a link opens in Editing with its dated name selected.

### Unified sign-in entry

Continue with email and Continue with Google share the saved sign-in destination.
Start a collection goes directly to email-code verification. After email entry, offer a registered passkey or an email
code without disclosing whether an account exists. Google may lead to inline
verification. If there is no account, show Create your account with the
email and two choices: Create account, or Already have an account? Sign in. The
latter cancels the pending Google association and returns to ordinary sign-in with
the destination intact, so the person can enter their email or choose Google again.
Creation uses Google's verified email and name; no extra inbox code. Never silently register someone who chose the wrong Google account.
Invitations keep their own email-code acceptance journey. See
[ADR-0039](../engineering-decisions/0039-google-sign-in-and-account-creation.md).

Google's verified email must equal the product account email on every sign-in,
including after linking. Mismatches roll back authentication and redirect to
Continue with email. Product copy speaks of creating an account or signing in;
linking is an internal implementation detail, not onboarding language.

## Discover and hubs

Discover shows the API's recency-ordered public collections. Collection rows include
title, up to two description lines, hub context and update time. Do not imply
ranking quality or popularity in that list.

Searching Discover keeps the query in the address (`/discover?q=&tag=`, `tab=hubs` for
every hub) and shows matching hubs, then collections by best match with the matched words
marked, a removable tag chip and Show more results; nothing found offers popular tags.
"Search this hub" (Ctrl K) opens a dialog over the reader, grouping collections, sections
and links; without JavaScript it is the page `/h/:id/search`. See
[ADR-0074](../engineering-decisions/0074-search-in-postgres.md).

Hub pages show the hub's picture, independent name, `@handle`, description,
collection saves and count, Subscribe (a fake door) and Share, then its public
collections as rows. Never substitute email for a missing name.
Everyone sees the same page of public collections, sorted by Last updated or
Name; people in the hub see it as visitors do, with Back to your hub.

**Your home** (`/home`) has a left list: with a current hub, the hub's page (as
visitors see it, Share only), Recent ("Pick up where you left off", up to 9
cards), then Shared with me (collections the person was added to in hubs they
have no role in), Saved, Communities (a fake door) and Manage; each list has Find
and the Last updated / Name sort. With no hub, the person's banner (Start a
collection), up to 3 cards to pick up and the same lists.

Desktop lists fit complete rows in the available frame with Previous/Next.
Mobile has explicit More collections; native cursor links work without
JavaScript. Hide pagination when everything fits. Empty Discover says “No
public collections yet.” A hub with none says “No public collections yet.”; to
the people in it, “Nothing here yet. The hub's first public collection shows
here.” with Start a collection.

## Collections and discussion

The reader is one sheet: hub context, title, text description, tags,
owner/update metadata, then ordered headings and resources, with the toolbar
described in [the reader](#the-reader). Viewers have Share and Add a comment as
their main actions. A session alone never proves permission; all writes remain
authorized by the backend.

External links show their server-resolved page title, falling back to a readable
address, then hostname, external-link glyph and tags. References use the readable
destination's title and immutable permalink; unreadable targets are neutral
unavailable entries. Headings group resources without creating access boundaries.
There are no title overrides, parent breadcrumbs, remote thumbnails or favicon
fetches. Preserve backend ordering and ordinary anchor/modified-click behavior.
Descriptions render as text with line breaks; do not inject API strings as HTML.
Resource titles turn blue on direct hover or keyboard focus, without underlines
or repeated chevrons. The reader loads the whole collection on the server
([the reader](#the-reader)); hub and Discover lists keep loading cursor pages.
Preview cards remain planned; see [collections and resources](collections-and-resources.md).

Discussion appears beside the reader on wide screens and after resources on
narrow screens. Posting, replies, editing/deleting one's own words, contributor
moderation and accepted answers follow the [discussion contract](discussion.md).
Signed-out readers can sign in and return to the open composer; a link reader who
wasn't added reads the discussion without a composer. Contributor badges describe capability, never access grants.

## Save a link

Save a link (`apps/web/src/components/save-link-panel.tsx`) saves one public
address; titles come from the pages. The bar's + opens it as a panel over the page
(an intercepting route; a phone gets a full-height sheet), and `/capture` renders
the same panel as a page. The link shows its preview; a page that can't be reached
offers "Save without a preview". **Collection** and **Section** fields each open a
step in the panel, never a list over it: search, New collection, You are here,
Last used and link counts; New section (an unnamed one is refused: "Name the new
section."), Above the sections, starting at the section last saved into. The destinations are every collection the person may
write, contributor shares included. A new collection has an audience pill (its
read setting, remembered for the next one) and no name field. "Add a note or tags"
opens the note (280) and tags (at most 8). Without JavaScript the same choices post
as radios and a select; the section posts with `sectionsFor`, so a collection
changed without JavaScript drops a stale section rather than failing. After saving,
the collection opens at the link with "Saved to <section> in <collection>"; a new
one opens in Editing with "Collection started. Name it, and say what it's for."
Before and after sign-in, each usable address receives a title/status check;
failed checks leave valid addresses saveable. `/capture/<draftId>` resumes a
30-minute encrypted HttpOnly draft. Up to three drafts coexist. URLs never enter
navigation strings or client storage. Backend transactions and retry receipts
prevent duplicate saves. Signed in, Start a collection is this panel with New
collection chosen.

When verification is needed, the form says “Verify your email to save this
link.” Ordinary verification submits the saved intent; invitation verification
never does. Save failure keeps both session and draft for a deliberate retry.
Signup creates the account; the first successful save creates the hub and its
first collection in one transaction. A failed save leaves no empty hub.

## Account and appearance

Settings has Profile, Hub, Notifications and On this device sections, plus Security at
`/settings/security`. Profile edits username and full name; email and
member-since are read-only. Hub
edits name, description and handle, and shows its immutable ID.
Handle has availability feedback and Save handle when eligible; a 30-day
cooldown shows a read-only value and the next eligible date. Retired handles are
never reusable. Shared UUID links survive renaming (ADR-0043). Usernames remain freely editable.
View your public hub sits beneath Handle. Autosave retains newer drafts and provides
Saving/Saved or retry feedback; a noscript Save changes button preserves native
editing. Handle availability is advisory; backend validation decides the write.
Missing hubs show a first-save action instead of empty required fields.
Only the selected section loads initially. Opening another section loads its
controls while retaining previous drafts. Timezone choices load when the picker
is focused; the saved selection is visible immediately.
A public hub never names its owner; authorization is unchanged.

External resources open in new tabs by default, keeping the collection available
while the reader explores another site. On this device offers **Open external
resources in the same tab**, off by default.
The preference belongs to this browser, not the account: desktop and mobile can
choose independently. A one-year cookie retains the opt-in across sign-out;
clearing browser data or turning it off restores new-tab behavior. Native links
honor it before hydration and without JavaScript, including paginated resources.
All Ntumie destinations stay same-tab, regardless of collection ownership or
whether an absolute Ntumie URL was stored as an ordinary link. External links
retain no-referrer behavior and new tabs receive no opener; new-tab links carry
an accessible hint. Browser modifier keys and menus retain their usual behavior.

Account access and deletion is linked from Profile. Signed-in users choose
email-confirmed deactivation or deletion. Signed-out visitors encounter recovery
only after proving their email during sign-in or Start a collection: self-deactivated
accounts see Reactivate account; eligible deletion schedules see Cancel deletion.
The backend selects one action. Cancellation leaves the account inactive, and
recovery requires fresh sign-in. See [email verification](email-verification.md).

The header avatar resolves through server-proxied Gravatar for an eligible
account's verified email, then our generated SVG. Settings has no picture preview
or upload field; a help question below the profile fields links to
`/help/profile-picture`. Help explains optional Gravatar setup and updates;
a missing image is never presented as proof that no provider account exists.
See [the avatar contract](identity-and-handles.md#profile-pictures).
Appearance lives in Settings → On this device, with Light (the default), Dark and
System choices saved in this browser and applied only with a valid session.
Signed-out visitors always see light. The header has no theme control.
The public footer is described [above](#navigation-and-entry); app pages have
none, and About holds site sharing. See
[ADR-0063](../engineering-decisions/0063-wordmark-and-account-appearance.md).
Readiness is API monitoring, with no client status page.

Notifications currently lists service invitations as expandable messages,
unread first. Opening it resets the badge; Clear all hides existing entries.
Invitation acceptance begins from the emailed link. Status pages and notices
point to that email; they never authorize acceptance themselves.

## Manage

The shared workspace at `/manage` shows Accounts, Access, Collections, Team,
Invitations, Analytics and Audit Log according to the viewer’s capabilities. It uses tables, filters and explicit row actions with required
reasons. It never grants private-content access or exposes private previews.
New invitation recipients consent before account creation; every recipient
verifies a fresh invitation-bound code before a role activates.

Sensitive actions require recent verification. **Confirm it's you** sends
nothing until requested, then resumes the waiting action once for its original
account and operation ID. The [verification contract](email-verification.md)
and [operator contract](service-operations.md) own the details. Owner and service controls share [Manage](manage-workspace.md). Collections and
Audit Log each use one permission-scoped projection; API permissions remain separate.

## Failures and acceptance

Missing, private and removed collections all say “This collection isn't
available. It may be private or no longer exist.” Offer Discover and, when
signed out, sign-in with the collection ID destination and supplied link
key preserved. Reveal no title, owner or existence information. Request access
awaits the owner approval workflow.

Show service failures where they interrupt the task, with retry or return.
Never expose dependency names, connection details or raw exceptions. Session
changes clear private rendered state; request failures retain safe drafts and
never trigger mutation retry loops. Backend authorization applies to every
request; hidden controls are not a security boundary.

Prove journeys with keyboard, narrow screens and JavaScript enabled. Native
fallbacks remain useful but JavaScript-free parity is not mandatory. Permalinks
survive handle/title changes. Removing a person, Reset link and a narrower read
setting remove access on revalidation; private responses never enter shared caches.
Browser verification and source checks are described in the
[verification runbook](../runbooks/verification.md); live provider and deployment
acceptance remain [release requirements](../runbooks/release.md).

## Planned journeys

| Journey | Contract |
| --- | --- |
| Subscriptions | People subscribe to hubs; personal home and updates |
| Home | A Subscriptions view beside the owner hub's My collections, Shared with me and Saved (implemented; an unavailable save shows only the title as last seen and the save date, with “Currently unavailable”, and revives when readable again) |
| Organizing items | Preview cards; Editing in place and notes are implemented |
| Sharing extensions | Access requests; read settings, Manage access, invitations by email and the Share popup are implemented |
| Manage extensions | Hub-wide comments, subscribers/blocking, reviewed import/export and richer access controls; collection management and audit are implemented |
| Bulk import | Reviewed drafts with per-row validation, folder destinations and deliberate partial commits |
| Downloads | Several collections at once from Manage (zipped); one collection's Export is implemented |
| Notifications | Broader inbox kinds and per-kind/per-hub preferences |
| Account email | Fixed; profile updates cannot change it. Controlled email change is backlog for a dedicated POST action (ADR-0041) |
| Account export | Whole-account export automation before deletion; verified deactivation, deletion and contextual recovery are implemented |

Focused designs own these details; planned routes must not appear as working
navigation before their complete journeys exist.
