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
returns to their own hub to save links one at a time, in the middle of other
work, and to share one durable address. A contributor reads or edits one
specific collection; they never join a hub.

### Everyday Owner

Anyone with a hub (the author is user zero). Collects resources on topics they
care about, usually one link at a time in the middle of other work, often on a
laptop.

Needs:

- Save a link quickly into the right collection.
- Organize collections into guides and keep them current.
- Share or publish the good ones; manage who has access.
- Find again what they saved, shared with them, or followed.

### Contributor

Someone the owner granted Can contribute on one collection (`contributor` in the
API). They act as a person;
collaboration requires no hub membership or hub of their own.

Needs:

- Add, organize, annotate and remove items in that collection.
- Moderate its discussion.
- See nothing else of the owner's hub.

### Reader

Opens a collection someone sent, shared or published — with or without an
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

Needs (planned, through a Curator account):

- See how their collections are used: views, link clicks, saves, subscriptions.
- Give members-only access to their best collections.
- Bring in and keep large libraries healthy: bulk work at scale, dead-link
  alerts, AI curation.
- Integrate through the API, with rate limits that fit their work.

### Service Operator And Admin

Separately invited people who keep the service healthy: account restrictions,
holds on public content, the operator team and the service audit. They never
see private content.

## Product Purpose

Ntumie turns the links people collect into **collections**: ordered,
shareable guides with one stable address. A collection can be read by anyone it
is shared with, published for anyone to discover, followed, discussed, and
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

- Everyone can create unlimited public collections, share their links, invite
  public contributors, and import bookmarks/CSV for free.
- Private collections have a free owner-only allowance. Paid plans enable private
  sharing and larger private allowances; AI curation and DOCX import are paid
  convenience features (§1.13). Recipients do not need a paid plan.

The product grew from its author's own need to organize and share useful
resources. It was formerly called LinkHub. Nothing is deployed yet (§5).

**Goals:**

- Saving a link takes seconds and as few inputs as possible.
- A set of links becomes an ordered guide, with sections and references to
  other collections, without becoming a document editor.
- Sharing is one stable address, with access controlled per collection, the way
  Google Drive shares a file.
- What is shared stays current: readers always see the latest version.
- The best collections can be published, discovered, followed, discussed and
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
- Collections get shared, published and followed.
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

New collections default to public, with an explicit private choice. Public
collection count, public sharing and public contributor invitations are free.
Bookmarks and CSV imports are free. A limited allowance of owner-only private
collections is free; private links and invitations require the owner's paid
entitlement for both viewers and contributors. AI curator and DOCX import
(including Google Docs exported as DOCX) are paid features.

See
[ADR-0028](docs/engineering-decisions/0028-free-public-curation-paid-private-sharing.md)
and [monetization](docs/design-docs/monetization.md). Prices and private allowance
counts remain open. Billing and quotas are not yet implemented; existing development collections are never automatically published.

### Open Product Decisions

- **Prices and allowances:** free/paid private-collection counts, billing cadence,
  AI/DOCX budgets, monitoring cadence/allowances, final paid-plan naming and provider selection.
- **Lifecycle:** grant suspension/revocation, grace periods, transfers and
  over-limit behavior on downgrade, plus failed/partial-job charging.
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
New collections default to published. Each import collection draft can disable
publishing before submission; explicit API publication choices remain supported.
Existing collections retain their publication and sharing settings.

