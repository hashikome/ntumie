# Product
<!-- impeccable:product-schema 1 -->

This is the canonical product definition (PRD), written to be understood
without the conversations behind it. Where this document and older material
conflict, this document wins on what the product is and must do;
`ARCHITECTURE.md` and `docs/design-docs/` say how it is built, `DESIGN.md` how
it looks, and `docs/engineering-decisions/` records the settled foundations.

It opens with the product context design tools read (Impeccable's product schema),
then the requirements, numbered so other documents can link to them.

## Platform

web

Design register: product.

## Users

A reader arrives through a link or discovers recently updated collections,
understands what a collection covers, then opens a useful resource. An owner
returns to their hub to save links one at a time, in the middle of other
work, and to share one durable address. Managers and editors help run a hub. A contributor reads or edits one
specific collection; they never join a hub.

### Everyday Owner

Anyone with a hub, or several (the author is user zero). Collects resources on topics they
care about, usually one link at a time in the middle of other work, often on a
laptop.

Needs:

- Save a link quickly into the right collection.
- Organize collections into guides and keep them current.
- Share the good ones, or make them public; manage who has access.
- Find again what they saved, shared with them, or followed.

### Manager And Editor

People the owner invited into a hub by email. A manager runs it with the owner; an
editor makes and edits its collections. What each may do is in §2, Roles.

### Contributor

Someone granted Can contribute on one collection (`contributor` in the
API). They act as a person;
collaboration requires no hub membership or hub of their own.

Needs:

- Add, organize, annotate and remove items in that collection.
- Moderate its discussion.
- See nothing else of the owner's hub.

### Reader

Opens a collection someone sent, shared or made public — with or without an
account — and discovers more through Discover and hubs they subscribe to.

Needs:

- Understand what a collection covers and open the right resource.
- Ask questions and get answers in the discussion.
- Subscribe to hubs, save collections, and find them again later.

### Professional Curator

People for whom links are the work: educators and researchers managing a
digital library of links; people running a link-heavy learning program or a
community whose members get a guide of the best resources (today, a Google Doc
sent to every new member); the person who keeps a community group supplied
with links; people gathering resources from the open web at scale (scraping,
crawling, research datasets).

Needs (planned, through a Curator account, beyond Analytics, which every hub has):

- Give members-only access to their best collections.
- Bring in and keep large libraries healthy: bulk work at scale, dead-link
  alerts, AI curation.
- Integrate through the API, with rate limits that fit their work.

### The Ntumie Team

Separately invited people who keep the service running: one admin (set at the server), managers and
moderators, each acting only on people below their own role. They work reports, hold public
collections and hubs, act on accounts and run the team, each action with a reason in the Audit log.
They never see private content.

## Product Purpose

Ntumie turns the links people collect into **collections**: ordered,
shareable guides with one stable address. A collection can be read by anyone it
is shared with, made public for anyone to discover, followed, discussed, and
downloaded as a document.

```txt
Hub (one per person) → Collections → Items (links, sections, references)
```

The problem it solves: useful links end up scattered across bookmarks, notes
and chat history. Bookmarks are private, unordered and go stale; sending links
one by one loses their order and context, and every update means sending them
again. Instead, a person keeps one living collection and shares its address;
when the collection improves, everyone who has the address sees the
improvement.

Ntumie supports free public curation and paid convenience:

- Everyone can create unlimited public and link-only collections, share them,
  invite contributors, and import bookmarks/CSV for free.
- Private collections (Only people with access) are premium. AI curation and
  DOCX import are paid convenience features (§1.13). Recipients do not need a
  paid plan.

The product grew from its author's own need to organize and share useful
resources. It was formerly called LinkHub. Nothing is deployed yet (§5).

**Goals:**

- Saving a link takes seconds and as few inputs as possible.
- A set of links becomes an ordered guide, with sections and references to
  other collections, without becoming a document editor.
- Sharing is one stable address, with access controlled per collection, the way
  Google Drive shares a file.
- What is shared stays current: readers always see the latest version.
- The best collections can be made public, discovered, followed, discussed and
  kept.
- Collections can leave the product as Word, Markdown or PDF documents.

### Guides North Star

**Collections as guides, references embedded once.** A collection is more than
a list: it has order, sections, context (notes, discussion) and references to
other collections, so it reads like a guide someone maintains. Every feature
should make a collection more useful to follow, or easier to keep current.

Public-facing copy leads with people's curation: selecting useful resources,
putting them in order, giving them context and keeping them current for a reader.
Fast saving is an entry action. The unit of value is a collection someone can
learn from, work with or share, whether its resources are articles, videos,
tools, references or other collections.

### Success Measures

Proposed signals, not targets; there is no usage data yet, and none is
invented here.

- A first link is saved in the first visit.
- People return to collections shared with them (returning readers).
- Collections get shared, made public and followed.
- Owners keep collections current (items added or changed after the first
  week).
- Professional curators would pay for the Curator account (validated with a
  few hand-picked curators before self-serve).

## Positioning

The defining value is the maintained collection and the context between its
resources: why they were selected, how they relate and where a reader can begin.
A reader can discover or receive a guide, explore its destinations and return to
the same collection as its owner and contributors improve it. Private and
selectively shared collections remain part of this direction.

The existing GoodLinks product helped clarify this positioning, including the
overlap in organizing and sharing links. The comparison, decision questions and limits are recorded in
[product positioning](docs/design-docs/product-positioning.md) and
[ADR-0058](docs/engineering-decisions/0058-curated-guides-positioning.md).

**Anti-references:**

- Bookmark dumps: unordered, untitled lists that go stale.
- Invented engagement: counts, decorative covers, recommendations or social
  proof that the data doesn't support.
- Document or course builders with rich editors and uploaded media.
- Cramped, compact forms that save space by dropping labels or crowding fields.
- Team workspaces and organization switchers.

## Operating Context

Typical scene: someone opens a colleague's collection on a phone beside a
bright window, scans several links, then continues on a laptop.

## Capabilities and Constraints

### Free Public Curation, Paid Convenience

New collections default to Public, with Anyone with the link and Only people
with access as the other choices. Public and link-only collections, their
sharing and contributor invitations are free and unlimited. Bookmarks and CSV
imports are free. Only people with access needs the premium plan (`users.plan`,
free by default; no plans are sold yet): a free account choosing it gets an
Upgrade fake door that records the interest (ADR-0078). AI curator and DOCX import
(including Google Docs exported as DOCX) are paid features.

See
[ADR-0028](docs/engineering-decisions/0028-free-public-curation-paid-private-sharing.md),
[ADR-0075](docs/engineering-decisions/0075-three-read-settings-and-derived-link-keys.md),
[ADR-0078](docs/engineering-decisions/0078-private-collections-are-premium.md)
and [monetization](docs/design-docs/monetization.md). Prices remain open. Billing
is not implemented; nothing ever makes a private collection public on its own.

### Open Product Decisions

- **Prices and plans:** prices, billing cadence, any limits per paid tier,
  AI/DOCX budgets, monitoring cadence/allowances, final paid-plan naming and provider selection.
- **Lifecycle:** grant suspension/revocation, grace periods and over-limit
  behavior on downgrade, plus failed/partial-job charging.
  Free/paid boundaries and public creation defaults are settled by ADR-0028;
  track delivery in the [curation backlog](docs/backlog/curation-and-paid-services.md).

Decisions already made live in their module in Scope (§1), in the design docs,
and in `docs/engineering-decisions/`.

## Brand Commitments

Calm, legible and trustworthy — a dependable personal library. The selected
product name is **Ntumie**, and the slogan is
**“Good links belong together.”** The registered domain is `ntumie.link` (owner-confirmed 12 October 2026). The repository
uses `ntumie`; workspace packages use `@ntumie/*`.

The selected name is **Ntumie**, drawn from the everyday Swahili request
“ntumie link.” Write **Ntumie** wherever the product is named in prose, titles,
labels, emails and messages; the lowercase `ntumie.` is only the wordmark (the
logo text, brand mark and icon). Use `ntumie.link` as the chosen product domain; reserving the `.com` is
not part of the decision. The repository and application now use the selected name.
See [ADR-0059](docs/engineering-decisions/0059-ntumie-product-name.md). Keep
**“Good links belong together.”** as the slogan.

## Evidence on Hand

- Nothing is deployed and there are no users or usage data yet; the success
  measures above are proposed signals, and nothing here is invented (§5).
- The whole-product prototype is `prototypes/ntumie/`, with the redesign
  directions in `prototypes/ntumie-redesign/` (git-ignored); what it settled is
  recorded in `DESIGN.md`, the ADRs and the
  [cobalt redesign plan](docs/exec-plans/active/implement-cobalt-redesign.md).

## Product Principles

1. Reading earns the most space; titles and destinations are always clear.
2. People type only what they must; the product resolves the rest.
3. UX over compactness: show fewer items rather than crowd a layout.
4. Copy scans at a glance: short paragraphs, emphasis in bold, the reason
   before the action.
5. Prioritize smooth, responsive interaction. JavaScript powers the supported web
   experience; native fallbacks must not compromise UX. The backend owns permissions.

## Accessibility & Inclusion

- WCAG 2.2 AA: keyboard operation, focus visible for keyboard users, reduced
  motion, zoom and reflow, non-color status cues, verified contrast in light
  and dark themes.
- Readable on a phone in daylight and a laptop in the evening (Light, Dark,
  System).
- Labels stay visible; user content wraps rather than overflowing.

## 1. Scope

Status per module: **Built** (web and API), **API only** (built and tested in
the API, no web screens yet), or **Planned**.

### 1.1 Saving Links

Purpose: get a link into the right collection in seconds. Status: Built.
A new collection is Public unless the person chooses Anyone with the link or
Only people with access; a collection an import makes starts as described in
§1.2. Existing collections keep their read setting.

- **Start a collection (signed out):** the home page's main action. The visitor
  names one idea (a blank name falls back to the dated default), pastes one first
  link with an optional note, and chooses who can see it (Public by default),
  then signs in or creates an account — it is sign in plus start the collection.
  The draft waits while they sign in; finishing creates the collection, with the hub on the spot when
  there is none yet ("<First>'s collections", ADR-0079). Starting always creates
  a new collection, for new and existing accounts alike, and lands in it with
  what to do next. Existing accounts are never turned away; saving is atomic and
  safe to retry; no profile, title or handle setup comes first. Ordinary
  **Sign in** never silently creates an account.
- **Start a collection (signed in)** is Save a link with **New collection**
  chosen.
- **Save a link (signed in):** the bar's **+** opens a panel over the page (a
  full-height sheet on phones), and `/capture` is the same panel as a page. One
  link per save; more is bulk work (**Bulk import links**, §1.2). The link shows
  the page's title and site once found; non-addresses, private or example
  addresses and domains that don't exist are refused before saving, and a page
  that can't be reached can still be saved without a preview. **Collection** and
  **Section** fields each open a step in the panel: search, **New collection**,
  the collection the person is on ("You are here"), the last used, and link
  counts; a section, **New section** (named there; an unnamed one is refused
  with "Name the new section.") or **Above the sections**, starting at the
  section last saved into. Destinations are every collection the person may
  write, contributor shares included. A note (280) and tags (at most 8) are
  added only when asked for. A new collection has an audience pill and no name
  field: it gets a dated name that never repeats ("Saved links, 13 Dec"), the
  read setting is remembered for the next new collection, and it opens in
  Editing with its name selected (§1.3). After saving, the collection opens at
  the link with "Saved to <section> in <collection>". Existing destinations keep
  their read setting.