- **First link (signed out):** the home page's main action is **Save your
  first link**. The person pastes one or two links (tags optional), then
  verifies their email with a six-digit code — it is sign in plus add the
  link. Sending a code creates nothing; verifying signs them in (creating the
  account if new) and saves the links: with no hub yet, the hub is created on
  the spot with a new collection (published by default) named with the date ("Saved links,
  7 Oct"); with a hub that has collections, they choose where the links go.
  Existing accounts are never turned away. Saving is atomic and safe to retry;
  no profile, title or handle setup comes first. Ordinary **Sign in** never silently
  creates an account. Explicit account creation offers an optional named hub, off
  by default; otherwise ownership can create it later (ADR-0044).
- **Start a collection** *(approved 14 October 2026; replaces Save your first link
  in the [cobalt redesign plan](docs/exec-plans/active/implement-cobalt-redesign.md))*:
  the visitor names one idea (a blank name falls back to the dated default),
  pastes one first link with an optional note, and chooses who can see it
  (Published by default). Email and code follow as above. Starting always
  creates a new collection, for new and existing accounts alike, and lands in it
  with what to do next.
- **Save a link (signed in):** always in the header; it opens as a dialog over
  the page (a full-height sheet on phones), and `/capture` is the same form as
  a page. One link per save; more is bulk work
  (**Bulk import links**, §1.2). The link shows the page's title and site once
  found; non-addresses, private or example addresses and domains that don't
  exist are refused before saving, and a real site with no title is still
  saved. The collection list starts with **New collection…**, then the
  collection the person is on (preselected, "You are here") and their most
  recent ones, with **Show all N collections**; on phones the list opens over
  the sheet from a single field. A link lands at the end of the
  chosen section (the last one by default; **No section** puts it before the
  first). Tags and a note of up to 280 characters are optional. A new
  collection is named in place, with an optional description and who can see
  it; a blank name gets a dated default that never repeats, and the visibility
  choice is remembered for the next new collection. Existing destinations keep
  their sharing settings.
- Both first-link and signed-in forms resolve the page title and validate the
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
at scale. Status: Built (reviewed drafts, API/worker and web);
design: `docs/design-docs/bulk-import.md`, ADR-0012.

- Owner-only: an existing personal hub is required. The import page prompts
  explicit hub creation when absent; the API never creates a hub during import
  and rejects imports into collections the caller does not own.
- Sources: bookmarks HTML, plain-text files (one URL per line), and one product CSV
  layout: `collection,section,url,tags`. CSV is bulk creation:
  every named collection is new, with no matching or updates to existing content.
  CSV determines placement directly; preview validates and confirms without
  asking for collection or folder choices. A downloadable template documents it.
  Collection/section names are preserved; blank sections create flat collections
  and tags are optional. Collection and section descriptions are edited after
  import; resource notes are deferred. Resource titles and metadata are fetched
  from their URLs.
- Everything becomes a **draft** first. Titles resolve from the pages like any
  save (source titles are ignored); each row shows Ready, Failed with a reason,
  Duplicate or Already saved, with a summary and filters.
- Failed rows are fixed in place (re-checked), revalidated or dropped.
- Bookmark imports ignore browser wrappers. Meaningful roots and branching folders
  become collections named after those folders; leaf children become flat sections.
  Same-owner collection references preserve navigation; intermediary folders that
  would contain only one reference are collapsed. Unfiled links need a named
  collection. There is no arrangement or per-folder mapping step.
- Review lists **collection drafts**. **Import** queues all ready links in that
  collection and the worker completes bounded batches without further clicks.
  Failed/processing links remain for repair; later jobs reuse the same collection.
- Each draft collection has its own Published choice, enabled by default. Drafts
  remain private until import. Existing collections retain their publishing state.
- Limits: 5,000 links and 10 MB per draft, 3 open drafts, 30-day expiry.
- Lives in Manage › Import (§1.9), with New import for uploads and Review for unfinished imports. File-format guidance lives in Help (`/help`).

### 1.3 Collections And Guides

Purpose: read and keep a collection current as a guide. Status: reading,
details, attribution, section authoring and reordering Built.

- A collection page shows its title, description, tags, owner and last update,
  then its items in order. Missing titles are resolved when it is opened.
- Resource titles turn blue on hover or keyboard focus, without underlines or
  repeated chevrons. The reader shows the whole collection (up to 5,000 links,
  and says so when it is longer). Its view — Detailed or Compact, the tags that
  narrow it, Find and Focus — lives in the address, so a view can be shared and
  works without JavaScript.
- The bar shows the collection's title, Discussion, its contributors and
  **Share**; a reader's toolbar holds the mode menu (Detailed, Compact), Save and
  Focus; a keeper's holds **Manage access** and **Delete collection** (the
  owner's), then the mode menu with **Editing** first, and Focus. The viewer’s
  main actions are Share and commenting.
- **Editing** (ADR-0076) changes the collection in place, for the owner and its
  contributors: the title ("Name this collection") and description, section
  titles and descriptions (500), a link's note ("Why it's here", 280) and its
  tags (at most 8). The empty line at the end, or the + beside any line, adds a
  link (pasted; its title comes from the page), a section, a section
  description, a note or a tag; "/" lists only the kinds that fit there. A
  handle drags a line, or opens Move up, Move down and Remove; Alt+↑/↓ moves it;
  a link moves with its note and a section with its links. Every change saves on
  its own, and a failed save says so with Retry. A collection started from Save a
  link opens in Editing with its dated name selected. Editing needs JavaScript;
  without it the mode menu offers Compact and Detailed. Contributors change the
  title and description; the read setting, people and deleting are the owner's.
- Sharing uses the common sharing page. The right column shows Contributors
  above Discussion, independently of the collection header while scrolling. The
  header shows up to three collection-tag chips, ranked by the number of items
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
  collection shows its **creator** and a **Contributors** section with usernames
  and a total; expanded items credit their adding username and timestamp; contributors can open
  the collection's history.

### 1.4 Link Previews And Notes

Purpose: tell similar links apart and give them context, without leaving the
collection. Status: link metadata Built (the worker looks it up; the web shows
titles and item details); notes API built (cobalt redesign M2: create, edit and
clear, links only, up to 280 characters), web display planned; preview cards Planned.

- **Link metadata:** each link stores its title, description and site name,
  looked up in the background. Text only: no images or icons are fetched or
  stored, so viewing a collection never contacts the linked sites.
- **Preview card:** hovering a link (or focusing it; on phones, a details
  button) shows the title, domain, site name and the page's description — what
  the resource is about, like a link card in Google Docs.
- The card has at most two actions: **View** (anyone who can read) opens the
  item's details, which have their own address and work without JavaScript;
  **Edit** (contributors) opens the item's edit form — tags, note, section,
  remove.
- **Note:** up to 280 characters of context a contributor writes about a link —
  why it's here, what to look for. Readers see it in full in the details;
  whether part of it shows on the card is decided once the screen is built.

- **Add to my collection (planned):** the source collection owner controls whether
  people may copy its links through this action. Read access alone is insufficient.
  Every permitted copy displays credit linking to its source collection in the
  destination's item list. Credit never overrides the owner's refusal. See
  [ADR-0019](docs/engineering-decisions/0019-copy-permission-and-source-credit.md).

### 1.5 Sharing And Access

Purpose: give exactly the right people access to one collection. Status: API
only; access requests and targeted invitations Planned.

Planned commercial boundary (ADR-0028): public links and contributor invitations
are free. Private access links and invitations to either viewers or contributors
require the owner’s paid entitlement. Free private collections are owner-only.
Changing a public collection to private must not retain contributor access as a
way around the paid requirement. Entitlements are not yet enforced.

- **Link sharing:** anyone with the link can read; the owner can rotate or turn
  it off, cutting off link-based access immediately. Signed-in people who open
  it find the collection under Shared with me while the link stays on.
- **Direct sharing:** to an account by email as Can view (default) or Can contribute,
  independent of the link and individually revocable. This is the only
  collaboration mechanism.
- **Targeted sharing by invitation** *(planned)*: sharing with an email address
  that has no account sends an invitation; the share activates once the person
  verifies their email and has an account. Reading without an account works
  through link sharing and publishing, as in Google Drive; a targeted share
  needs an identity to authorize.
- **Publishing:** the collection appears on Discover and its hub's public page.
  Publication, like every grant, applies only to that collection; referenced
  collections need their own.
- **Request access** *(planned)*: signed-in people who can't open a collection
  can ask for Can view or Can contribute; the owner answers in Manage › Access. The
  request always reads "sent", so it never reveals whether a private
  collection exists.
- **Delete:** the owner deletes a collection from its toolbar (Delete collection),
  after a preview of the same-owner references to it, which go with it; their
  sections' headings stay. Other collections and ordinary URLs remain; a changed
  impact requires fresh confirmation (ADR-0047). Collections and hubs are never
  transferred.

### 1.6 Discover, Subscriptions And Your Home

Purpose: find good collections and come back to them. Status: Discover Built;
saves API only; subscriptions and home tabs Planned
(`docs/design-docs/hub-home-and-following.md`).

- **Discover** lists published collections, newest first, page by page, and
  searches them: matching hubs first, then collections by best match with the
  matched words marked, a removable tag filter, and popular tags when nothing
  matches ([ADR-0074](docs/engineering-decisions/0074-search-in-postgres.md)).
  No date-range filter.
- **Search this hub** (Ctrl K in the reader) finds the collections, sections
  and links the viewer can read in that hub.
- **Public hub page:** the hub's name, handle, description, the planned **Join community** action, and
  published collections. One Share popup serves hubs, collections and the site,
  with site sharing on the About Ntumie page. Planned
  hub counts prioritize subscribers and total collection saves: readers saving
  curated collections to return to. Individual resource copies are a separate
  action and do not contribute to collection-save counts.
- **Join community** *(accepted direction; not implemented)*: owners invite people
  by email; a hub can contain distinct, goal-specific communities. Join requests
  require owner approval and an invitation. Accepted
  members can view all collections published for that community. They gain no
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
- **Save** a published collection like saving a document in Google Drive. If
  it is unpublished, the save goes dormant — it keeps its place labelled
  "Currently unavailable", can't be opened or downloaded, can be removed, and
  no snapshot is kept — and comes back when it is republished.
- **Your home:** your own hub page, Google-Drive style — **My collections**,
  **Shared with me**, **Saved**, **Subscriptions**. Settings offers "View your public hub".

### 1.7 Discussion

Purpose: questions and answers next to the resources. Status: Built.

- Every collection can carry a discussion: questions or notes with one level of
  replies, readable by anyone who can read the collection.
- A question can name the section it is about and attach one item (from that
  item's Discuss action); replies inherit their question's. Comments are up to
  2,000 characters. *(API built in the cobalt redesign M2; web in M4.)*
- Anyone signed in who can read it can comment and reply, so help never waits
  on the contributors; signed-out readers are invited to sign in.
- Contributors' replies are badged **Contributor**. The question's author or a
  contributor can mark one reply per question as the answer (shown first);
  contributors hide comments (still visible to them). Each question shows up to
  100 replies, with **More replies**.
- The owner can pin one question to the top of the discussion; pinning another
  replaces it.
- An author's name links to their hub only when that hub is public and shows its
  owner; otherwise it is plain text.
- Authors edit or delete their own comments; a question with replies keeps a
  placeholder.
- A collection on hold takes no new comments. Comments never grant access to anything.

### 1.8 Notifications

Purpose: one inbox for everything that concerns you. Status: invitation
notifications Built; the rest Planned (`docs/design-docs/notifications.md`).

- Kinds, scoped by role: subscriptions (a subscribed hub published), comments, saves
  and subscriptions to your hub, sharing, invitations, imports, and service notices
  for operators.
- **Settings › Notifications** at `/settings`: a switch per kind and per subscribed
  hub; invitations and security notices are always on.
- Notifications are in-app. Email is kept for sign-in codes, invitations,
  targeted shares and security notices.

### 1.9 Manage

Purpose: one workspace (`/manage`, ADR-0014) for owners, operators and admins,
with sections and actions determined by their capabilities. The shared shell,
owner Collections/Access/Audit and service controls (§1.12) are built.
See `docs/design-docs/manage-workspace.md` for implemented and planned sections.
Accounts is service-wide; Access is the owner's current collection access list.
Hubs, collections and the site share through one Share popup (WhatsApp, X, LinkedIn, Email, and the link with Copy; a phone's own share sheet on phones) with durable ID addresses. A collection owner's access controls live at `/c/<id>/access` (Manage access). A shared API resolves addresses/access and creates entries with default or custom plain-text messages and optional structured creation context. Authenticated Copy returns a `via`-tagged address; successful client loads report idempotent opens with forgiving optional attribution/context and a client occurrence time. New opens return 201, retries 200; metadata warnings do not prevent recording. Creator activity, resource-owner aggregate analytics and admin service metadata have separate API boundaries. Counts represent share requests and reported opens, not confirmed delivery or unique people. Manage Analytics is available to operators and admins, with all-time service share/open totals, resource/destination breakdowns and manual Refresh. Personal analytics dashboards and paid API credentials remain deferred.

Collections and Audit Log each use one permission-scoped view without My hub / Service tabs. All audit events share one AuditLog model (ADR-0024).

Further owner capabilities:

- **The owner:** **Collections** (all collections as a table),
  **Comments** across the hub (hide, show, mark answers), **Access** (access
  requests, every share, link-shared collections; each collection's Manage
  access opens it filtered), **Invitations** (send and track collection-access
  invitations), **Access** (accepted collaborators and their granted access,
  subscribers and blocked accounts),
  **Import**, and **Activity** — the hub's audit trail.
- **Blocking** happens where a person appears — a comment, a subscriber, an
  access request, a share — and is undone in Access. A blocked account can't
  comment, subscribe, be shared into or open link-shared collections; published
  collections stay public to everyone.

### 1.10 Download And Export

Purpose: take a collection out of the product as a document. Status: one
collection's Export Built; several at once from Manage planned.

- A collection's owner and contributors **Export** it from its toolbar as PDF
  (the default), Word or Markdown: one file, named after the collection, to
  read, print or pass on. Readers read, save, share the link or print the page.
  Several collections at once (one document each, zipped) are exported from
  Manage.
- Each link carries its page's description and the curator's note; a section
  with no links is left out.
- The title and description lead, sections become headings, and references stay
  links unless the reader asks to include readable referenced collections one
  level deep — an expanded guide.
- Nothing is fetched from linked pages and nothing is stored. Unavailable
  references get a generic notice that reveals no title or content.

### 1.11 Account And Sign-In

Purpose: one account, passwordless, that never loses what you were doing.
Status: sign-in, verification, settings, editable hub handles and
self-service account lifecycle, public Gravatar avatars and passwordless security Built; controlled email change is backlog.

- **Sign-in and signup:** Separate `/sign-in` and `/sign-up` pages share email-first
  authentication, with Continue with Google secondary (ADR-0044). Sign-in reads
  **Sign in to Ntumie**; signup reads **Create your account**. Account absence
  is disclosed only after proof. A missing account requires explicit Create account;
  sign-in offers Use a different email, signup offers Already have an account? Sign in.
  Verified email proof is reused without another code. Creation offers optional
  **Start with a hub**, unchecked by default, requiring a hub name when selected
  *(removed by ADR-0069 with the cobalt redesign; a hub comes with the first collection)*.
  The backend creates account and hub atomically and assigns a common initial
  username/handle available in both namespaces; both remain editable under their policies. After entering an
  email, an existing user can use a registered passkey without email or TOTP
  codes. Otherwise, verify a six-digit emailed code. Google callback alone never
  creates an account: if its email has none here, explicitly offer to create one,
  show the email and offer explicit creation or a return to sign-in.
  Confirmation then creates the account from Google's verified email and name,
  connects Google and signs in atomically, without a second inbox code or separate
  linking workflow. The backend resolves Gravatar from the verified email.
  Existing accounts connect Google within sign-in; Settings is optional.
  Invitations retain their own email-code verification. Save your first link goes
  directly through the shared email-code screens and resumes the saved link
  afterwards, without Google or standalone passkey choices.
  Emails carry codes only; neither passwords nor usernames are login credentials.
- **Account security:** optional passkeys and authenticator-app TOTP in Settings.
  After either is enrolled, email and Google require a registered factor or
  single-use recovery code. A user-verified passkey completes sign-in directly.
  Recovery keeps protection enabled; recent completed authentication is required
  to add/remove methods or replace recovery codes. See
  [passwordless security](docs/design-docs/passwordless-security.md).
- **Verification:** every situation that sends a code uses the same two
  screens, worded for the purpose (sign in, first link, signing in to do
  something, a session that ended mid-action, confirming a sensitive action,
  accepting an invitation). A known address is shown, never asked for again;
  nothing is emailed until the person chooses **Send code**; codes pasted with
  spaces or dashes work. An interrupted action continues afterwards, only for
  the person it belongs to.
- **Settings:** username, full name, email and member-since; optional hub name,
  handle, description and permanent id. A public hub never names its owner. A person has no public page; names show as plain text. A missing hub is explained with a first-save action. Profile changes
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
- **Account identity:** user UUID and the chosen email are fixed. Profile updates
  can change names and bios, never identity fields. Controlled email change is
  backlog (ADR-0041): any future process requires a dedicated POST action with
  identity proof and relevant owner/operator notifications, not ordinary PUT/PATCH.
  A separate account gets its own identity and does not inherit access.
- **Profile avatars** *(Built)*: use Gravatar, falling back to our
  existing generated icons when no image is available or the provider fails.
  Profile Settings links to picture instructions in Help, without a picture
  preview. Gravatar is optional; no Gravatar account is required to use the product.
- **Hub handles:** owners can change the handle and name as the hub's purpose
  evolves. Shared links keep using the stable hub ID. Issued spellings remain
  retired forever once replaced, including for the same owner. Changes require
  30 days between successful renames; the initial generated handle can be
  customized immediately (ADR-0043).
  Usernames and display names remain freely editable within their validation rules.
- **Account deactivation:** email-confirmed, reversible, no automatic deletion.
  Hide the person and owned collections from everyone, revoke sessions/privileges,
  retain data. Explicit email-confirmed reactivation restores content; sign in anew.
  Signing in or saving a link with an eligible inactive account leads, after email
  proof, to exactly the applicable reactivation or deletion-cancellation action.
  Ordinary sign-in shows no generic recovery link; the saved destination survives.
- **Account deletion:** a separate email-confirmed action with a 14-day grace
  period and export/transfer advice. Cancellation keeps the account inactive.
  Final cleanup removes the hub and owned collections, anonymizes contributions,
  and permanently reserves the hub handle. Self-service never lifts operator restrictions.
- **Single sign-on** *(planned)*: one account across ns products through the ns
  series' own centralized identity service. Authenticator-app codes are a later
  option.

### 1.12 Service Operations

Purpose: keep the service healthy without access to private content. Status:
Built.

- Operator and admin roles are granted only by invitation. The first admin is
  invited at startup; only admins invite or remove operators. A new recipient
  enters their name and accepts before any account is created, and every
  recipient — even one already signed in — verifies a fresh email code before
  the role activates. No first-user, email-domain or single-sign-on shortcut
  grants a role; changing the account's email removes both roles.
- Suspension blocks the account's sign-in and others' access to its content;
  reactivation allows a fresh sign-in and restores sharing except where a
  collection is held. A hold keeps a public collection available to its owner
  for correction but hidden from everyone else; only operators release it.
- Every action carries a reason and is audited with its effect; sensitive
  actions ask the operator to confirm it's them with a fresh code. Operators
  never see private content, impersonate anyone, edit credentials or delete
  accounts. Contract: `docs/design-docs/service-operations.md`.
- Ntumie's own account (`ntumie.`), its hub @ntumie and five official guides are
  created at startup when missing and never overwritten; `ntumie` is a reserved
  handle and username.

### Help, Support And Legal Pages

Status: Built (the Privacy notice and Terms are drafts with points marked to confirm).

- **Help** lives at `/help`: a front page of topics, one page per topic
  (`/help/<topic>`) and per question (`/help/<question>`), search
  (`/help/search?q=`), and **Was this helpful?** on each answer. It describes the
  designed product, including parts later slices build.
- **Contact support** (`/help/contact`) sends a message of up to 2,000 characters
  to the support inbox; replies go to the writer (signed in, the account's
  email). Every email's support link points here.
- **Landing** (`/`) and **About** (`/about`) introduce Ntumie; Privacy
  (`/privacy`) and Terms (`/terms`) are drafts. Public pages share one footer.

### 1.13 Curator Accounts

Purpose: charge for private collaboration and additional curation convenience.
Status: accepted direction, not built; “Curator” is a working plan name, not a
professional-only eligibility rule. Contract: ADR-0028 and
[monetization](docs/design-docs/monetization.md).

- **Free:** unlimited public collections, public link sharing and contributor
  invitations, bookmarks/CSV import, and a limited owner-only private allowance.
- **Paid private sharing:** the owner can enable private links and invite viewers
  or contributors. Invitees need no paid plan and retain normal collection roles.
- **Private capacity:** larger paid allowances; exact free/paid counts remain open.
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

New committed collections default to public with the private choice visible before
submission. Drafts remain private; existing destinations keep their visibility.
The backend must enforce quotas and owner entitlements across invitations, links,
publication changes, transfers and expiry. No quota or billing event silently
publishes or deletes existing private content. See [assisted curation](docs/design-docs/ai-curation.md).

### Acceptance Criteria

- An unpublished collection is invisible to strangers: not on Discover, not on
  the hub page, "not found" to direct requests.
- A share-link reader can read but never write; rotating or disabling the link
  cuts off link-based access immediately.
- A direct-share contributor can change items and tags in that one
  collection, and cannot import, publish, manage sharing, delete it or see anything
  else in the hub.
- Saving a collection requires it to be published; the save survives
  unpublishing (dormant) and comes back on republish.
- Each person owns at most one hub, created explicitly or on first ownership
  (not sign-in or import), with a unique handle; never derived from their email.
  Owners can rename handles once every 30 days; retired spellings are never
  reusable by anyone, including after deletion. Durable links use permanent ids and survive hub-name,
  handle or collection changes.
- Tags use a unique normalized-name catalogue and item assignments. Collection
  assignments are the stored union of their own item tags, maintained in the same
  transaction as item changes. A link keeps one canonical address, at most once
  per collection.
- Guides use ordered sections with optional descriptions of at most 500 characters;
  each section contains at least one web link or collection reference.
- Stale reorders and edits are rejected (409) instead of overwriting concurrent
  changes.
- Malformed import rows produce per-row errors, never silent partial
  corruption.
- A link's title is never an input when saving or editing; its address, title,
  target never changes after saving. Section titles and descriptions are
  editable (ADR-0076). The planned owner-approved redirect workflow is the
  sole URL-update exception (ADR-0029), requiring a recorded explanation; generic
  PUT/PATCH URL editing stays unavailable.
- References never inherit direct shares, link access or publication. A contributor
  can reference a readable collection in the source's hub, then tag, reorder or
  remove the reference without access to its target. Confirmed target deletion
  removes the owner's incoming references and keeps their sections' headings;
  deleting a source never deletes its targets.
- Export expansion is one level deep and separately authorized, so cycles can't
  recurse and private content can't leak.
- Verification sends nothing until the person chooses to; an interrupted action
  continues after verification only for the account it belongs to.
- Suspended sessions are denied and held content is restricted on every read,
  list and export path. Operators gain no private-content access; actions and
  their audit commit together; recovery never revives old sessions or role
  grants. Invitation acceptance starts from the emailed link, creates an
  account only with explicit consent, and grants no role until a fresh,
  invitation-bound email code is verified. Sensitive actions need recent completed
  authentication; enrolled protection applies after the invitation email code.

## 2. Data

### Hub Model

A **person** (the account) has a **username** and a name. Their **hub** is
their publishing space — like My Drive in a Google account, or a channel on
YouTube — with its own **name**, optional **description** and **@handle**
(ADR-0018). A person has at most one hub, created explicitly or when they first save a link
or start a collection; someone who only reads or contributes by invitation
needs none. Collection bookmarks belong to the person and require no hub. Imports
need owner authority and, like any first collection, create the missing hub
(ADR-0069; the hub stays hidden until a collection is committed into it). The account
menu always offers Hub, with explicit creation when absent. *(Changing, approved 14 October 2026,
[ADR-0069](docs/engineering-decisions/0069-hubs-come-with-the-first-collection.md):
no empty hubs. A hub is created only with the first collection; sign-up and Create hub
stop creating one, and those places invite starting a collection instead.)* The hub owns every collection in it and its subscribers, and is the
face wherever those appear: its page reads "Hub name" over "@handle". People act
as themselves — commenting, contributing, invited by email — and appear by their
username as plain text; a person has no page. Hubs live at `/@handle`; usernames
and handles are separate namespaces, and the app's route words are reserved. Permanent identities are
immutable ids, so renaming breaks no link. A hub is never transferred (its
owner's fingerprint); collections are. Others **subscribe** to hubs; people
aren't followed. No memberships or organizations (ADR-0017, rejected).

### Collections And Items

A **collection** is an independent container with a title, description, tags,
sharing, publication and discussion. Collections never nest; one collection
can only *reference* another. Its **items** are ordered; an item's kind is
decided by how it was added, never by inspecting a URL:

- **Link**: a public web address. Its title comes from the page and is never
  typed.
- **Section** (a heading): a text label that groups the items below it,
  without creating a separate collection or permission boundary. Optional plain-text
  context is limited to 500 characters; every section has at least one web link
  or collection reference.
- **Collection reference**: points to another collection by its permanent id,
  within the same owner's hub. Source owners and contributors may add it when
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

Roles come in two separate scopes (ADR-0013):

| Role | Scope | Can |
| --- | --- | --- |
| Owner | Their hub and every collection in it | Everything |
| Contributor — "Can contribute" | One collection | Change its content; never publish, share or delete |
| Viewer — "Can view" | One collection | Read |
| Operator, Admin | The service (`/manage`) | Run the service; never read private content |

Contributors and viewers are a collection's **collaborators**, invited by name;
unlike a share link, their access can't be forwarded.

Per collection, everyone who can change its content is a **contributor** (the discussion
badge, attribution). The collection's **creator** is a record of who created
it, kept through transfers, never a role. "Curator" names the professional
account type, not a role.

### Backend Authority

The API decides every rule, permission and derived state; the web and the
browser extension are replaceable surfaces, and hidden controls are never a
permission. Access to a collection resolves per collection, strongest first:
owner → direct share → active share link → published. Anything else is "not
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

Browsers use cookie sessions; API clients and the extension use bearer tokens.
Every client goes through the same authorization; Curator API keys (planned)
are scoped, revocable and rate-limited per plan.

### Privacy

- Email addresses are never public. People appear
  by username or name as plain text, with an optional public connection to their hub. Invited
  collaborators’ email addresses are visible only in the owner’s access list.
  Person references use immutable user IDs and current usernames (ADR-0018).
  Usernames are stored lowercase (3–20 ASCII letters/digits, single internal
  hyphens); case and hyphens never distinguish availability. Dots are invalid,
  and app names such as `share` reserve every hyphen variant (ADR-0026). Overlong
  drafts can receive a backend-checked shortening suggestion with a four-character
  hash suffix; users explicitly accept it before saving.
- Saved links must be public addresses; link previews are text only and never
  make readers' browsers contact linked sites.
- Activity records hold ids, never names, emails or authored text.
- Analytics (planned) count in aggregate, never per reader.

### Auditability And Retention

- Every change to a hub's content and settings is recorded as an activity
  entry under the attribution contract; every operator action is
  audited with its reason.
- A complete audit logging strategy and redesigned audit experience are deferred
  to their own milestone after fundamental operations. Existing recording and
  History remain in place; they do not imply a complete audit system. Wide event
  logging has a separate later milestone (§5;
  [ADR-0020](docs/engineering-decisions/0020-logging-after-core-operations.md)).
- The interim [core audit slice](docs/engineering-decisions/0021-bounded-audit-effects.md)
  captures publication, share-link, direct-access and transfer state changes and
  distinguishes no-op commands. The audit reader shows recorded effects/results;
  older entries retain unknown details. Full audit strategy remains deferred.
- Import drafts expire after 30 days; account deletion has a 14-day grace
  period; exports are never stored.

## 4. Out of scope

- Mobile apps.
- Authored rich content, a document or course builder, and uploaded or hosted
  media. A collection is a description plus sections and links; media is
  linked (an unlisted video, a recording), never uploaded. A course builder
  would need an editor, storage and teams, which the individual-scoped ns
  series deliberately excludes.
- Organizations, teams and hub memberships (ADR-0017, rejected). Collaboration
  is per collection; GitHub-style organizations only if ever needed.
- A separate saved-items list: reusing someone's link is Add to my collection.
- Billing, until Curator accounts are built and priced.

## 5. Delivery

Nothing is deployed; everything built runs and is verified locally. The API
(NestJS, `/api/v1`) is the product authority.

| Module | Web | API |
| --- | --- | --- |
| 1.1 Saving links | Built | Built |
| 1.2 Bulk import (reviewed drafts) | Built | Built |
| 1.3 Collections: reading, details | Built | Built |
| 1.3 Section authoring and descriptions | Built | Built |
| 1.3 Item reordering | Built | Built |
| 1.3 Other item organization and references | Not yet | Built |
| 1.3 Attribution and history | Built | Built |
| 1.4 Link metadata (title, description, site name) | Titles and inline details | Built |
| 1.4 Item details routes | Built | Built |
| 1.4 Preview cards, notes | Planned | Planned |
| 1.5 Sharing, publishing, transfer | Built | Built |
| 1.5 Access requests, targeted invitations | Planned | Planned |
| 1.6 Discover | Built | Built |
| 1.6 Saves, shared with me | Not yet | Built |
| 1.6 Search: Discover and in-hub | Built | Built |
| 1.6 Subscriptions, your home | Planned | Planned |
| 1.7 Discussion | Built | Built |
| 1.8 Notifications | Invitations only | Invitations only |
| 1.9 Manage | Core built; extensions planned | Core built; extensions planned |
| 1.10 Download and export | Built (one collection) | Built |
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
3. **People and hubs** — done: separate usernames and optional
   hubs created explicitly or on first ownership, with independent names and @handles
   ([people-and-hubs](docs/design-docs/people-and-hubs.md)). Subscriptions remain
   in the home/subscriptions slice below.
4. **Collaborators and routes** — done: collection roles are **viewer** and
   **contributor**; items open by `?item=<id>` on `/c/<collectionId>`,
   including native links and authorized reads beyond the first page.
   [Implementation and verification](docs/exec-plans/completed/deliver-collaborators-and-routes.md).
   Preview cards, notes and item editing remain in their later milestones.
5. **Manage** for the hub owner (§1.9) — core built; remaining extensions in
   [manage-workspace](docs/design-docs/manage-workspace.md).
6. **Bulk import** (§1.2) — built;
   [deliver-bulk-import](docs/exec-plans/completed/deliver-bulk-import.md).
7. **Notifications** (§1.8) —
   [notifications](docs/design-docs/notifications.md).
8. **Your home and subscriptions** (§1.6) —
   [hub-home-and-following](docs/design-docs/hub-home-and-following.md):
   subscribers, collection bookmarks/saves and meaningful hub engagement counts.
9. **Link previews and notes** (§1.4), with Add to my collection.
10. **Remaining web organization and downloads** (§1.3, §1.5, §1.10) —
    item/reference editing and export. Sections, reordering, contextual sharing,
    publishing and transfer are built; the Share popup links to WhatsApp, X,
    LinkedIn and Email, and site sharing lives on `/about`.
11. **Account** (§1.11) — controlled email change is backlog; standard profile edits exclude email and user UUID. Passkeys, confirmed Google onboarding/sign-in, authenticator-app codes and protected recovery are built.
    Hub-handle changes with a 30-day cooldown and permanent retirement are built
    (ADR-0043). Self-service deactivation/recovery and deletion/cancellation are
    built (ADR-0033/0040).
12. **Browser extension** (§3).
13. **Targeted sharing by invitation** (§1.5).
14. **Shared Hashikome identity** (§1.11) — `docs/design-docs/identity-sso.md`.
15. **Audit logging strategy and redesign** — dedicated milestone after the
    fundamental product and service operations above are complete. Start from
    investigative needs and an inventory of real operations; settle event
    semantics, evidence, access, integrity, retention and the reading experience
    together. Existing activity/attribution and operator recording continue;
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
with handles resolving hub pages only. Collection slugs and their transfer
conflicts are removed; IDs and URLs survive ownership transfers while current access policy
still applies. Implementation and evidence are recorded in the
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
deferred; current imports use existing publishing and access controls.