- Both Start a collection and Save a link resolve the page title and validate the
  public address before saving. This is a lightweight title/status check;
  richer previews belong on collection items (§1.4), not in the add-link form.
- Saved links must open for everyone they're shared with: localhost, loopback
  and IP addresses, local/internal names and names reserved for examples and
  testing (`example.com`, `.test`, `.invalid`, …) are refused.
- Addresses are canonical (lowercase scheme and host, normalized path, sorted
  query, tracking parameters such as `utm_*`, `fbclid`, `gclid` removed), so the
  same link is one item per collection.
- **Add to my collection** *(planned)*: from a link's details, Save a link opens
  with the address filled in — a quick save into one of your collections.
- The browser extension *(planned)* saves the current tab into a chosen
  collection.

### 1.2 Bulk Import

Purpose: bring an existing library in, reviewed before it lands — Save a link
at scale. Status: Built; design: `docs/design-docs/bulk-import.md`,
[ADR-0084](docs/engineering-decisions/0084-imports-match-collections-review-once-and-undo.md).

- For those who run a hub, its owner and managers: an import fills the hub it was started
  in, in Manage › Tools › Import. Editors and contributors have no Import, and someone
  with no hub has nothing to import into.
- Sources: a browser's bookmarks file (Chrome, Edge, Firefox, Safari) and a CSV with
  Export's eight columns (`collection, collection description, section, section
  description, url, title, tags, note`), matched by name; only `url` is required, unknown
  columns are ignored and tags are separated by `;` or `|`. Start offers the CSV template.
  A file Export wrote imports back whole.
- Two levels: a folder (or the `collection` column) is a collection, its subfolder (or
  `section`) a section; deeper folders fold into their section and are named. Browser
  wrappers ("Bookmarks bar", "Other bookmarks") are stripped. A section the file lists
  with no links is made too.
- A folder goes into the hub's collection whose title matches it (exactly first, else when
  every word of the folder starts a word of the title, plurals allowed); otherwise it
  becomes a new collection named after it. A new collection starts as Only people with
  access when the hub's owner has the paid plan, Anyone with the link otherwise, and is
  never listed until the person chooses; Done says which.
- **Start** → **What we found** (each folder and where it goes) → **Review** (Ready and
  Needs attention: already saved, repeated in the file, a page that couldn't be reached, no
  collection; per selection change the collection or section, use the file's title, Retry,
  or Leave out) → **Import** (the worker adds the links in batches) → **Done** (where the
  links went, and **Undo import**). Titles come from the pages unless the person chooses
  the file's title. Nothing is added until Import.
- **Undo import** takes this import's links back out, even if edited since, then the
  sections and collections it made if nothing else uses them (a hub's only collection, or
  one announced, shared, saved, discussed or linked to, stays, emptied). It lasts until the
  import expires or the person starts the next one.
- Limits: 5,000 rows (links and empty sections) and 10 MB a file, 3 unfinished imports at
  a time, the day's page lookups, and 30 days after an import's last change.
- File-format guidance lives in Help (`/help`).

### 1.3 Collections And Guides

Purpose: read and keep a collection current as a guide. Status: reading,
Editing and attribution Built.

- A collection page shows its title, description, tags, owner and last update,
  then its items in order. Missing titles are resolved when it is opened.
- Resource titles turn blue on hover or keyboard focus, without underlines or
  repeated chevrons. The reader shows the whole collection (up to 5,000 links,
  and says so when it is longer). Its view — Detailed or Compact, the tags that
  narrow it, Find and Focus — lives in the address, so a view can be shared and
  works without JavaScript.
- The bar shows the collection's title, Discussion, its contributors and
  **Share**; a reader's toolbar holds the mode menu (Detailed, Compact), Save and
  Focus; a keeper's holds **Manage access** (those who run the hub) and
  **Delete collection** (they, or the editor who made it), then the mode menu with **Editing** first, and Focus. The viewer’s
  main actions are Share and commenting.
- **Editing** (ADR-0076) changes the collection in place, for the hub's people and the collection's
  contributors: the title ("Name this collection") and description, section
  titles and descriptions (500), a link's note ("Why it's here", 280) and its
  tags (at most 8). The empty line at the end, or the + beside any line, adds a
  link (pasted; its title comes from the page), a section, a section
  description, a note or a tag; "/" lists only the kinds that fit there. A
  handle drags a line, or opens Move up, Move down and Remove; Alt+↑/↓ moves it;
  a link moves with its note and a section with its links. Every change saves on
  its own, and a failed save says so with Retry. A collection started from Save a
  link opens in Editing with its dated name selected. Editing needs JavaScript;
  without it the mode menu offers Compact and Detailed. Editors and contributors change the title and description; the read setting and people are
  for those who run the hub.
- The header shows up to three collection-tag chips, ranked by the number of items
  using each tag (highest first, alphabetical ties), then **+N tags** for the remaining
  stored tags; empty collections show no tags.
- **Sections**: a new section starts after the chosen line and takes the lines
  after it, or goes at the end. A section may be empty while it is being built:
  Editing marks it, and readers see it once it holds a link. Removing a section
  keeps its links, which join the section above.
- Edits and moves use version checks; a stale edit is rejected and the editor
  reloads the collection and says so, never silently overwriting.
- **Attribution** (ADR-0015): like commits and contributors on
  GitHub, every change is recorded as "who did what to which item". The
  collection's bar lists the people who can edit it, by role; those who run the hub read the
  record in Manage's audit log, and an editor their own part of it.

### 1.4 Link Previews And Notes

Purpose: tell similar links apart and give them context, without leaving the
collection. Status: link metadata Built (the worker looks it up; the reader
shows titles, sites and, in Detailed, descriptions); notes Built (written in
Editing, shown under the link); preview cards Planned.

- **Link metadata:** each link stores its title, description and site name,
  looked up in the background. Text only: no images or icons are fetched or
  stored, so viewing a collection never contacts the linked sites.
- **Preview card:** hovering a link (or focusing it; on phones, a details
  button) shows the title, domain, site name and the page's description — what
  the resource is about, like a link card in Google Docs.
- **Note:** up to 280 characters of context a contributor writes about a link in
  Editing — why it's here, what to look for. Readers see it in full under the
  link; whether part of it shows on the card is decided once the card is built.

- **Add to my collection (planned):** the source collection owner controls whether
  people may copy its links through this action. Read access alone is insufficient.
  Every permitted copy displays credit linking to its source collection in the
  destination's item list. Credit never overrides the owner's refusal. See
  [ADR-0019](docs/engineering-decisions/0019-copy-permission-and-source-credit.md).

### 1.5 Sharing And Access

Purpose: give exactly the right people access to one collection. Status:
Built; access requests Planned. Decisions:
[ADR-0075](docs/engineering-decisions/0075-three-read-settings-and-derived-link-keys.md),
[ADR-0028](docs/engineering-decisions/0028-free-public-curation-paid-private-sharing.md).

- **One read setting, three values**, chosen when a collection starts and
  changed in **Manage access › General access** (with Undo): **Public** (on
  Discover and the hub, readable by anyone), **Anyone with the link** (anyone
  with its address `/c/<id>?k=<key>`; never listed) and **Only people with
  access** (the hub's people and those added). The link's key is derived from a
  per-collection nonce, never stored; **Reset link** makes a new one and the old
  address stops working at once. Changing the setting keeps the key, so Undo
  restores the same link. Like every grant, the setting applies only to that
  collection; referenced collections need their own.
- **Manage access** (those who run the hub, from the keeper's toolbar) is one popup: **Add
  people by email** as Can view (default) or Can contribute, with an optional
  message; **People with access**, the hub's people with their
  fixed roles and then those added, each with a role to change or **Remove**;
  **General access**; and **Copy link**. An address with an active account is
  added at once; any other gets an invitation, valid 7 days, accepted by that
  address's verified session through the emailed link (`/c/invite`), including
  after signing up. Both get an email. Removing someone also deletes their
  pending invitation, and cancels its email if it hasn't gone yet; a role
  change replaces an unsent invitation email with one naming the new role. Each
  account sends at most 10 sharing emails (new people, invitations, role
  changes) per UTC day. A signed-out invitee signs in and returns to the
  invitation (`/c/invite/continue`).
- **Private is premium** ([ADR-0078](docs/engineering-decisions/0078-private-collections-are-premium.md)). The hub owner's plan decides. In a free owner's hub, choosing
  Only people with access gets **Upgrade**, a fake door that records the
  interest; the API refuses it (`premium_required`). Premium private collections
  have no people limit. An existing private collection there stays
  private and is **read-only**: its people keep reading and commenting, nobody
  edits its content or adds people (`collection_read_only`), and accepting an
  open invitation is refused (the invitation is kept). Those who run the hub may still
  delete it, remove people, change roles, or make it public or link-only, which
  unlocks it; keepers keep Export and comment moderation. They see a
  read-only note with Upgrade, and Manage access shows that line instead of the
  invite field. Nothing ever makes a private collection public or deletes it
  because of a plan.
- **Link readers** read and save a link-only collection but don't comment, and
  opening a link never adds anyone: **Shared with me** lists only collections the
  person was added to. A direct share is the only collaboration mechanism.
- A collection on hold can be made private but not opened wider, and takes no
  new people.
- **Request access** *(planned)*: signed-in people who can't open a collection
  can ask for Can view or Can contribute; those who run the hub answer in Manage › Access. The
  request always reads "sent", so it never reveals whether a private
  collection exists.
- **Delete:** those who run the hub, and the editor who made it, delete a collection from its
  toolbar (Delete collection), after a preview of the same-hub references to it, which go with it; their
  sections' headings stay. Other collections and ordinary URLs remain; a changed
  impact requires fresh confirmation (ADR-0047). A hub's last collection goes
  only with the hub (Delete both, the owner's). Collections are never transferred ([ADR-0077](docs/engineering-decisions/0077-collections-stay-in-their-hub-and-comments-are-always-on.md)).

### 1.6 Discover, Subscriptions And Your Home

Purpose: find good collections and come back to them. Status: Built
(`docs/design-docs/hub-home-and-following.md`).

- **Discover** lists public collections with a row of topics and an Order (Newest,
  Popular this month), **For you** (public collections sharing tags with the ones a
  person saved, each saying which save led there), and hubs ordered by subscribers or age; collection cards have Save. Its
  search sits in the bar with suggestions as you type, and matches collections by their
  title, description, tags and the titles of the links inside, saying why each matched:
  up to 3 matching hubs first (See all hubs), then collections by best match
  ([ADR-0074](docs/engineering-decisions/0074-search-in-postgres.md)). Rankings count
  readers' saves only. No date-range filter.
- **Search this hub** (Ctrl K in the reader) finds the collections, sections
  and links the viewer can read in that hub.
- **Public hub page:** the hub's name, handle, description, subscribers, **Subscribe**, the
  planned **Join community** action, and public collections. One Share popup serves hubs,
  collections and the site, with site sharing on the About Ntumie page. Collection saves count
  readers saving curated collections to return to; individual resource copies are a separate
  action and do not contribute to them.
- **Subscribe** to a hub (its page and Discover's hub cards; signed out, sign in first): its
  new public collections reach your Subscriptions and you are told when it first publishes one;
  the bell mutes its notices. Not for the hub's own people or a blocked account; joining a hub
  ends a subscription to it.
- **Join community** *(accepted direction; not implemented)*: owners invite people
  by email; a hub can contain distinct, goal-specific communities. Join requests
  require owner approval and an invitation. Accepted
  members can view all collections shared with that community. They gain no
  editing rights; collection contributor invitations remain separate. Membership
  is not an open subscription. Existing subscription behavior remains until a
  dedicated migration; followers are never silently granted community access.
  Communities are planned for paid Curator owners; invited members need no paid
  plan. Membership in one community grants nothing in another. The reusable intake
  service is planned to handle applications, team review, and client follow-up,
  with Ntumie as its first integration; Ntumie retains invitations and access.
  Direct invitations need no form. See
  [ADR-0050](docs/engineering-decisions/0050-community-entities-and-intake-integration.md)
  and the [integration backlog](docs/backlog/curation-and-paid-services.md#community-access-and-intake-integration-task).
- **Save** any collection you can read, like saving a document in Google
  Drive; link readers can save too, and a save made through a link stays open
  only while that link works. When you can no longer read a saved collection
  it stays in Saved as "Currently unavailable", showing only its title as you
  last saw it and when you saved it (no live title, setting or activity); it
  can be removed, and it comes back when you can read it again.
- **Your home:** Google-Drive style — the current hub's page, **Recent**, **What's new** (up to
  six things to act on: questions waiting, new subscribers, new from your subscriptions, saves
  this week), **Shared with me**, **Saved**, **Subscriptions**, and Communities as a fake door.
  Without a hub, What's new is a card beside what to pick up.

### 1.7 Discussion

Purpose: questions and answers next to the resources. Status: Built.

- Every collection can carry a discussion: questions or notes with one level of
  replies, readable by anyone who can read the collection.
- A question can name the section it is about and attach one item (from that
  item's Discuss action); replies inherit their question's. Comments are up to
  2,000 characters. *(API built in the cobalt redesign M2; web in M4.)*
- Anyone signed in who can read it can comment and reply, so help never waits
  on the contributors; signed-out readers are invited to sign in. A link reader
  who wasn't added reads the discussion but doesn't write in it.
- Replies from people who keep the collection carry their role: **Owner**, **Manager**,
  **Editor** or **Contributor**. Any of them, or the question's author, can mark one reply per
  question as the answer (shown first); they also hide comments (still visible to them). Each question shows up to
  100 replies, with **More replies**.
- Those who run the hub can pin one question to the top of the discussion; pinning another
  replaces it.
- An author's name links to the oldest hub they own that the reader can see; otherwise it
  is plain text.
- Authors edit or delete their own comments; a question with replies keeps a
  placeholder.
- A collection on hold takes no new comments. Comments never grant access to anything.

### 1.8 Notifications

Purpose: one inbox for everything that concerns you. Status: Built
(`docs/design-docs/notifications.md`, ADR-0082).

- Kinds, scoped by role: questions and replies, shares, new from hubs you subscribe to, new
  subscribers and imports for those who run a hub, and always: what the Ntumie team did to what
  is yours (with its reason), a hub you help run hidden or deleted, and what came of your report.
- A notice shows only what its reader may still see; outcomes stay. Kept 90 days.
- **Settings › Notifications**: a switch per group and per subscribed hub (the bell); the
  always-on group has none.
- Notifications are in-app. Email is kept for invitations and Support messages.

### 1.9 Manage

Purpose: one workspace (`/manage`, ADR-0079) for hub owners, managers, editors and the Ntumie team,
with sections and actions determined by their capabilities. The shared shell,
the hub's pages and service controls (§1.12) are built.
See `docs/design-docs/manage-workspace.md` for implemented and planned sections.
Accounts is service-wide; the hub's pages are those of the person's role in the hub they are in.
Hubs, collections and the site share through one Share popup (WhatsApp, X, LinkedIn, Email, and the link with Copy; a phone's own share sheet on phones) with durable ID addresses. A collection's access controls are the reader toolbar's **Manage access** popup (§1.5). A shared API resolves addresses/access and creates entries with default or custom plain-text messages and optional structured creation context. Authenticated Copy returns a `via`-tagged address; successful client loads report idempotent opens with forgiving optional attribution/context and a client occurrence time. New opens return 201, retries 200; metadata warnings do not prevent recording. Creator activity, resource-owner aggregate analytics and admin service metadata have separate API boundaries. Counts represent share requests and reported opens, not confirmed delivery or unique people. Manage Analytics is available to the Ntumie team, with all-time service share/open totals, resource/destination breakdowns and manual Refresh. Personal analytics dashboards and paid API credentials remain deferred.

Collections and Audit Log each use one permission-scoped view without My hub / Service tabs. All audit events share one AuditLog model (ADR-0024).

The hub's pages:

- **Overview**, **Collections** (all of them, in columns), **Comments** across the hub, and the
  **Audit log**. A collection's row has **Edit**, **Add a link** and, for those who may, **Delete**.
- **People:** the hub's owner, managers and editors, invitations waiting, and Transfer (the owner's).
  The owner invites managers and editors; a manager invites editors.
- **Access:** every share and link-only collection in the hub, its **Subscribers** (Remove,
  Block) and **Blocked** (Unblock).
- **Analytics** (owners and managers): views, link clicks, saves and new subscribers over 7, 28
  or 90 days against the period before, by day, per collection, where readers come from and the
  links they open; counts only, never who; saves under 5 read "fewer than 5" (ADR-0083).
- **Profile:** the hub's picture, name, description and handle (the owner's), Hide hub and Delete
  hub (the owner's). A deleted hub can be restored for 30 days and takes nothing new meanwhile.
- **Tools** (those who run the hub): **Import** (§1.2) and **Export** (§1.10).
- Editors see Collections, People and their own part of the Audit log.
- *(planned)* Access requests.
- **Blocking** from a subscriber row, undone in Access: the account's subscription, shares and
  invitations in the hub end, and it can't subscribe, comment, or be shared with or invited there;
  it is never told. Reading settings apply to it as to everyone. Blocking from a comment or an
  access request is planned.

### 1.10 Download And Export

Purpose: take collections out of the product, to read or to move. Status: Built
(`docs/design-docs/exports.md`).

- A collection's keepers **Export** it from its toolbar as PDF (the default), Word or
  Markdown: one file, named after the collection and dated, to read, print or pass on.
  Readers read, save, share the link or print the page.
- **Manage › Tools › Export** (the hub's owner and managers): all the hub's collections or
  the ones chosen, as an Excel workbook, browser bookmarks, Markdown (a zip of documents)
  or CSV, optionally with the collections they reference. Up to 1,000 links download at
  once; a bigger export is prepared, emailed ("Your export is ready") and listed under
  Recent exports.
- **Download your data** (Settings › Account): one zip of everything that is the
  person's: the collections in hubs they own and those they made elsewhere (as the CSV
  Import reads), their comments and replies still shown, their saves and subscriptions,
  their account with every hub and their role, and their own audit events. Prepared and
  emailed ("Your data is ready to download"); one is kept at a time, two a day.
- A prepared file works for 7 days, only for the person who asked, signed in; then it is
  deleted and its link says it expired.
- Each link carries its page's description and the curator's note; a section
  with no links is left out of documents.
- The title and description lead, sections become headings, and references stay
  links unless the reader asks to include readable referenced collections one
  level deep — an expanded guide.
- Nothing is fetched from linked pages. Unavailable references get a generic notice that
  reveals no title or content. A collection of more than 5,000 rows can't be exported yet.

### 1.11 Account And Sign-In

Purpose: one account that never loses what you were doing.
Status: sign-in through Hashikome's sign-in service, Settings › Sign-in and security, Leave
Ntumie, editable hub handles and public Gravatar avatars Built.

- **Sign-in and signup:** separate `/sign-in` and `/sign-up` pages. Sign-in takes the email, then a
  passkey or the password, then the authenticator code when one is set up. Creating an account
  proves the address with an emailed code, takes both names, then a passkey or a password; no hub
  is made. An address with no account at sign-in is sent to create one. A forgotten password is
  reset from an emailed link, which ends the person's other sessions. The sign-in service checks every credential and sends every sign-in
  email; Ntumie keeps its own sessions. Usernames are not login credentials. See
  [sign-in](docs/design-docs/sign-in.md).
- **Sign-in and security** (Settings): the full name, the email (a code to the new address), the
  password, passkeys and the authenticator, each after **Confirm it's you** (a passkey, or the
  password and any authenticator) within ten minutes. The last way in can't be removed. Each change
  is emailed by the sign-in service and ends the person's other sessions.
- **Interrupted actions:** an action interrupted by sign-in continues afterwards, once, only for
  the person it belongs to.
- **Settings:** username, display name, email and member-since. The hub's own settings are in Manage ›
  Profile (§1.9). A public hub never names its owner. A person has no public page. Profile changes
  save as they are made. Timezone defaults to Automatic (the device); an explicit
  choice is stored on the account and follows it across devices, including initial
  server-rendered dates and calendar filters (ADR-0045). Appearance (Light by default, Dark,
  System) is available in Settings → On this device and saved in this browser,
  applying only while signed in. Signed-out pages are light. The same section
  offers an off-by-default preference to open external resources in the same tab,
  saved in this browser rather than synced to the account. External resources
  otherwise open in new tabs to keep the collection available. Ntumie destinations
  stay in the same tab regardless of ownership; native links preserve browser
  shortcuts and no-referrer behavior.
- **Account identity:** the user UUID is fixed. Profile updates change names, never the email or
  the UUID; the email changes only in Sign-in and security. A separate account gets its own
  identity and does not inherit access.
- **Profile avatars** *(Built)*: use Gravatar, falling back to our
  existing generated icons when no image is available or the provider fails.
  Profile Settings links to picture instructions in Help, without a picture
  preview. Gravatar is optional; no Gravatar account is required to use the product.
- **Hub handles:** a hub's owner can change its handle, and those who run it its name, as its
  purpose evolves. Shared links keep using the stable hub ID. Issued spellings remain
  retired forever once replaced, including for the same owner. Changes require
  30 days between successful renames; the initial generated handle can be
  customized immediately (ADR-0043).
  Usernames and display names remain freely editable within their validation rules.
- **Leave Ntumie** (Settings › Account): after Confirm it's you, and once every hub the person owns
  is handed over or deleted, signs them out and schedules the account's deletion in 30 days; signing
  in before then shows it, with Cancel deletion. Then their data is deleted, what they added to
  others' hubs stays without their name, hub handles stay reserved, and the account at the sign-in
  service is removed too (ADR-0081). Download your data (§1.10) comes first if they want a
  copy.
- **No single sign-on:** a person signs in to Ntumie on its own; the account behind it is shared
  with Hashikome's other products but never branded as theirs (`docs/design-docs/identity-sso.md`).

### 1.12 Service Operations

Purpose: keep the service running without access to private content. Status:
Built (slice 5). Contract: `docs/design-docs/service-operations.md`; decision ADR-0081.

- **The Ntumie team**: one admin, managers and moderators (`team_members`). The admin comes only
  from the server (`admin:bootstrap-admin EMAIL`, then `admin:transfer-admin EMAIL`); the admin
  invites managers and moderators, a manager moderators, and each removes only those below them.
  Every role is given by accepting an invitation, signed in as the invited address; removing
  someone from the team never touches their account.
- **Reports**: readers report a collection, hub or comment anyone can read; the team holds, hides a
  comment, dismisses, or passes a hub's report up to a manager or the admin.
- **Holds** hide a public collection from everyone outside its hub, keeping what the public saw;
  **Hubs** holds a hub, and the admin hands a held hub over to one of its people or closes it.
- **Accounts**: one row of actions (Sign out, Verify identity, Suspend or Lift the suspension, and
  the admin's Deactivate or Reactivate). Suspension blocks sign-in and hides the person's hubs.
  Deactivate, like the person's own Leave Ntumie, deletes the account after 30 days unless
  reversed. **Verify identity** (the admin only) checks three answers the person recorded
  themselves (a private collection's title, an address they shared with or invited, a link saved in
  the last 30 days, its site enough) and tells only how many matched (two needed, one of them
  the title; 3 checks a day, 5 a week).
- Every action carries a free-text reason and is audited; sensitive actions need a sign-in within
  five minutes. Owners see the team's actions on what is theirs as "The Ntumie team". The team
  never sees private content, impersonates anyone or edits credentials.
- The ntumie. hub (@ntumie) and five official guides belong to the admin, created when missing and
  never overwritten; `ntumie` is a reserved handle and username.

### Help, Support And Legal Pages

Status: Built (the Privacy notice and Terms are drafts with points marked to confirm).

- **Help** lives at `/help`: a front page of topics, one page per topic
  (`/help/<topic>`) and per question (`/help/<question>`), search
  (`/help/search?q=`), and **Was this helpful?** on each answer. It describes the
  designed product, including parts later slices build.
- **Contact support** (`/help/contact`) sends a message of up to 2,000 characters
  to the support inbox; replies go to the writer (signed in, the account's
  email). Every email's support link points here. Each source sends at most 3
  a day, and support keeps 5 of Ntumie's daily mail share, so it never waits
  behind invitations; past that it asks to try again tomorrow.
- **Landing** (`/`) and **About** (`/about`) introduce Ntumie; Privacy
  (`/privacy`) and Terms (`/terms`) are drafts. Public pages share one footer.

### 1.13 Curator Accounts

Purpose: charge for private collections and additional curation convenience.
Status: accepted direction, not built; “Curator” is a working plan name, not a
professional-only eligibility rule. Contract: ADR-0028 and
[monetization](docs/design-docs/monetization.md).

- **Free:** unlimited public and link-only collections, link sharing and
  contributor invitations, bookmarks/CSV import.
- **Premium private collections:** Only people with access, with no people limit
  (ADR-0078). Invitees need no paid plan and keep normal collection roles. Until
  plans are sold, choosing Private on the free plan is an **Upgrade** fake door
  that records the interest, and a free account's private collections are
  read-only.
- **AI curator:** paid suggestions for collections, sections, tags and context,
  with explicit review before commit; titles still come from the pages.
- **DOCX import:** paid extraction of resource documents, including Google Docs
  exported as DOCX, into reviewed drafts. AI grouping is an optional paid step;
  deterministic DOCX extraction is also paid. A direct Google connector is separate.
- **Link-health monitoring:** paid background checks with updates when links become
  unavailable or recover. Redirects are brought to the owner for approval before
  updating the saved address, with a required note explaining the change. Only
  the dedicated review-approval workflow can update URLs; generic PUT/PATCH cannot. See
  [link health](docs/design-docs/link-health.md) and ADR-0029 (planned).
- **Richer Gravatar profiles** *(planned)*: optional profile information beyond
  avatars for paid users. Select fields and define consent, refresh and backend
  entitlement rules before implementation; ordinary avatar integration comes first.
- **Further candidates:** aggregate analytics, scoped/revocable API
  credentials and richer curator presentation. Selling access to content is a
  separate uncommitted idea, not the meaning of paid private sharing.

New committed collections default to Public with the other read settings visible
before submission. Drafts stay private; existing destinations keep their read
setting. The backend enforces the plan in the policy service across setting
changes, content writes, invitations and acceptance. No quota
or billing event silently makes a private collection public or deletes it. See [assisted curation](docs/design-docs/ai-curation.md).

### Acceptance Criteria

- A collection that isn't Public is never listed: not on Discover, not on the
  hub page. Only people with access is "not found" to everyone else; Anyone with
  the link is "not found" without its current key.
- A link reader can read and save but never write or comment; Reset link, or a
  change to Only people with access, cuts off link-based access immediately.
- A direct-share contributor can change the collection's title, description,
  items and tags, and cannot import, change its read setting, manage access,
  delete it or see anything else in the hub.
- Only a premium account makes a collection private (`premium_required`); a free
  account's private collection is read-only (`collection_read_only`) until its
  owner makes it public or link-only, and is never opened wider or deleted for
  them.
- Anyone who can read a collection can save it; a save the person can no longer
  read stays listed as unavailable with only its last-seen title and save date,
  and comes back when they can read it again.
- A person may own, manage or edit several hubs; a hub is created only with a
  collection (never at sign-in), with a unique handle; never derived from their email.
  Owners can rename handles once every 30 days; retired spellings are never
  reusable by anyone, including after deletion. Durable links use permanent ids and survive hub-name,
  handle or collection changes.
- Tags use a unique normalized-name catalogue and item assignments. Collection
  assignments are the stored union of their own item tags, maintained in the same
  transaction as item changes. A link keeps one canonical address, at most once
  per collection.
- Guides use ordered sections with optional descriptions of at most 500 characters.
  A section may be empty; readers, the outline, side list, counts and exports show
  it only once it holds a link or collection reference.
- Stale moves and edits are rejected (409) instead of overwriting concurrent
  changes.
- Malformed import rows need attention with their reason, never silent partial
  corruption; Undo removes exactly what an import added.
- A link's title is never an input when saving or editing; its address, title,
  target never changes after saving. Section titles and descriptions are
  editable (ADR-0076). The planned owner-approved redirect workflow is the
  sole URL-update exception (ADR-0029), requiring a recorded explanation; generic
  PUT/PATCH URL editing stays unavailable.
- References never inherit direct shares, link access or a Public setting. A contributor
  can reference a readable collection in the source's hub, then tag, reorder or
  remove the reference without access to its target. Confirmed target deletion
  removes the hub's incoming references and keeps their sections' headings;
  deleting a source never deletes its targets.
- Export expansion is one level deep and separately authorized, so cycles can't
  recurse and private content can't leak.
- An interrupted action continues after sign-in only for the account it belongs to.
- Suspended sessions are denied and held content is restricted on every read,
  list and export path. The Ntumie team gains no private-content access; actions and
  their audit commit together; reactivation never revives old sessions, team roles or
  invitations. Invitation acceptance starts from the emailed link and grants no role until the invited
  address accepts with its own session. Sensitive actions need a sign-in with a passkey or the
  authenticator within five minutes.

## 2. Data

### Hub Model

A **person** (the account) has a **username** and a name. A **hub** is a
publishing space — like a channel on YouTube, or a shared drive in Google Drive —
with its own **name**, optional **description** and **@handle**
([ADR-0079](docs/engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md)).
A person may own, manage or edit several hubs and switches between them; the hub
they are in is remembered. Each hub has one **owner** plus **managers** and
**editors**, who join by an emailed invitation. Someone who only reads or
contributes by invitation needs no hub, and collection bookmarks belong to the
person. A hub is never empty: it is created only with its first collection (a
first hub is named "<First>'s collections"), and its last collection goes only
with the hub. The hub owns every collection in it and its subscribers, and is the
face wherever those appear: its page reads "Hub name" over "@handle". People act
as themselves — commenting, contributing, invited by email — and a name links to
the oldest visible hub its person owns, else it is plain text; a person has no
page. Hubs live at `/@handle`; usernames and handles are separate namespaces, and
the app's route words are reserved. Permanent identities are immutable ids, so
renaming breaks no link. Collections are never transferred
([ADR-0077](docs/engineering-decisions/0077-collections-stay-in-their-hub-and-comments-are-always-on.md));
a hub's owner may transfer the whole hub to one of its managers. Others
**subscribe** to hubs; people aren't followed. There are no organizations above hubs.

### Collections And Items

A **collection** is an independent container with a title, description, tags,
sharing, publication and discussion. Collections never nest; one collection
can only *reference* another. Its **items** are ordered; an item's kind is
decided by how it was added, never by inspecting a URL:

- **Link**: a public web address. Its title comes from the page and is never
  typed.
- **Section** (a heading): a text label that groups the items below it,
  without creating a separate collection or permission boundary. Optional plain-text
  context is limited to 500 characters. A section may be empty; readers see it
  once it holds a web link or collection reference (ADR-0076).
- **Collection reference**: points to another collection by its permanent id,
  within the same hub. Anyone who can edit the source may add it when
  they can independently read the target; references can be reused and may form cycles. It grants no access:
  readers who couldn't open the target anyway see a neutral "unavailable"
  entry, without its title. **Add a link** recognizes readable same-hub collection
  addresses and saves references automatically; other collection URLs stay ordinary
  links with a generic Collection hint. No separate creation control is needed.

**Tags** are optional item labels (`video`, `free`, `must-read`), normalized
when saved (lowercase, de-duplicated, capped). A shared `tags` catalogue stores
unique names; `item_tags` assigns them to items. `collection_tags` stores the
unique set used by a collection's own items and stays synchronized transactionally.
Collection tags are read-only, never independently authored. No public catalogue,
autocomplete pool or hierarchy is exposed; reference targets are not traversed.

**What belongs to an item stays as saved**: a link's address and its title, a
reference's target, a section's text. People change only what they add to it
(tags, order, section, note). A wrong link is removed and added again.

### Roles

Roles come in three separate scopes (ADR-0079, ADR-0081):

| Role | Scope | Can |
| --- | --- | --- |
| Owner | One hub and every collection in it | Everything, including managers, Hide, Delete and Transfer |
| Manager | One hub and every collection in it | Run the hub: collections, profile, Manage, editors; never hide, delete or transfer it |
| Editor | One hub and every collection in it | Read and edit every collection, private included; delete the ones they made |
| Contributor — "Can contribute" | One collection | Change its content, title and description; never its read setting, people or deletion |
| Viewer — "Can view" | One collection | Read |
| Admin, Manager, Moderator (the Ntumie team) | The service (`/manage`) | Run the service, each only below their own role; never read private content |

Contributors and viewers are a collection's **collaborators**, invited by name;
unlike a link-only address, their access can't be forwarded.

The collection's **creator** is a record of who created
it, never a role; it decides only which collections an editor may delete. "Curator" names the professional
account type, not a role.

### Backend Authority

The API decides every rule, permission and derived state; the web and the
browser extension are replaceable surfaces, and hidden controls are never a
permission. Access to a collection resolves per collection, strongest first:
hub role (owner, manager, editor) → direct share → a valid link key while the setting is Anyone with the link → Public. Anything else is "not
found", so private collections can't be probed.

## 3. Non-functional requirements

### Web Application

The complete product surface: every module above. Internal navigation, forms and
appearance changes preserve the browser document. JavaScript-free parity is not
an acceptance requirement. The interface follows `DESIGN.md`
and `docs/design-docs/web-interface-system.md`.

### Browser Extension

A planned, narrow capture companion: sign in, pick a collection, save the
current tab or selection (popup, context menu, keyboard shortcut) through the
same API as Save a link. No management screens.

### API Clients

Browsers use cookie sessions, the only authentication today; API clients and the extension
need their own authentication (planned).
Every client goes through the same authorization; Curator API keys (planned)
are scoped, revocable and rate-limited per plan.

### Privacy

- Email addresses are never public. People appear
  by username or name as plain text, with an optional public connection to their hub. Invited
  collaborators’ email addresses are visible only to those who run the hub.
  Person references use immutable user IDs and current usernames (ADR-0079).
  Usernames are stored lowercase (3–20 ASCII letters/digits, single internal
  hyphens); case and hyphens never distinguish availability. Dots are invalid,
  and app names such as `share` reserve every hyphen variant (ADR-0026). Overlong
  drafts can receive a backend-checked shortening suggestion with a four-character
  hash suffix; users explicitly accept it before saving.
- Saved links must be public addresses; link previews are text only and never
  make readers' browsers contact linked sites.
- Activity records hold ids, never names, emails or authored text.
- Analytics count in aggregate, never per reader: daily totals kept 180 days (ADR-0083).

### Auditability And Retention

- Every change to a hub's content and settings is recorded as an activity
  entry under the attribution contract; every action of the Ntumie team is
  audited with its reason, and its events are kept two years.
- A complete audit logging strategy and redesigned audit experience are deferred
  to their own milestone after fundamental operations. Existing recording and
  Manage's audit log do not imply a complete audit system. Wide event
  logging has a separate later milestone (§5;
  [ADR-0020](docs/engineering-decisions/0020-logging-after-core-operations.md)).
- The interim [core audit slice](docs/engineering-decisions/0021-bounded-audit-effects.md)
  captures read-setting, link-reset and direct-access state changes and
  distinguishes no-op commands. The audit reader shows recorded effects/results;
  older entries retain unknown details. Full audit strategy remains deferred.
- Imports expire 30 days after their last change; account deletion is immediate; prepared
  exports and copies of a person's data are kept 7 days, then deleted.

## 4. Out of scope

- Mobile apps.
- Authored rich content, a document or course builder, and uploaded or hosted
  media. A collection is a description plus sections and links; media is
  linked (an unlisted video, a recording), never uploaded. A course builder
  would need an editor, storage and teams, which the individual-scoped ns
  series deliberately excludes.
- Organizations above hubs. Collaboration is a hub's roles (owner, managers,
  editors) and per-collection sharing (ADR-0079).
- A separate saved-items list: reusing someone's link is Add to my collection.
- Billing, until Curator accounts are built and priced.

## 5. Delivery

Nothing is deployed; everything built runs and is verified locally. The API
(NestJS, `/api/v1`) is the product authority.

| Module | Web | API |
| --- | --- | --- |
| 1.1 Saving links | Built | Built |
| 1.2 Bulk import (matched, reviewed, Undo) | Built | Built |
| 1.3 Collections: reading | Built | Built |
| 1.3 Editing in place (sections, notes, tags, moves, references) | Built | Built |
| 1.3 Attribution | Contributors in the bar; Manage audit log | Built |
| 1.4 Link metadata (title, description, site name) | Built | Built |
| 1.4 Notes | Built | Built |
| 1.4 Preview cards | Planned | Planned |
| 1.5 Read settings, Manage access, invitations by email | Built | Built |
| 1.5 Access requests | Planned | Planned |
| 1.6 Discover | Built | Built |
| 1.6 Saves, shared with me | Built | Built |
| 1.6 Search: Discover and in-hub | Built | Built |
| 1.6 Subscriptions, your home, What's new | Built | Built |
| 1.7 Discussion | Built | Built |
| 1.8 Notifications | Built | Built |
| 1.9 Manage | Core built; extensions planned | Core built; extensions planned |
| 1.10 Download and export (a collection, a hub, your data) | Built | Built |
| People and hubs: usernames, optional hub | Built | Built |
| Help, Contact support, legal drafts, Landing and About | Built | Built |
| 1.11 Sign-in, verification, settings | Built | Built |
| 1.11 Controlled email change | Backlog | Backlog (old API retired) |
| 1.11 Handle changes (30-day cooldown, no retired-handle reuse), account lifecycle | Built | Built |
| 1.11 Gravatar profile avatars | Built | Public active-account proxy and generated fallback built |
| 1.11 Single sign-on | Planned | Planned |
| 1.12 Service operations | Built | Built |
| Audit strategy and redesign | Deferred milestone; current views provisional | Existing records retained; strategy deferred |
| Wide event logging | Deferred milestone | Request telemetry foundation built; domain strategy deferred |
| 1.13 Curator accounts | Planned | Planned |
| Browser extension | Planned | Uses the existing API |

Public person pictures use the backend Gravatar proxy with generated fallback;
see [identity and handles](docs/design-docs/identity-and-handles.md#profile-pictures).
Richer Gravatar profile display remains a later paid feature, with fields and
entitlements still to be designed.

Delivery sequence and remaining work (completed foundations are marked):

1. **Link metadata foundation** — done
   ([deliver-link-metadata](docs/exec-plans/completed/deliver-link-metadata.md)):
   background lookups in the worker, title, description and site name stored
   once per address. Bulk import and previews build on it.
2. **Activity and attribution** (§1.3) — done
   ([attribution-and-activity](docs/design-docs/attribution-and-activity.md)).
3. **People and hubs** — done: separate usernames, and several hubs per person run by an owner,
   managers and editors, each with its own name and @handle
   ([people-and-hubs](docs/design-docs/people-and-hubs.md)).
4. **Collaborators and routes** — done: collection roles are **viewer** and
   **contributor**; every collection lives at `/c/<collectionId>`, its links and
   sections as anchors.
   [Implementation and verification](docs/exec-plans/completed/deliver-collaborators-and-routes.md).
5. **Manage** for a hub's people (§1.9) — core built; remaining extensions in
   [manage-workspace](docs/design-docs/manage-workspace.md).
6. **Bulk import** (§1.2) — built;
   [deliver-bulk-import](docs/exec-plans/completed/deliver-bulk-import.md).
7. **Notifications** (§1.8) — done:
   [notifications](docs/design-docs/notifications.md).
8. **Your home and subscriptions** (§1.6) — done:
   [hub-home-and-following](docs/design-docs/hub-home-and-following.md), with Manage's
   Analytics.
9. **Link preview cards** (§1.4), with Add to my collection.
10. **Keeping a collection** (§1.3, §1.5, §1.10) — done: read settings, Manage
    access with invitations by email, Editing in place and one collection's
    Export; the Share popup links to WhatsApp, X, LinkedIn and Email, and site
    sharing lives on `/about`. Manage's Export of many collections and Download your data
    followed with Discover's search and the import flow.
11. **Account** (§1.11) — done: sign-in through Hashikome's sign-in service, Settings › Sign-in
    and security and Leave Ntumie (ADR-0080). Hub-handle changes with a 30-day cooldown and
    permanent retirement are built (ADR-0043).
12. **Browser extension** (§3).
13. **Access requests** (§1.5).
14. **Shared Hashikome identity** (§1.11) — `docs/design-docs/identity-sso.md`.
15. **Audit logging strategy and redesign** — dedicated milestone after the
    fundamental product and service operations above are complete. Start from
    investigative needs and an inventory of real operations; settle event
    semantics, evidence, access, integrity, retention and the reading experience
    together. Existing activity/attribution and the team's recording continue;
    further audit redesign is deferred ([ADR-0020](docs/engineering-decisions/0020-logging-after-core-operations.md)).
16. **Wide event logging** — separate dedicated milestone once most operations
    are implemented. Define useful request/job/workflow context, final outcomes,
    correlation, privacy, sampling and query acceptance from those operations.
    The existing sanitized telemetry foundation remains; no broad domain
    instrumentation rollout is part of the current feature work
    ([observability](docs/design-docs/observability.md)).
17. **Before public release** — live email provider and webhooks, browser and
    worker telemetry, deployment (`docs/design-docs/infra-deployment.md`).
18. **Curator accounts** (§1.13), then pricing. First complete
    [curation and paid-service delivery](docs/exec-plans/active/evaluate-curation-and-paid-services.md);
    document extraction and AI use the reviewed-import foundation, not a parallel
    unreviewed importer.

Collection addresses use `/c/<collectionId>` for every collection address,
with handles resolving hub pages only; there are no collection slugs. IDs and
URLs survive renames while current access policy still applies. Implementation and evidence are recorded in the
[implementation plan](docs/exec-plans/completed/use-id-only-collection-addresses.md),
under [ADR-0053](docs/engineering-decisions/0053-id-only-collection-addresses.md).

### References

- Architecture: `ARCHITECTURE.md`; visual system: `DESIGN.md`.
- Focused designs: `docs/design-docs/README.md`.
- Settled foundations: `docs/engineering-decisions/README.md`.
- Security and reliability rules: `docs/SECURITY.md`, `docs/RELIABILITY.md`.

Community direction: [ADR-0050](docs/engineering-decisions/0050-community-entities-and-intake-integration.md)
records future owner-invited membership of one community within a hub, granting
viewer access to the collections shared with it. Implementation and subscription migration are
deferred; current imports use the existing read settings and access controls.
