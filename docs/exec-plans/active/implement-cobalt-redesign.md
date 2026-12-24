# Implement the cobalt redesign (Track W3, phase 1)

This ExecPlan is a living document. Maintain it according to `PLANS.md`.
Keep `Progress`, `Surprises & Discoveries`, `Decision Log`, and
`Outcomes & Retrospective` current as work proceeds.

## Purpose / Big Picture

After this plan, a signed-out visitor can land on the redesigned home page,
press **Start a collection**, name one idea, paste its first link, confirm their
email once and arrive in a live collection that tells them what to do next. The
same visitor can sign in or create an account on redesigned screens, read any
collection in the new reader, save further links through one dialog, and edit
their collection in one workspace. Light and dark both use the locked cobalt
tokens in `DESIGN.md` ([ADR-0067](../../engineering-decisions/0067-cobalt-visual-system.md)).

Observe it by running the app locally (`docs/runbooks/local-development.md`),
walking home → Start a collection → code → landed collection → Edit, in both
appearances and at 375 px and 1440 px wide.

Phase 2, a separate plan written once this one ships, carries the same system
to every surface not redesigned here: the avatar account menu, Share and
invitations, notifications, Settings and account, Support and Manage.

Designed in final state but built after this plan, each as its own slice:
Discover search (hubs and collections) and popular-tag filters (`PRODUCT.md`
§1.6), Discover sections and tabs (Everything, Popular this month by saves and
subscriptions over 30 days, Newest, Hubs with hub cards and Subscribe), hub search,
subscriptions with per-hub bells and the Subscriptions tab, hub subscriber and
collection-save counts, saving collections (Save on a collection and the Saved
tab; the API exists), Shared with me (API exists), Join a community and the Communities tab
(ADR-0050, paid curators), partner hub credit and the hub Partners tab
(ADR-0068, since dropped), hub
Communities and Contributors tabs, public profile tabs for saves, subscriptions and
communities (opt-in), and private-collection allowances (monetization).

## Progress

- [x] (2026-10-14 21:30Z) Locked the visual system: ADR-0067, `DESIGN.md`
  tokens and contrast evidence (commit `57c934d`); design-audit lock passed with
  no P0–P2 findings.
- [x] (2026-10-14 21:30Z) Approved the Round 2 boards and the three Start a
  collection product changes (owner, 14 October 2026); recorded in `PRODUCT.md`
  §1.1 with this plan.
- [ ] M1 Tokens and shared primitives (completed 2026-10-14: `@theme` from
  DESIGN.md with legacy `--text-row`/`--radius-tag` aliases, blue text moved to
  `link`, pill buttons at 40 px with 32 px text buttons and 44 px coarse,
  fields with 12 px radius and focus glow, shared elevation (the 80rem shell waits for M3/M4),
  header with Discover, About, Sign in and Start a collection (to `/capture`
  until M5); remaining: segmented filter, radio cards and Component-states
  coverage, applied as each screen is rebuilt).
- [x] (2026-10-14 22:40Z) Designed Discover (browse, search results, no
  results), the hub homepage for visitors and owners (Your home tabs, Saved,
  Subscriptions, no hub) and the person profile, in final state.
- [x] (2026-10-15) M3b first pass (`fe5c251`): Discover cards, hub band and
  rows, profiles with contribution summaries, Start a collection prompt, API
  hub mark, footer removed.
- [x] (2026-10-15) M3b completion (owner, 15 October 2026: ship the full screens; build
  small gaps now, fake-door big ones). Build now: save counts on cards and the
  hub's collection saves; Discover tabs (Everything, Popular, Newest, Hubs),
  Popular this month (saves over 30 days), Hubs worth subscribing to (hub
  listing API), See all links; popular tags and tag filtering; hub
  Contributors tab; owner Shared with me and Saved tabs; profile Saved tab by
  choice with its Show what you follow toggle. Fake doors (record interest in
  `feature_interest`, say it is on the way): search, Subscribe, Join a
  community, hub Communities and Partners tabs, owner Subscriptions and
  Communities tabs, the Subscriptions and Communities toggles. Subscriber
  counts stay hidden until subscriptions exist.
- [x] (2026-10-15) M2 Backend contracts: link notes (create, edit, clear;
  links only; 280), comment `sectionId`/`itemId` with scope refs on reads and a
  2,000-character limit (matching the DB CHECK), `newCollectionPublished` on the
  account and session (capture defaults to it and remembers explicit choices),
  trigger-maintained hub `collection_count`/`published_collection_count`, public
  hub pages and profile bylines only with a published collection (owner
  excepted), and imports creating the missing hub. Migrations
  `20261014220000_redesign_notes_comment_scope_hub_counts` and
  `20261014221000_hub_updated_at_ignores_counts`; spec
  `apps/api/test/redesign-contracts.e2e.spec.ts`.
- [x] (2026-10-15) M3 Home and About: cobalt band pages with the header
  joining the band (`body:has(.brand-page)`), the route diagram (wide and
  phone), "How to read a collection" from the real preview with numbered
  annotation markers, the three ideas, Guides worth following from Discover,
  About's saved-and-forgotten visual, steps and help cards; the kitchen-garden
  fixture (8 verified links, descriptions from page metadata) replaces Ada's and
  the About collection; the typing questions are gone. Browser tests updated.
- [ ] To document in the docs-cleanup pass (owner: implement first, document
  later): home/About copy and structure (supersedes parts of ADR-0063 and
  `web-product-experience.md` landing text), removal of the About collection and
  its `/about?item=` links, landing questions removed, header About link and
  Start a collection; the Guides worth following ranking (completeness, then
  saves, then latest update; owner decision 15 October 2026) in `PRODUCT.md`
  Discover requirements; the footer removal (supersedes ADR-0063's footer
  link); the API hub mark (DESIGN.md palette and an ADR); Discover, hub and
  profile layouts (`web-product-experience.md`, PRODUCT.md §1.6). From M5:
  the registration contract (`email-registration/confirm` and
  `google-connection/register` take an optional `name`, no longer `hubName`;
  the Google preview returns `name`) in the auth design docs and ADR-0069's
  follow-up; `/start` (and `/start/<id>` drafts) as the first-collection route
  with `/capture` forwarding signed-out visitors; docs that still describe
  "Start with a hub" at sign-up or "Save your first link"; the code screen's
  "It works for five minutes" (the boards say 10; codes expire after 300 s).
- [x] (2026-10-22) M4 Collection reader (desktop and phone), to the "Collection",
  "Discussion: comment states" and phone boards: full-width page with the hub
  tree sidebar (sections follow the reading position; Search this hub is a fake
  door), cobalt band (crumb on phones, tags then "+N more", contributor stack,
  "Updated · N sections · N resources", Share and Edit), sections that read
  straight through (no folding; sticky chips on phones), open items with the
  note card, "Added by … on …", Copy link and Discuss, the Next in hub card and
  "Made with Ntumie", and a sticky Discussion with All / Answered, a one-line
  prompt that opens in place, avatars, "On <section>", About (follows the
  section in view), the attached item and a counter near 2,000. Backend: one
  `GET /collections/:id/outline` read (hub, collections in order with
  sections, next; visitors see published ones plus the current), discussion
  `total` / `answered` counts and `?answered=true`, collection section and
  resource counts. Fixed the copied-item reload that sometimes landed closed:
  `replaceState` now passes null state so Next.js keeps its router in sync.
- [x] (2026-10-28) M5 Start a collection, sign in and sign up, to the "Start a
  collection", "Landed in the new collection", "Sign in and create an account"
  and phone journey boards. `/start` keeps the draft (name, first link with its
  title preview, note, Published/Private radio cards) in the encrypted draft
  cookie across the three steps, with the step bar and an editable summary;
  signed in it creates straight away. The code screen has six boxes over one
  real input, "Resend in m:ss" and the board's mismatch error. The new
  collection lands with "Collection created", the live panel, "+ Add a
  description", owner meta (published state, no "0 sections"), the owner's empty
  discussion text, "Add a note" on the item, and "Keep building it" until three
  links or a section. Auth screens use one 400 px column under the cobalt header
  (520 px for Start). Sign-up asks for an optional name and never creates a hub;
  the API rejects `hubName`. Deviations the owner has not yet ruled on: the
  Private card omits "[N] private collections" (no data source); "five minutes"
  instead of 10; sign-up keeps a "Confirm your email / Send code" step and the
  passkey step shows for every address (it cannot know which have passkeys
  without revealing accounts); Discuss stays on every link, the
  owner's own included, beside "Add a note" (owner ruling 2026-10-28: anyone,
  owner included, may start a discussion from an item; the landing board's
  omission is not followed). `start` is now a reserved username and top-level path.
- [x] (2026-10-28) M5b Free private allowance (owner decision: 3), backend and
  screens together. `FREE_PRIVATE_COLLECTIONS` (default 3; test runners raise
  it) is enforced in one place (`private-allowance.ts`, hub row lock) on create,
  Start and Save a link, edit/unpublish to private, transfer (recipient) and
  queued private imports; existing over-limit collections are kept; nothing is
  ever published or deleted to make room. `GET /collections/private-allowance`
  (signed out: the limit). Screens: Start's Private card ("Free accounts
  include 3 private collections." / "N of 3 left" / at the limit disabled with
  "Make one public" and a "More private collections" fake door,
  `private_collections`), Save a link, the unpublish confirmation and import
  review; every path maps `private_allowance_reached` to a plain message.
- [x] (2026-10-28) Board fidelity pass (design-audit, then design-build): boards
  now kept locally in `ref/boards/` (rendered light/dark). Fixed: an opened item
  no longer scrolls the page past the title when it already starts near the
  top; "+ Add a description" semibold 40 px with space before the person row;
  item titles read across the column (no balanced wrapping); comment avatars at
  their size (the base `flex` basis overrode it) so answer heads stay on one
  line, with the answer's time kept for screen readers only; recent adds read
  "just now"; phone "Keep building it" is two full-width buttons and the live
  panel stacks; Discover and the reader leave out a zero section count. Found
  by the tests: Discuss on a second link kept the first link's section in
  "About" (the select now remounts per attached item).
- [x] (2026-10-28) Passkeys in email autofill (owner decision, the common
  practice): the sign-in email field is `autocomplete="username webauthn"` and
  starts a WebAuthn conditional request, so the browser lists this site's
  saved passkeys under the field; a "Sign in with a passkey" button covers
  devices without autofill. Both use the existing unbound path (no email, no
  credential IDs listed: nothing reveals which emails have accounts); the
  sign-in flow cookie is only replaced once a passkey is chosen, so opening
  Sign in never breaks a code or second-step flow in progress. Continue with
  email now sends the code straight away for sign-in and sign-up; the
  per-address passkey step (`/sign-in/continue`, board screen 3) is gone.
- [ ] Search plan (own milestone): the Discover search results board (hubs and
  collections for a query, tag filters, best match, no-results state) has no
  backend; write the ExecPlan before building.
- [ ] M6 Save a link dialog and the Edit workspace, as two slices.
  - [x] M6a Save a link (`ref/boards/render/r2-save.png`, `r2-save-phone.png`):
    one link per save (owner, 27 November 2026: as the board shows; two-link
    saves are removed), a dialog on desktop and a full-height sheet on phones,
    the same form as a page at `/capture` without JavaScript. Link with title
    preview; Collection as "New collection…" first, then choices with "You are
    here" for the current one and "Show all N collections"; Section and Tags;
    Note. A new collection adds Name, Description and Who can see it. API: the
    capture request takes `sectionId` (the link lands at the end of that
    section) and `collectionDescription`. Done 27 November 2026: the header
    opens it as an intercepting-route dialog with the current collection
    preselected; a save without a section lands before the first section, so
    "No section" means what it says (the form preselects the last section,
    keeping "add at the end" the default). The owner kept Description and the
    preview on phones, and chose the board's custom collection picker there
    over the phone's own list (prototype `prototypes/save-link-picker/`).
    finish-work moved the destination list into the API
    (`GET /capture/destinations`) and made a section save a single insert.
- [x] (2026-11-27) Tab icon (`c95130f`): the wordmark's `n.` on a cobalt square, chosen by the
  owner from four drawn options; ADR-0063 widened.
- [ ] Whole-product prototype (`prototypes/ntumie/`, git-ignored): every screen for every role,
  built from the Round 2 boards, with the page-width comparison, a route crawl and design-audit
  rounds, then the owner's journey review. M6b and M7 wait for its approval.
  - [ ] M6b Edit workspace (`r2-edit.png`).
- [ ] M7 Audit, browser acceptance, docs and release (push only here).

## Surprises & Discoveries

- Observation: link notes are designed in every save and item view but are not
  built (`PRODUCT.md` §1.4 "preview cards and notes Planned").
  Evidence: §5 Delivery row "1.4 Preview cards, notes — Planned".
- Observation: private-collection quotas do not exist yet; the boards' "[N] of
  [N] free private collections left" has no data source.
  Evidence: `docs/design-docs/monetization.md` "Billing, entitlements and
  private quotas are not yet implemented."
- Observation: the browser test "reader polish keeps tags, hierarchy and touch
  controls usable without JavaScript too" fails before any redesign change: at
  390 px with touch, `.comment-compose > summary` is "not visible" when tapped.
  Resolved in M4 (`dd25e6e`): the rebuilt discussion opens in place, Cancel
  closes it, and touch targets are 44 px on coarse pointers.
  Evidence: fails identically on commit `f893576` with the M1 web changes
  stashed (`bun tooling/verify-browser.ts --test-name-pattern 'reader polish keeps'`).
- Observation: "opens items beyond the first page at the ID address, preserves
  access and toggles inline (true)" fails intermittently before any M3 change:
  after `page.reload()` on a copied `?item=…#item-…` address, the item's details
  stay closed. Resolved in M4 (`dd25e6e`): `history.replaceState` passed Next.js
  its own state back, so its router kept (and later restored) the address
  without `?item=`; passing `null` lets it sync. 6/6 repeats green after.
  Evidence: 15 October 2026, six repeats each: 2/6 failed with the M3 web
  changes, 1/6 failed with them stashed, all at the same step and with the same
  error (`.item-context` "hidden").
- Observation: M1's first full browser run found four regressions, all fixed:
  the 80rem shell broke the landing/footer alignment test (shell width moved to
  the screen milestones), pill buttons overflowed at 200% zoom (labels now wrap
  except in the header), and the contrast test still expected `primary` as
  text (now checks `link` on canvas and `on-primary` on `primary`).
  Evidence: 107/114 pass, then 4/5 of the failing five pass after the fixes.
- Observation: comments accept 2,000 characters in three places: the API DTOs,
  the web form and a database CHECK.
  Evidence: `apps/api/src/modules/comments/dto/comment.dto.ts` `@MaxLength(2000)`;
  `apps/web/src/components/comments.tsx` `maxLength={2000}`;
  `0_init` migration `collection_comments_body_check` (≤ 2000).
- Observation: capture already accepts a collection name and a `new`
  destination; the `first` destination refuses accounts that already own
  collections (`capture_destination_required`).
  Evidence: `apps/api/src/modules/collections/capture.service.ts`.

## Decision Log

- Decision (owner, 6 December 2026): Discover is in the bar on every signed-in screen (beside the +)
  and is one page for finding something to read or follow: a search field, and tabs (Everything,
  Popular, Newest, Hubs) in the selected style. Everything shows Popular this month, Hubs worth
  subscribing to (with Subscribe) and Newest collections, each with See all. Search keeps PRODUCT.md
  §1.6 (hubs first, collections by best match with the words marked, a removable tag filter, popular
  tags when nothing matches). Only Public collections appear. Hub search's "Search Discover" carries
  its words there. Signed-out Discover and Communities are later rounds.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): one search language, hub search's, everywhere. Discover's field
  is the same field as Search this hub (one component in code: squared, the search icon, the / key),
  with the same results as you type: a count, grouped (Hubs, then Collections by best match), matched
  words marked at a word's start, a line saying why a result matched (its hub, a tag, its
  description, a link in it), the arrow keys and Enter. "See all results for …" at the foot, or Enter
  with nothing highlighted, opens the full results page; nothing matching shows one line and popular
  tags.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): Discover borrows YouTube's home layout. The search sits in the
  bar's middle (placeholder "Search"); the page has no visible "Discover" heading, since the bar
  already says where you are. Under it, one row of topics: All, Hubs, then the most used tags,
  scrolling sideways with Previous ‹ and Next › at its ends and the chosen topic brought into view;
  the order (Popular this month, Newest) is a separate control at the row's end where a list has
  one. A signed-in reader with saves sees **For you** first: public collections sharing tags with
  their saves, each saying "Because you saved …". Collection cards carry Save (the hub's name and
  Save on the last line; "Yours" for your own). No "Best match first" hint on results. Not taken: a
  side menu, big thumbnails, one endless feed.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): Manage for the service's staff. Operators and admins see a
  **Service** group below their own Manage sections (or alone, with no hub): Accounts, Holds,
  Analytics, Staff (admins only) and Service log; the account menu marks Manage "Staff".
  **Accounts:** one search (name, username, email, hub handle, ID); rows show status only when it
  isn't Active and open in place with the account's facts and actions (Suspend, Deactivate,
  Reactivate, Sign out everywhere; admins also Schedule deletion). Every action names what it does,
  takes a required reason, and asks "Confirm it's you" when the sign-in is over 5 minutes old;
  reactivating warns that links and shares work again. Operators get no actions on staff accounts;
  admins can't suspend admins; a refused attempt is logged. **Holds:** paste a link or ID of a
  public collection, see it as the public does, Hold with a reason; held rows keep only the ID,
  reason, who and when, with Release. A hold, or a suspended or deactivated owner, takes the
  collection out of sight for everyone but its owner. **Analytics:** service-wide share counts by
  what and where, with Refresh. **Staff:** people with their roles, Remove access, and invitations
  (Invite as operator, Resend, Cancel). **Service log:** the audit log's form with the actor always
  named, the reason on the row, denied attempts standing out. No private-content access, no
  impersonation, no permission builder, no report queue. Personas: Halima (operator, no hub) and
  David (admin, keeps Plain money). Also: on Access, the search comes before the collection filter,
  as on the audit log.
  Docs to reconcile: service-operations.md, manage-workspace.md.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): saves are private, as bookmarks are on YouTube, Instagram, X
  and Medium: a save notifies no one and never names who saved. Owners see counts only: on the
  collection, on Discover cards, and an unnamed weekly line in What's new. Subscriptions still
  notify by name (following a hub is not private; Manage › Access lists subscribers). Settings ›
  Notifications' "Saves and subscribers" becomes "New subscribers". Also from the walk and review
  notes: a held row shows what the public saw when it was held (title, hub, size, ID) with the
  reason, who and when; an account's actions sit in their own Actions section, least to most severe
  (Sign out everywhere, Deactivate, Suspend, Schedule deletion). Docs to reconcile: notifications
  (PRODUCT.md), service-operations.md (holds record the public title).
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): Analytics and the Audit log are one page each for hub owners and
  the team, each person seeing what is theirs (supersedes the separate Service log and the team-only
  Analytics). **Analytics:** an owner sees their hub (views, link clicks, saves, new subscribers, with
  the change from the period before; one chart; top collections; where readers come from; the links
  readers open most; subscribers gained and lost), filtered to one collection from its toolbar; counts
  only, under 5 reads "fewer than 5"; the team also sees the service's share counts. **Audit log:** the
  Service log's form for everyone: who always named, the reason on the row, refused attempts marked;
  the team's events appear for the team. Rows that open in place carry a chevron and no Close button.
  The account menu shows the person's team role instead of "Staff". On phones nothing wraps: every row
  of tabs, sections or pills scrolls sideways (Soko's tabs, Material's scrollable tabs), the chosen
  item in view and a fade on the side with more. Team puts Invite first. Open: the team roles' names
  (Operator or Moderator) and what each role sees in the Audit log.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): the team's two roles are **Admin** and **Moderator** (Operator
  retired). The Audit log is scoped by role: an admin sees everything the team does; a moderator sees
  the team's account and hold actions and their own events, not Team management; every person sees
  what the team did to their own account or collections, signed "The ntumie team" without naming the
  person, and a hold or release on their collection also reaches Notifications (always on). An event's
  details carry no raw event (support tools have that). On phones Manage is one continuous tab row,
  no group heading. Docs to reconcile: service-operations.md (roles, owner notice, the log's scopes),
  tenancy-and-access.md (role names).
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): one popup for every action, the shared card Manage access and
  Delete use: a bar with the action's name and ×; a bold question naming the thing and one sentence on
  what happens; the fields (a reason when the team acts); an error under them; Cancel and the action's
  own verb at the right, red when something is lost or taken away (Delete, Suspend, Remove access,
  Revoke, Hold), blue otherwise; popups whose changes apply live (Share, Manage access) have no Done
  (owner, the same day: their action, Copy, and the bar's × are enough; Done only where nothing else ends it).
  "Confirm it's you" is the popup's second step, the action then runs once. Nothing confirms inside
  the page any more; quick undoable actions act at once with Undo (Hide a comment, Turn off a link,
  Save, Subscribe, Leave out in an import's review). On a phone the popup is a bottom sheet.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): the redesign is not finished until the signed-out side is
  designed in H too, before lock, in this order: (1) the landing page and About; (2) Start a
  collection, sign in, sign up and sign out; (3) Support and a person's public page; and a public
  collection, a hub and Discover as a signed-out visitor sees them. Step 1 is built
  (prototypes/ntumie-redesign/h-document/public.js, a "Visitor, signed out" persona): the live pages'
  words and both drawings, as kept on 30 November; the cobalt band is the header and runs on into
  the hero (28 November); below it, H's frame and cards; in dark the band deepens to its own
  cobalt (proposed, the light-first decision's open item). What step 1 links to that has no
  signed-out form yet says so in a toast. Sign out (the account menu) lands on the landing page,
  signed out, with "You're signed out." as a toast.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): each public page has one job. The landing page shows how to
  read a collection (the labelled sample; its three-ideas row, which repeated the sample, is gone).
  About shows how to make one: its three steps each sit beside a small piece of the real screens
  (Save a link, a link's note in Editing, Share), with the hero's sample links. Chosen over a
  collection's story over time and a page by kind of person. Docs to reconcile:
  web-product-experience.md (landing and About copy).
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): Ntumie is presented as Shikome Technology Limited's product, as
  HashiNet is. The public pages end in a footer: "© <year> Shikome Technology Limited" with Privacy,
  Terms, Help and Send feedback (support@ntumie.link, Ntumie's own support inbox; support@hashikome.com retired 7 December); signed-in screens have no footer (the
  product is used like a dashboard) and keep Privacy and Terms at the foot of the account menu.
  Privacy notice and Terms of service exist as stand-in drafts written from what Ntumie does, with
  the open points marked "to confirm"; a lawyer reviews them against Tanzania's Personal Data
  Protection Act before launch. About's "Who makes it" names the company, in Dar es Salaam, with
  hashikome.com. Docs to reconcile: PRODUCT.md (legal pages, the company), web-product-experience.md
  (footer), DESIGN.md at lock.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 7 December 2026): Ntumie signs in with a passkey first and the password as the
  fallback, then the authenticator app when set up (M1b's methods; email codes cost an email each
  time). Email only confirms a new account's address and resets a password. Every method is in
  Zitadel's session API (user, webAuthN, password, totp checks; checked in hashikome/auth); a one-time
  email sign-in was considered and dropped (Zitadel treats email as a second factor; auth's scope
  excludes it). Screens: Email, Continue; Choose how to sign in for every address (passkey, or
  password); Enter your password (with Forgot your password?); the authenticator; Reset your
  password; Create your account: Confirm your email, then your name and Create a passkey or a
  password. A wrong password and an unknown address read the same. Replaces the email-code sign-in
  settled the day before. Docs to reconcile: PRODUCT.md 1.11, email-verification.md,
  passwordless-security.md, identity-sso.md.
- Decision (owner, 7 December 2026): step 3 of the signed-out side is built in H. A collection, a
  hub and Discover signed out are the signed-in screens with the public pages' bar (Discover, About,
  Sign in, Start a collection). Save, Subscribe, a comment and Sign in on a refused page go to Sign in,
  which names the action and returns the person to the same page with it done (the 27 November
  decision); leaving sign-in drops it. Only people with access, or a missing collection, reads Not
  available either way. Help is one page of topics, each with its own address, reached from the
  public footer, the account menu's foot, Settings and sign-in's help; the emails link to it. Open,
  Paul's call: what support can do when every way in is lost; whether the signed-out collection, hub
  and Discover carry the footer (built without, as signed in); and "a person's public page" in the 6
  December step list, which the 5 December decision retired (a name links to its hub, else plain
  text), so nothing was built for it.
- Decision (owner, 7 December 2026): you read Help and you contact support. The page of answers is
  Help (#<person>-help[/<topic>]), and the links to it say Help (the public footer, the account
  menu's foot, Settings, sign-in's help); Contact support is how to reach a person: the page's last
  section (#<person>-help/contact), linked from its opening line, by email to support@ntumie.link or a
  reply to any email Ntumie sends. The emails read "Need help? Contact support.", linking the contact
  form (owner, 25 December 2026, the workspace's email standard).
- Decision (owner, 7 December 2026, replacing the same day's grouped rows): Help takes a help
  centre's layout (Google Account Help's) in Ntumie's design language, on Discover's frame: the
  search in the bar ("Search Help", answers in the product's search dropdown); Discover's chips on
  every Help page (All, Signing in, Your account, Your links, Contact support), the way back from any
  of them; All lists Popular questions, then each topic, as rows (the question and its first
  sentence); each question is its own page (#<person>-help/<question>) with its topic's questions
  beside it; Contact support is its own page. A help centre across Hashikome's products
  (hashikome.com) would group these per product; for now Help is Ntumie's own.
- Decision (owner, 7 December 2026): Contact support is a form, as Soko's: one message, no subject,
  sent to the support inbox with the person as Reply-To. Signed in, the reply goes to the account's
  address and there is nothing else to type; signed out, the person gives the address to reply to.
  The answers and sign-in's help link to it. Wherever the public footer shows, it sits at the bottom
  of the window on a short page, as on sign-in.
- Decision (owner, 7 December 2026): the password's three pieces match HashiNet's. Choose a new
  password, the screen the reset email's link opens ("For <email>.", New password, Save and sign in;
  then the authenticator when it's on). Settings › Sign-in and security gains a Password card: set or
  changed in place, never removed; the last passkey can't go while there's no password, so an account
  always keeps a way in; the authenticator guards password sign-ins; "Confirm it's you" asks for a
  passkey, else the password (and the authenticator's code). Three emails, to the workspace email
  standard: Confirm your email (the sign-up code), Reset your Ntumie password (the link works once, for
  one hour), and Your Ntumie password was changed (sent for every change). A password is at least 12
  characters, as HashiNet's. Prototype: h-document's auth.js, settings.js and emails.html.
- Note (7 December 2026, corrected the same day from workspace/plans/shared-identity, M1b): Ntumie
  keeps its own sign-in screens and connects them to Zitadel (hashikome/auth) through its session API;
  nothing moves to auth.hashikome.com, whose own sign-in serves the handbook and internal tools
  (passkey first, password fallback, Google). Settled the same day: passkey first, password fallback (the
  decision above). Align the screens with the session API's steps before the sign-in slice is built.
- Decision (Paul, 7 December 2026, recorded in workspace/plans/shared-identity, commits 2f474aa and
  a29f684; relayed by the workspace session): auth.hashikome.com (Zitadel) is Hashikome's identity
  provider and Ntumie one of its clients. Ntumie keeps its sign-in screens; its web talks only to its
  API, which calls auth server to server over gRPC (Zitadel's v2 APIs) for every account check. No
  single sign-on between products, ever (only internal tools share auth's own sign-in). One unbranded
  account behind the products: Ntumie presents it as its own; a passkey made on ntumie.link works only
  there. Nobody signs in with an unconfirmed email. Open: the steps around Zitadel's checks may live in
  a small sign-in service in hashikome/auth; Ntumie builds no copy of them meanwhile.
  docs/design-docs/identity-sso.md now says this.
- Decision (owner, 7 December 2026): Confirm your email never submits by itself; Continue does, and
  the field accepts a pasted or password-manager-filled code (as Cloudflare, GitHub and OpenAI do).
  Send another code waits 30 seconds after each send, with a countdown. The confirmation email carries
  a Confirm email button only (a link to Ntumie's own page with the user ID and code, Zitadel's url
  template). Opened in the browser that started the sign-up, the page confirms the address and carries
  on; anywhere else it confirms nothing and shows the code to type where the person started (as
  Claude's). Sign-up's step reads "Check your email", with the code field for the other-device case.
- Decision (owner, 7 December 2026): signed out, the bar carries the wordmark "ntumie."; signed in, the
  icon. The public footer stays one line, as it is.
- Decision (owner, 7 December 2026): a new account gets its own username, made from the name given
  (or the email's first part): lowercase letters and numbers, a number added when taken; it can be
  changed in Settings, and the first hub's handle follows it. Without a Gravatar, a person's drawn
  portrait (DiceBear notionists) can be shuffled in Settings › Account until one looks like them.
  Sign-in pages carry no logo above the form (the faint wordmark is enough).
- Decision (owner, 7 December 2026; relayed by the workspace session, confirmed here): the username
  "ntumie" is reserved for Ntumie's own account, no one person's: name "ntumie", the ntumie icon as
  its picture, admin@ntumie.link. It is the product's public voice, with a hub of official guides
  (@ntumie); admin work stays with people's own accounts, so the audit log names who did it.
- Decision (owner, 7 December 2026, replacing ADR-0017's rejection and ADR-0001/0018's "one hub per
  person, never transferred, no memberships"; the docs, ADRs and AGENTS.md invariants follow at the
  docs pass): hubs work as YouTube's channels. A hub has one owner and any number of managers; both
  keep its collections, settings and Manage; only the owner adds or removes managers, changes the
  handle, transfers or deletes it. Managers are invited by email (as moderators are) and accept. Ownership transfers to a manager
  of at least 7 days, who accepts; the old owner stays on as a manager. A person can own several hubs
  and manage any number. Managers comment as themselves, marked Manager. An owner transfers or
  deletes their hubs before deleting their account. The hub is the public face: its banner reads
  "@handle", with no owner's name (the "show your name" switch of the same day is withdrawn).
- Decision (owner, 7 December 2026): people switch between the hubs they run from their picture's
  menu ("Your hubs", with their role; "Start a new hub"), as a client product's workspaces; the logo opens the
  hub used last (with none, their own page). A hub's page looks to its owner and managers as it does
  to visitors (Share only); its left list keeps the person's Shared with me, Saved and Subscriptions
  beside the hub's collections, then Manage for those who run it. Manage is the hub's studio
  (YouTube's): Customization (name, picture, description, handle) and People (owner, managers,
  transfer) join Access, Comments, Analytics, Import, Export and the audit log. Your account keeps only
  the person's own settings: Account, Sign-in and security, Notifications, On this device.
- Decision (owner, 7 December 2026): Manage opens on an Overview (YouTube Studio's dashboard): the
  hub over the last 28 days (subscribers, views, saves), what needs someone (questions waiting, imports
  to review, invitations not accepted, a transfer waiting), the latest collections and comments. An
  invitation to manage lapses 30 days after it's sent; the owner can send it again.
- Decision (owner, 7 December 2026, from the review against what's settled): a hub's page is the same for
  its owner and managers as for visitors (Share only); Recent (Pick up where you left off) and What's new
  sit in the left list beside Saved and Subscriptions; every collection of the hub, private ones too, is
  in Manage › Collections (YouTube Studio's Content). A collection's byline names its hub ("From Kitchen
  garden notes"). Sign-in's links have no underlines.
- Decision (owner, 7 December 2026): the signed-out reading pages (a collection, a hub, Discover) carry no
  footer, as signed in. "A person's public page" leaves the step list: there is none (the 5 December rule,
  and a hub is the public face).
- Decision (owner, 7 December 2026, replacing the same day's email proof and 7-day wait, and the
  recovery codes): getting back in is only what Zitadel supports, the auth every product moves onto
  (workspace plans/shared-identity). Another passkey, or the password; no password, or forgot it: a reset
  by email. Lost the authenticator with no passkey, or every way in: support, once sure it's the person,
  removes the passkeys and authenticator in Zitadel and sends a password reset to the account's address;
  never on a message alone. No recovery codes, and no flow of Ntumie's own that auth can't carry.
  Confirming an address at sign-up is a code to type (no link); a password reset is a link (no code);
  invitations stay links. Everything short of a lockout is the person's own, in the app: a passkey or the
  authenticator app is replaced only from another one (the app with its current code; turned off only with
  a passkey), never with the password alone or by email; a forgotten password is the emailed link, the
  second factor still asked after; two ways in are advised, and a passkey suggested beside the app.
  Each product keeps its own Accounts (owner, 7 December 2026): its people, their hubs and how they sign
  in (read from auth), with only Ntumie's own actions: suspend from Ntumie, lift it, sign out of Ntumie.
  What changes the account itself (deactivate, reactivate, delete, reset a sign-in, change an email,
  sign out of every product) is auth's console's: a product's key that could change accounts would reach
  every account on auth (workspace plans/shared-identity, 11a6f3d). The service's team: Admin
  (everything), Manager (accounts, holds, moderators), Moderator (holds); nobody acts on their own account
  or anyone at or above their role. Three names in every product (owner, 7 December 2026): Accounts
  (every account, never "Users"), Team (the service's staff), People (one hub's members). Hubs stay
  Ntumie's when accounts move to auth: Service › Hubs (admins and managers) finds a hub and holds or
  releases it whole (its page and public collections), and admins release a handle; Service holds the
  content (Reports, Hubs, Holds): a hub here is published content, not a customer as a client product's
  businesses are (it would move out only if hubs became paying customers); Accounts and Team are items of
  their own, grouped under Platform › (Accounts, Team), as HashiNet's; the Audit log stays the list's
  last item, since everyone has one. Holding a whole hub is a manager's or an admin's; a moderator dismisses a hub's reports or
  passes them to a manager. Manage's list reads:
  Overview, Analytics, Hub ›, Tools › (Import, Export), Service ›, Team, and the Audit log last (it's a
  record, not a tool). Support says
  "We usually reply within two working days." Deleting an account, the person's own or an admin's,
  waits 30 days (PRODUCT.md's 14 changes at the docs pass). The emails' wordmark dot is a lighter blue
  in mail apps' dark mode.
- Decision (owner, 8 December 2026): the service has one Admin, the ntumie. account (named "ntumie.",
  username and handle "ntumie", admin@ntumie.link, which reaches the owner); everyone else on the team is a
  Manager or a Moderator, and nobody is made an admin. It owns @ntumie, the official guides' hub, which
  nobody reports. The deploy creates it if it isn't there (one idempotent step: the account as Admin, its
  hub, the official guides) and sends it an invitation to set up its sign-in (7 days; the step sends a
  fresh one if it lapsed); until then nobody can sign in to it.
- Decision (owner, 8 December 2026, before the lock): a hub starts and ends with its collections. Start
  a hub is Start a collection's page adapted (the hub's name, then its first collection, made together);
  only the owner deletes a hub, with its collections, confirming with its handle; it waits 30 days, out of
  sight and restorable; a hub's last collection goes only with the hub. The byline drops "From". Share
  works on every hub page and on About.
- Decision (owner, 8 December 2026, notes #41-#44): a reader's toolbar is the keeper's: the mode menu
  (Compact, Detailed; a keeper adds Editing), then icons of one weight (Save as a bookmark, Report, Focus);
  a menu, never a toggle or a pair, so a third mode fits.
- Decision (owner, 8 December 2026, of three options, from YouTube's Share): Share shows the apps first,
  each its own logo kept in the ink's colour, then the link with the blue Copy as the main action; the
  apps' brand colours would make them command attention.
- Decision (owner, 8 December 2026, from the gate's walkthrough by reviewers): the account is unbranded
  everywhere in Ntumie: Your account › Deactivate or delete opens "your account settings", never a
  company-named account (the shared-identity rule). A manager passes a reported hub's handle to an admin
  (With an admin); holding or releasing a handle from Hubs, or holding from Holds, closes the open reports
  on it and tells the reporters. Team's role menu changes in place as People's, no reason asked; an old
  sign-in confirms it's you first (owner, 8 December: one rule for role menus). The Audit log keeps its scope line and "Where from" (how an owner spots a
  sign-in that isn't theirs); the team's refused attempts stay in the team's log, never an owner's;
  editors have one too. One wording for a hold: out of sight for everyone outside the hub, whose people
  still open it.
- Decision (owner, 8 December 2026): the design is locked. The lock audit of h-document found no P0 and
  four P1s (the dark red button's label, dark placeholders, faint field edges, the tag's remove target),
  fixed and re-checked clean; its P2 drift (the type scale, off-token sizes, radii and spacing) is tidied
  in each slice as its screens are built. The root `DESIGN.md` is rewritten from the locked tokens, with
  the timestamps rule carried over and the avatars rule rewritten for people (Gravatar, else a drawn
  portrait) and hubs (their picture, else a generated square); the build now goes in MLP slices, ordered
  by [build-redesign-in-slices.md](build-redesign-in-slices.md), which replaces this plan's M6b and M7.
- Decision (owner, 7 December 2026): a role changes in place, never by a new invitation: Team's role menu
  for an admin, the same selection list as People's, between Moderator and Manager only, changed at once
  and logged (8 December); nobody is made an admin in Ntumie (not a supported operation). No button ends in "…". Start a collection's
  "Who can read it" is the audience pill. A person's own account is deactivated or deleted in auth's
  console (its account settings, unbranded: 8 December); Ntumie's Your account page prepares it (Download your data, transfer the hubs you own). Import
  and Export stay in Tools.
- Decision (owner, 7 December 2026; the platform's model, workspace plans/shared-identity): invitations
  live in one backend table (hub, team and collection invitations, each with a type, its scope and a
  status; never hard-deleted; the auth account made only on acceptance). No Invitations page: each shows
  where the person will belong (People, Team, Manage access); waiting ones with Resend and a red Revoke;
  lapsed ones marked and kept 30 days; accepted and revoked ones drop out; an email search in Accounts
  also finds a waiting invitation.
- Decision (owner, 7 December 2026): in Save a link, choosing a collection or a section is a step inside
  the panel, as the audience pill's. Red stays for what shuts something or someone out at once, even if it
  can be undone; offers the other person accepts stay neutral. Team's invitations last 7 days, a hub's 30.
- Decision (owner, 7 December 2026, from the review round): a moderator keeps public content within the
  rules: Service › Reports and Holds; managers add Hubs, Accounts and Team; admins release
  handles. Reports are built, not a fake door: Report on a collection you read, a hub's page and others'
  comments; Service › Reports groups them by what was reported, and the team holds, hides a comment,
  dismisses or passes it on (a manager, then an admin for a handle: 8 December); the reporter is told the outcome; every step is logged. A hub hold
  reaches every collection of the hub for everyone outside it; its owner, managers and editors keep
  working, see why and are notified. A transfer dies with the manager it was offered to; seven days as a
  manager are counted from the date. Team's row action is Remove.
- Decision (owner, 7 December 2026, from a roles proposal raised in HashiNet's session): a hub has an
  Owner (one; everything, including deleting or handing it over), Managers (its people, settings and every
  collection; not deleting the hub or removing the owner; they invite editors only) and Editors (make and
  edit every collection in the hub, delete only those they made, no people or settings); a collection keeps
  Contributor and Reader. Hub roles never reset anyone's sign-in. People holds a role menu for the owner
  (Manager, Editor), changed in place as Manage access's.
- Decision (owner, 7 December 2026, of three tried): Save a link asks who can read a new collection with
  a pill under Collection that opens a step of its own in the panel (Facebook's and LinkedIn's
  audience), never cards nor a menu over the panel: never a popup on a popup.
- Decision (owner, 7 December 2026, from the walkthrough): a hub's page lists only its public collections,
  the same for everyone; a held collection leaves it, and those who run its hub see why and can't share
  it until it's released. Every row of tabs that scrolls sideways on a phone shows ‹ › where there is
  more. Running a hub sends two emails: an invitation to manage, and an offer of ownership, each with
  Accept. Your account › Deactivate or delete: Deactivate is reversible (signed out everywhere, what you
  own hidden, nothing deleted); Delete waits 30 days and is cancellable, after the hubs you own are
  transferred or deleted; both ask first and are confirmed from an email; Download your data on the way.
- Decision (owner, 7 December 2026): Manage's list reads as YouTube Studio's: Overview, Collections,
  Comments, Analytics (the daily work, YouTube Studio's order; Overview and Analytics adapted to each
  role), then Hub › Access, People and Profile (owner, 7 December: who's in the hub and how it looks) (Profile: the hub's picture, name, description, handle, was
  "Customization"; People) and Tools (Import, Export; the Audit log is the list's last item). People takes Team's layout (invite at
  the top right, the people, pending invitations, ownership). Groups in a side list are sections as
  a client product's, never headings or labels: an item with a chevron, one open at a time (the one holding the
  current page, until another is opened), its name bold while you're in it, its pages indented along
  a rule; on a phone their pages sit in the row of tabs.
- Decision (owner, 6 December 2026, later the same day): sign-in follows the company's sign-in pattern
  (a client product, HashiNet): no site header, one card centred, the wordmark large and faint at the foot, the
  footer strip, at their scale (a 26rem card, 40px controls in H's control shape); email and
  "Continue" only (Continue with Google removed, owner, 7 December), then for every address, as
  HashiNet, "Choose how to sign in" (Use a passkey, or Email me a code; "Signing in as … Change"; a
  missing passkey is said plainly, so the step never tells which accounts exist), the no-password and consent line as one small paragraph, and "Need help
  signing in?" behind a rule. Check your email never reveals whether an account exists ("If <email>
  can sign in, a code is on its way"), one code field, "Expires in 10 minutes", "Send another code",
  and "No email? Check your spam folder, or use a different email." Replaces the band-headed column.
  Docs to reconcile: PRODUCT.md 1.11 and the identity docs (Google sign-in and sign-up leave the
  product's sign-in; whether the backend keeps Google for existing accounts is to decide).
- Decision (owner, 6 December 2026): step 2 of the signed-out side is built in H (auth.js): Sign in,
  Create your account and Start a collection keep the live app's words, steps and rules (email code,
  no password; Google; passkeys; a protected account finishes with its own factor; ordinary sign-in
  never creates an account; an existing address on sign-up or Start signs in), as one centred
  column under the cobalt band with the public footer. Start's visibility is the product's three
  settings (Public, Anyone with the link, Only people with access). New: a consent line under each
  first step, "By continuing, you agree to Ntumie's Terms and Privacy notice." The Privacy notice and
  Terms are drafted from Shikome Technology's drafting standards (Product Terms of Service and
  Product Privacy Policy frameworks). Docs to reconcile: PRODUCT.md 1.11 (Start's visibility choice,
  the consent line), email-verification.md.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026): the public pages connect to the signed-in ones. Signed out,
  they use H's own bar (the mark alone, then Discover, About, Sign in; Start a collection only where
  no hero offers it), and the brand's blue becomes the hero as a rounded card on the page's frame
  (its own deeper cobalt in dark), chosen over the cobalt band, H's bar over a full-width blue hero,
  and no blue at all. Sign-in, sign-up and Start sit in H's card. Signed in, the public pages follow
  sign-in (H's bar with the person's picture). The footer is one slim strip (HashiNet's and
  a client product's). Start a collection asks for the first link only (the name optional, who can read it
  one line, Public by default). This replaces the 28 November cobalt band header and the 30 November
  "light presentation" baseline for the public pages. Docs to reconcile: web-product-experience.md,
  web-interface-system.md (header), DESIGN.md at lock.
  Date/Author: 2026-12-06 / owner
- Decision (owner, 6 December 2026, last word): About is a short signed note from Paul to the person
  reading, on the hero's own two columns (no card): the letter under the hero's words, signed small,
  and "The longer story" under its picture, linking to his Ntumie project page
  (namestarlit.com/w/ntumie) and his LinkedIn post; no story structure. Superseded the same day:
- Decision (owner, 6 December 2026): About tells how Ntumie began, as one document sheet under the
  hero (the way Ntumie shows a guide), drafted with Codex from Paul's own notebook posts and LinkedIn
  post on namestarlit.com, following a story's arc (a scene, the want, the obstacles, a first try, the
  name, what a collection is for). Earlier the same day: About tells where Ntumie comes from, in Paul's first person and
  signed (his name linked to namestarlit.com), after the hero: the bookmarks that became a
  72-page document, LinkHub, the name ("ntumie link"), the launch on 12 October 2026, and Shikome
  Technology and the bonfire; its dates beside it. It replaces "How a collection comes together"
  (people learn that by using it) and the Support and "Who makes it" cards (the footer carries both).
  Signed with Paul's own signature (from his photo; it takes the ink colour in either theme), his
  name and Dar es Salaam, Tanzania. Docs to reconcile:
  web-product-experience.md (About).
  Date/Author: 2026-12-06 / owner

- Decision (owner, 6 December 2026): Import and Export are separate Manage sections, each one job.
  Import is a flow of steps (Upload · Review · Done) under one pinned header ("Import · Step N of 3",
  the title, the step's actions): a start screen asking where the links are (a button each for
  Chrome, Edge, Firefox, Safari and CSV, showing how to get the file) above one drop area; browser
  bookmarks and CSV only, no TXT (no list of past imports; an unfinished import is one notice, finished ones are in the
  Audit log), a summary of what was found before anything is added, a review where what needs
  attention never blocks the rest and one Import button, and a done screen with where the links went
  and Undo import. Manage › Export takes all collections or chosen ones (picked in one search field
  with chips, so it scales to many), and, only when the chosen ones reference others, "Include N
  referenced collections" (one level, those you can open), in the order people need them: an Excel workbook
  (the default: to read, review or pass on; an overview, then a sheet per collection, as the LIMS
  results export is laid out), Browser bookmarks (into a browser, or for a friend to import),
  Markdown (for notes apps: zipped and linked to each other when several) or CSV (back into ntumie or
  another tool: always one file, descriptions once). Bookmarks
  and CSV carry what the person added (collections and sections with their descriptions, links, tags,
  notes) plus each link's title as a label, never a page's fetched description, and import back
  without loss. Import fetches each page's title and description as Save a link does, using the file's
  title only when a page can't be reached; a folder without a matching collection can become a new
  one, and missing sections are made. A collection's own Export (PRODUCT.md's Download, in its
  toolbar) is for its owner and contributors only, since the curation is theirs (readers read, save,
  share the link or print the page); it is for reading, simple and fast: PDF first, Word, Markdown, the
  collection as it is, one file; a collection it references stays a link, and one the reader can't
  open is a notice that reveals nothing. A full backup is the person's, not the hub's: Settings ›
  Account › Download your data (as Google Takeout) zips their collections, comments, saved,
  subscriptions, account details and audit log. Small exports download at once; a big one is prepared
  and emailed as a link that opens only for the person who asked, signed in, for 7 days, and is then
  deleted; Recent exports lists only those that still work (an expired one leaves the list, since
  you can export again; an old email link says it has expired), and the Audit log keeps the record.
  Downloaded files carry their date (name-YYYY-MM-DD). Replaces PRODUCT.md §1.10's zipped documents from Manage › Collections and its "exports are
  never stored". Docs to reconcile: PRODUCT.md §1.10, import and data retention, manage-workspace.md
  (Import, Export extensions), export design docs.
  Date/Author: 2026-12-06 / owner

- Decision (owner, 6 December 2026): General access has three choices, shown as Google Docs shows
  them (one control, each choice a sentence about who can open it, an icon that follows the
  collection): Public (the default; listed on Discover and the hub), Anyone with the link (anyone who
  has it can read; listed nowhere; the link carries a secret key, and Reset link replaces it) and
  Only people with access. Nobody can request access: a request only makes sense if a private
  collection shows that it exists, and the owner decides who sees what, so Request access (PRODUCT.md,
  planned) and Manage's Requests are dropped, and Manage › Access lists "Shared by link" instead.
  Link readers read and save but don't comment; contributors are always added by name. Link sharing
  is free; full privacy is the paid feature: the free plan's three-person limit applies only to Only
  people with access. Replaces the 30 November two-setting choice (public or private) and supersedes
  Request access. Docs to reconcile: PRODUCT.md (sharing, Request access), manage-workspace.md,
  tenancy and access docs, pricing.
  Date/Author: 2026-12-06 / owner

- Decision (owner, 6 December 2026): Manage is designed for hub owners first, operators and admins in
  their own round. An owner's Manage is the hub-wide work that Your home and a single collection
  don't do: Access (Requests first, then people by person with their collections and roles,
  subscribers and blocked accounts; a collection's Manage access links here, filtered to it),
  Comments (every discussion on the hub, filtered by collection and Waiting / Answered / Hidden),
  Import (a reviewed draft before anything is added) and Audit log (grouped by day, one sentence a
  row with an icon for its kind, who only when it isn't you, each event opening in place under its row
  (as GitHub's audit log; its own address to link or send to support) with its details,
  date presets, sign-ins and security changes standing out). The details follow the fields
  audit trails share: the outcome (failed attempts included), the event's machine name and facts, a
  Field / Before / After table, who and their role and how they signed in, local time and UTC, where
  from on every event (IP, device and browser, approximate place), the event and session IDs (the
  session's other events one click away) and the raw event; events are append-only. There is no Collections section
  for owners: Your home lists them, so a second list would only repeat it. Blocking is a planned
  feature shown working in the prototype. Later the same day, General access (above) dropped
  Requests and brought back "Shared by link". Docs to reconcile: manage-workspace.md (owner
  sections), ADR-0014.
  Date/Author: 2026-12-06 / owner

- Decision (owner, 6 December 2026): Settings › Notifications and On this device. Notifications has a
  switch per kind the person can receive (Questions and comments, Shared with you, New from hubs you
  subscribe to; with a hub, Saves and subscribers and Imports), security and invitations always on,
  and each subscribed hub with its own switch, which is the same mute as Your home's bell; the
  switches govern the Notifications page and the avatar's count. No email switches while email
  carries only sign-in codes and invitations. On this device keeps Appearance (Light, the default,
  Dark, System) and "Open links to other sites in this tab" (off by default) in the browser only.
  Date/Author: 2026-12-06 / owner

- Decision (owner, 6 December 2026): Settings › Sign-in and security. "Confirm it's you" (the
  ten-minute freshness rule for security changes) asks for the strongest method the person has: a
  passkey, else an authenticator code, else an emailed code. An emailed code never stands in for a
  passkey or authenticator, so access to the inbox alone can't remove them. There is no Google section:
  an address that is a Google account links by itself on Continue with Google, and a different
  Google address can't link, so Connect and Disconnect did nothing useful; the opening line names
  Google among the ways you sign in when it applies. Only changes that lose protection ask first
  (removing the only passkey, turning off the last authenticator, making new codes). Docs to
  reconcile: passwordless-security.md (explicit linking and Disconnect), the built Settings ›
  Security page's Google section, and the freshness check's accepted methods.
  Date/Author: 2026-12-06 / owner

- Decision (owner, 6 December 2026): Settings › Hub is the one place a hub's public identity is
  edited (Your home's "Hub settings" opens it): its picture (Shuffle, Upload, and Use a generated
  picture after an upload), name, optional description and handle. The handle changes deliberately:
  checked as you type, applied with Change handle, then fixed for 30 days, the old one retired
  (ADR-0043). The Hub ID is not shown, and "Show that this hub is yours" is gone with profiles.
  Without a hub, the section says so and offers Start a collection, as Your home's banner does.
  Date/Author: 2026-12-06 / owner

- Decision (owner, 6 December 2026): the Notifications page is one list of events, newest first,
  with New and Earlier. Each row is one link (who or which hub, one sentence, when) to the exact
  place it names: a question or reply opens on its thread, a save on the collection, a new
  subscriber on the hub as visitors see it, a share on the shared collection; no action words, like
  What's new. Opening the page marks everything read and resets the avatar's badge; what was new
  keeps its mark until you leave. There is no Clear all: the badge already resets, and the list is
  the history of who did what. Settings › Notifications is linked from the page. Replaces the
  Clear all of notifications.md; docs to reconcile: notifications.md, PRODUCT.md §1.8.
  Date/Author: 2026-12-06 / owner

- Decision (owner, 5 December 2026): no personal profile pages, as YouTube keeps the Google account
  apart from the channel. The hub is a person's public face; without one they are their picture,
  name and @username beside what they write. A username beside a comment or in a collection's people
  links to the person's hub when they have one and is plain text otherwise. Saves and subscriptions
  are private (Your home only). The avatar menu reads Your home, Notifications, Settings, Manage
  (with a hub), Sign out. Settings › Account holds the picture (Gravatar, else the generated
  portrait), the fixed email, name, @username and timezone (a "How you appear" preview was tried and
  removed: it belongs to a profile, not to a comment). Retired with the
  profile: the personal bio, the optional public profile–hub connection (`Hub.showOwner`) and profile
  sharing. Docs to reconcile: PRODUCT.md (people and identity, profiles), identity-and-handles.md,
  and the `/username` profile route.
  Date/Author: 2026-12-05 / owner

- Decision (owner, 30 November 2026): pictures. A person's picture stays their Gravatar (proxied, as
  today; there is no upload for people); without one, the fallback becomes a DiceBear "notionists"
  portrait generated from the account's UUID, replacing the current UUID-seeded SVG. Its artwork is
  CC0 and its library MIT, so it needs no credit; it is generated by Ntumie itself with a pinned
  library version (never DiceBear's hosted API, which would send account data out), so a person's
  portrait never changes on its own. A hub shows a picture generated from its UUID, or one its owner
  uploads (stored in Cloudflare R2); there is no picker set. Hub settings offers Shuffle, which
  draws another generated picture and stores only a number beside the hub's id, and Upload. The
  generator is the block shapes the person fallback uses today, moved to hubs, unchanged (a richer
  5×5 set was compared and declined): repeats across hubs are fine beside the hub's name, and a hub
  that wants to be unique uploads its own. The four colour tiles and hub
  initials are retired. The prototype shows sample portraits and hub pictures, with a Hub pictures
  scenario showing the generated ones. Built when the finalised prototype is
  implemented, not before; to settle then: where a hub picture is changed (Hub settings), crop and
  size limits, formats, removal, and how R2 is reached (bucket, public or signed delivery, the
  credential as a Docker secret). Docs to follow the build:
  `docs/design-docs/identity-and-handles.md` (profile pictures) and ADR-0034.
  Date/Author: 2026-11-30 / owner

- Decision (owner, 30 November 2026): What's new and Notifications split by kind of thing, not by
  topic. What's new (Your home) is what's true now and worth your attention: questions waiting on you
  in what you keep (they leave when answered, not when read), new collections from hubs you subscribe
  to this week, and summaries of how your work is doing ("40 new subscribers this week", "6 people
  saved …"), never one line per person; at most six items, no read state, no count. Only what needs
  action has a guaranteed place (questions first); the rest share the remaining places by date. Each
  row is one link to the thing it names (a question opens on its thread, to read; Reply is there),
  with no action words or buttons. Notifications is
  what happened to you, one entry per event with read and unread: each comment and reply, each
  question as it is asked, invitations, access changes, new contributors, imports, holds and
  releases, security and service notices, and individual saves and subscriptions where that kind is
  on. The only overlap is a question: an event in Notifications, and in What's new until answered.
  The avatar's badge counts notifications only. Muting a hub hides it in both; the per-kind switches
  in Settings › Notifications govern the inbox and email. Analytics trends leave the hub banner and
  come as What's new summaries. Docs to reconcile: PRODUCT.md §1.8 and the notifications design doc.
  Date/Author: 2026-11-30 / owner

- Decision (owner, 30 November 2026): Ntumie is light-first. Light is the default appearance, for
  signed-out pages and for signed-in people who haven't chosen; Settings → On this device offers Light
  (the default), Dark and System. Screens are designed in light and checked in dark. The prototype
  opens in light (`theme: "light"`). The cobalt band gets its own dark treatment when the public
  pages are redesigned.
  Rationale: Ntumie is mostly reading, and the tinted (not pure white) page is easy on the eyes; the
  live dark theme under the blue band did not look right. Recorded in ADR-0063, DESIGN.md, PRODUCT.md
  and the web design docs.
  Date/Author: 2026-11-30 / owner

- Decision (owner, 30 November 2026): Start a collection belongs to the public pages; signed in, the
  + is Save a link. Ntumie is built around shared collections and a person rarely starts a new one,
  so New collection is the first destination in Save a link rather than an action of its own. Save a
  link is one panel (prototypes/ntumie-redesign/h-document/save.js): the link first, then "Into
  <collection> › <section>", a note and tags on request. A new collection asks only who can read it
  (remembered), then lands in Editing with its dated name selected and is named and described in
  place. Collection and Section are pickers you type into (last section by default, + New section
  first, Above the sections last). Where it starts: the collection you're on if you can edit it (at
  the section you last saved into there); anywhere else, your last save's collection and section;
  otherwise your most recently updated collection. Only a completed save moves it; it is kept per
  account. A new collection opens untitled ("Name this collection"); left unnamed, it gets the dated
  default. Docs to reconcile: PRODUCT.md §1.1 (Save a link's in-dialog Name and Description, its
  collection list and "the last one by default").
  Date/Author: 2026-11-30 / owner

- Decision (owner, 30 November 2026, relayed from another session in the owner's words): "the cobalt
  theme is good for the product and the public pages (landing page and the about page) had the
  presentation well, especially the light modes. The redesign has room to change the look but I
  believe the content and the light theme is already good to an extent and the theme works with the
  product theme." Nothing is frozen. The live public pages' content and light theme are the baseline:
  the hero "Good links belong together." with the kitchen-garden path, About's "A guide is more than a
  pile of links.", "How to read a collection" and "How a collection comes together". Cobalt stays the
  product's colour. A screen that moves away from it or from the light presentation has to earn the
  change, shown against the live pages in Compare.
  Date/Author: 2026-11-30 / owner

- Decision (owner, 29 November 2026): the collection screen is H · Document's shell with the
  "D · Plain list, structured" contents (prototypes/ntumie-redesign/h-document, `?v=plain`; every step
  is in that folder's AMENDMENTS.md). A collection is the product's model, not a document (reversing
  H's "a collection is a document"): title, description, metadata, derived tags (top three, then +N);
  then sections (with or without a description) and links in order, plus collection references from a
  pasted collection link. Each link reads as the owner's document did: underlined title; site and tag
  pills; the page's description (grey); the curator's note as plain body text. Reading modes are
  Compact and Detailed, beside Editing in one mode menu. Find (search icon on the metadata line) and
  tag filters (several tags narrow together) appear only when used. Editing is in place, by kind:
  "/" lists only the kinds that fit (Link, Section, Section description, Note, Tag), a + opens a line
  below any link, a handle moves or removes a line, /tag takes several tags as chips; no formatting
  controls. The owner's Manage access and Delete are icons at the toolbar's left end. Named dialogs
  share one head (name, ×, divider) at every size: a centred card on desktop and tablet, one bottom
  sheet container on phones (menus too); on phones Share opens the native share sheet. Comments follow
  the built app: username, Contributor, short time, text aligned under the username, edit, delete and
  hide behind a ⋮. Docs to reconcile with this: PRODUCT.md §1.3–1.4 and the sharing and discussion
  design docs.
  Date/Author: 2026-11-29 / owner

- Decision (owner, 28 November 2026): the prototype's open questions, settled as recommended.
  Toast: dark, at the bottom at every width. One code-screen voice: "Send a new code" and "Confirm
  it's you". Contributors get a role line in the reader ("You contribute to this collection"). "Can
  view" is hidden on published collections. Transfer ownership is on phones too. Sign-up with an
  existing account's email says so, then signs in. A first hub is named "<Name>'s collections",
  editable. Maintainers don't save what they maintain. A partner credit sits above the title,
  naming both hubs. Cancelling an invitation needs no Undo. Share rows keep the order people were
  added. A hold notice and its release collapse into one notification. A suspended person sees one
  page after sign-in (suspended, the reason category, Support). The audit log links Who as it
  links Target. Support, Notifications and hub search sit left in the frame; single-task pages are
  centred. Settings › On this device applies the same-tab choice at once, like Appearance
  (web-interface-system.md to follow). Actions confirm in a toast; field saves beside the field.
  The collection band's actions and per-item disclosure are left to the redesign below.
  Next: three redesign directions for the core screens (reader, Your home, capture, editing):
  A "Document", B "Workbench", C "Path", built side by side in prototypes/ntumie-redesign/ for the
  owner to choose.
  Date/Author: 2026-11-28 / owner (Claude's recommendations)

- Decision (owner, 28 November 2026): the header follows sign-in state, not the page. Signed out,
  every page uses the cobalt band header the boards draw; signed in, every page uses the white
  header, including the code screens of Confirm it's you and Start. Rule: one theme throughout,
  changing only when the change communicates a state. Owners are notified, always on, when a
  collection of theirs is put on hold and when it is released. The owner's hub page is the visitor
  preview, whose visitor actions explain themselves instead of acting; removing a partner hub offers
  Undo.
  Rationale: the band mid-flow read as a different place; an owner who isn't told about a hold
  can't correct what it is about.
  Date/Author: 2026-11-28 / owner (Claude's recommendation)

- Decision (owner, 28 November 2026): three gaps the boards leave open, settled as recommended.
  On phones, where the hub sidebar is hidden, the collection band carries a search button that
  opens Search this hub as a full-height sheet. Segmented choices (Settings › Appearance, the
  discussion filter) use the r2-states choice chip: a soft fill with link-blue text, not a filled
  primary pill. The "Not saved." block keeps a Save without a preview button beside its words.
  Rationale: search must reach phones; one control, one look; the button is the action the
  message already names, one step shorter.
  Date/Author: 2026-11-28 / owner (Claude's recommendation)

- Decision (owner, 28 November 2026): "Confirm it's you" is the shared code screens, purpose
  `confirm`, not a form inside the page. Security changes in Settings, deactivating or deleting an
  account, and every Manage command go to it; it names what is being confirmed, sends nothing
  until Send code (a passkey can answer instead), adds the authenticator step for protected
  accounts, then runs the kept action once and returns to where it started with the result. A
  confirmation lasts ten minutes.
  Rationale: PRODUCT.md 1.11 and email-verification.md already make every code-sending situation
  one flow with a purpose; three inline variants had drifted apart (labels, order, no Resend).
  Date/Author: 2026-11-28 / owner

- Decision (owner, 27 November 2026): every signed-in person has "Your home", and the wordmark
  takes them there. With a hub, home is the hub band and five tabs (My collections, Shared with
  me, Saved, Subscriptions, Communities). Without one, the band is replaced by the
  "Start your first collection" prompt from the own-profile board, followed by Shared with me,
  Saved, Subscriptions and Communities, opening on Shared with me.
  Rationale: Drive's model, where your space exists before your first file. The hub still
  comes only with a first collection, so there are no empty hubs. The profile is public and its
  Saved is opt-in and published-only, so private lists (unavailable saves, pending requests)
  stay off it.
  Date/Author: 2026-11-27 / owner (Claude's recommendation)
- Decision (owner, 27 November 2026): the hub page keeps its tab row on phones. It scrolls
  sideways, the current tab stays in view and the hidden end fades; Communities and Partners
  hide when empty. Chosen over the phone board's single "Published collections" heading.
  Rationale: each tab has its own address that must work when shared to a phone, joining a
  community is a main hub action, and the phone board predates the tabs.
  Date/Author: 2026-11-27 / owner (Claude's recommendation)

- Decision (owner, 27 November 2026): an action a signed-out visitor starts (Subscribe, Save a
  collection, Request to join a community) sends them to sign in, which says what they were
  doing, and brings them back to the same page with the action done and a one-line
  confirmation. A visitor who leaves sign-in without signing in leaves no pending action behind.
  Rationale: signing in is a detour from the task, not its end; landing on a home page makes
  them find the page and press the button again. Prototyped in `prototypes/ntumie/hub.js`.
  Date/Author: 2026-11-27 / owner

- Decision (owner, 27 November 2026; width and narrow pages settled the same day): page widths
  use one frame. The header's content and every page share one centred frame of 80rem (1280px)
  of content, so the wordmark sits on the content's left edge and nothing is pinned to the window
  edge; wide pages fill the frame (the home list included) and running text keeps a 68ch measure;
  settings-like pages keep the frame's left edge, while single-task pages (sign-in, Start a
  collection, the Save a link page) centre their box. 1280 over 1440: on the widest page, the
  collection reader, 1440 gives 93–100 characters a line and 1152 cramps it; HashiNet chose the
  same width (its handoff, `ref/hashinet-frame-handoff-2026-11-27.md`). Below the cap everything fills
  the window. Chosen over today's shared left edge (collection band misaligned with its sections
  by about 110px at 2000px, an empty strip beside hub cards, settings and sign-in off the
  wordmark's edge) and over a full-width header with centred pages (wordmark about 290px from
  the content at 2000px), after an independent design-audit comparison at 2000, 1440, 1280 and
  390px; all three are identical on phones. The cap is set in one place by page type.
- Decision (owner, 27 November 2026): prototype the whole product before M6b, as the reference project did:
  one plain-HTML prototype of every screen per persona, hash routes `#<persona>-<screen>[-<id>]`,
  a "Viewing as" bar and an "All screens" map, states as screens, a scripted route crawl, and
  design-audit rounds until none finds a P0 or P1. The Edit workspace is settled there, and so is
  the page-width question (centre each page's measure under a full-width top bar, or keep one
  shared left edge), compared at 2000, 1440, 1280 and 390 px. Decisions are recorded here the day
  they are made; design docs change at design lock. Rationale: the reference project's prototype surfaced
  layout and journey problems the per-screen boards did not.
- Decision (owner, 15 October 2026): a hub's picture is a generated mark
  only: four tiles from a fixed palette, seeded by the hub's immutable ID,
  served by the API at `GET /api/v1/hubs/:hubId/avatar` like person avatars,
  so no client reimplements it and no media is stored. Gravatar stays for
  people: most owners have one email, and Gravatar pictures people, not hubs.
  Pasted image URLs and fetched favicons are out (visitor IP leaks, breakage,
  caching third-party media).
- Decision (owner, 15 October 2026): no site footer. No board has one and
  About now sits in the header, so the footer's single About / Join link
  (ADR-0063) is removed.

- Decision: Start a collection replaces Save your first link. The visitor names
  the collection; a blank name falls back to the dated default ("Saved links,
  7 Oct"). Starting always creates a new collection, for new and existing
  accounts alike. The flow takes one first link, plus an optional note and the
  visibility choice (Published by default).
  Rationale: the button promises a new collection, naming the idea is the
  product's core habit, and one link keeps the first step short.
  Date/Author: 2026-10-14 / owner (Paul John), recorded by Claude
- Decision: Implement the model screens before any push; the docs-only commits
  `57c934d` and `9881514` ride with the first implementation push.
  Rationale: avoids shipping docs that disagree with production.
  Date/Author: 2026-10-14 / owner
- Decision: Boards show the final product with every planned feature (search,
  tag filters, subscriptions and bells, hub counts, collection saves, Join a
  community, private allowances). Build order is chosen per milestone; a
  feature's controls ship only with the feature, never as dead UI.
  Rationale: owner direction (14 October 2026): design once for the target and
  avoid redesign rounds; shipping partial controls would still mislead.
  Date/Author: 2026-10-14 / owner, recorded by Claude
- Decision: Comments stay at 2,000 characters for new and edited comments, the
  same as the database CHECK; the composer shows its counter only past about 80%.
  Rationale: owner choice (15 October 2026) after comparing uses: answers in the
  question-and-answer thread need room for a few steps or a short snippet, and
  there is no separate answer field. Supersedes the 14 October choice of 1,000.
  Date/Author: 2026-10-15 / owner, recorded by Claude
- Decision: Person profiles get opt-in tabs for Saved collections,
  Subscriptions and Communities joined, each off by default and switched in
  Settings → Profile; Contributions always show. Your home adds a Communities tab
  (memberships and pending requests). This supersedes "saved collections stay
  private" in `docs/design-docs/people-and-hubs.md` only for people who opt in;
  update that doc and `PRODUCT.md` §1.11 when the slice is built. Dormant saves
  and private collections never appear publicly.
  Rationale: owner direction (14 October 2026): a profile should be useful before
  someone curates. Defaults stay private, so nobody's reading habits are exposed
  without their choice.
  Date/Author: 2026-10-14 / owner, recorded by Claude
- Decision: Hubs that make a collection together use partner credit (ADR-0068):
  one owning hub, partner hubs credited after acceptance, no access granted.
  The hub page gains Collections, Communities, Contributors and Partners tabs.
  Rationale: owner choice (14 October 2026) over shared ownership, which would
  reverse ADR-0001/0017.
  Date/Author: 2026-10-14 / owner, recorded by Claude
- Decision: No empty hubs (ADR-0069). A hub is created only with the first
  collection; sign-up drops Start with a hub, and Create hub on `/hub`, the
  profile and Settings becomes "Start a collection; your hub comes with it".
  When the last collection leaves, the hub is hidden (status kept in step with
  its collections), not deleted; the next collection brings it back. Imports
  that create a collection create the hub too. A hub is public only while it
  has at least one published collection; otherwise only its owner sees it.
  Rationale: owner direction (14 October 2026): hubs exist to keep collections.
  Date/Author: 2026-10-14 / owner, recorded by Claude
- Decision: Hub counts are maintained by a database trigger on collections
  (insert, delete, hub or publication change), and hub `updated_at` ignores
  count-only updates through a dedicated `set_hub_updated_at` trigger.
  Rationale: every write path (capture, create, import, transfer, deletion)
  stays correct without each remembering to update the hub; counts are derived
  data, not hub edits.
  Date/Author: 2026-10-15 / Claude
- Decision: The public hub page is not found unless the hub has an available
  published collection, except for its signed-in owner; imports create the hub
  when a draft is created (hidden until a collection is committed).
  Rationale: ADR-0069; a draft is tied to a hub, and a hidden empty hub is
  reused by the person's next collection.
  Date/Author: 2026-10-15 / Claude
- Decision: Local migration history was not reset; the new migrations applied
  with `migrate deploy`, keeping local data (the old checksum mismatch remains in
  the tech-debt tracker).
  Date/Author: 2026-10-15 / Claude
- Decision: Implement phase 1 before designing the remaining surfaces. Discover,
  the hub homepage (visitor and owner) and the person profile were designed in
  final state on 14 October 2026 and join phase 1.
  Rationale: the core journey is fully designed; the other surfaces mostly reuse
  built components; building first tests the tokens on real data.
  Date/Author: 2026-10-14 / Claude (recommended; owner to confirm)

## Outcomes & Retrospective

Not started.

## Context And Orientation

Terms:

- **Round 2 boards**: the approved mockups on the private design canvas
  (`https://claude.ai/artifact/UQxnRkDfyWGvgew6br21d4`, page "Round 2"). They
  are reference only; this plan and `DESIGN.md` are authoritative. Boards:
  Home, About, Collection, Collection phone, Save a link (desktop and phone),
  Discussion comment states (desktop and phone), Component states, Start a
  collection, Start a collection landed, Sign in and sign up, Journey phone,
  Edit collection, Discover, Hubs, Profiles, Component states and Design tokens; the page is arranged in seven journeys, desktop above phone.
- **Band**: the full-width cobalt (`primary`) block carrying the header and
  hero on home and About, and the title area of a collection.
- **Fill vs link**: `primary` colors filled surfaces with `on-primary` text;
  `link` colors blue text. They are equal in light and differ in dark.

Current system:

- Tokens live in `apps/web/src/app/globals.css` (2026-10-07 palette). `DESIGN.md`
  now holds the target `@theme` block. The tech-debt row "Design tokens ahead of
  code" tracks the gap.
- Shared UI: `apps/web/src/components/primitives.tsx` (buttons, fields),
  `app-navigation.tsx` and `session-nav.tsx` (header), `account-menu.tsx`,
  `site-footer.tsx`, `toast.tsx`, `feedback.tsx`.
- Home and About: `apps/web/src/app/page.tsx`, `landing-hero.tsx`,
  `landing-questions.tsx`, `collection-example.tsx` (fictional fixture with real
  links), `about-collection.tsx`, `collection-preview.tsx`.
- Reader: `apps/web/src/app/c/[id]/page.tsx`, `collection-reader.tsx`,
  `collection-heading.tsx`, `collection-sidebar.tsx`, `resource-sections.tsx`,
  `item-details.tsx`, `item-disclosure.tsx`, `comments.tsx`,
  `collection-contributors.tsx`.
- Saving: `/capture` and its dialog (`save-link-form.tsx`, `save-link-fields.tsx`, `save-link-frame.tsx`) and the API
  `apps/api/src/modules/collections/capture.service.ts`.
- Sign-in and sign-up: `apps/web/src/app/sign-in/*`, `sign-up/*`,
  `auth-entry.tsx`, `verification.tsx`, `resend-code.tsx`, `passkey-button.tsx`,
  `google-sign-in.tsx`, `signup-hub.tsx`, `apps/web/src/lib/verification.ts`, and
  the form router `apps/web/src/app/forms/[action]/route.ts` (purpose
  `first-link`).
- Editing: `/c/[id]/edit` (`collection-editor.tsx`), `/sections`
  (`section-editor.tsx`), `/reorder` (`reorder-items.tsx`), `/actions`
  (publish, transfer, delete).
- Comments API: `apps/api/src/modules/comments/`.

Rules that bind this work: `AGENTS.md` invariants (backend owns rules, `hubId`
not handles, clients never import Prisma), `docs/runbooks/migrations.md`
(create-only migrations), `docs/design-docs/web-interface-system.md` (states,
focus, toasts use the page surface), and `docs/SECURITY.md`.

## Plan Of Work

**M1 Tokens and shared primitives.** Replace the `@theme` block in
`globals.css` with the one in `DESIGN.md`, keeping utility names that already
exist (`canvas`, `surface`, `ink`, `muted`, `border`, `divider`, `primary*`,
`focus`, feedback) and adding `link`, `on-primary-muted`, `band-overlay`,
`annotation`, `scrim`, new type roles and radii. Move every blue text use from
`primary` to `link`. Rebuild buttons as pills (primary, secondary, text) with
hover, pressed, focus, disabled and pending states from the Component states
board; fields at 40 px (44 px coarse) with the focus glow; segmented filter;
radio cards. Header: signed out shows Discover, About, Sign in and **Start a
collection** (inside the band on home and About); signed in shows Discover,
About, **Save a link** and the avatar. Below 520 px the signed-out header drops
Start a collection. Footer unchanged. Remove the `light-dark()` pale-primary
assumptions in components. Update the interface-system doc where it states
shipped sizes.

**M2 Backend contracts.** All create-only Prisma migrations with review.
(a) Notes: an optional `note` (≤ 280 characters) on collection items, written by
owners and contributors on capture and edit, returned on item reads; history
records note changes. Update `PRODUCT.md` §1.4 status. (b) Section-tied
comments: an optional `sectionId` on top-level comments (replies inherit their
parent's), validated to belong to the same collection; an optional `itemId`
attachment, validated likewise. Filtering "Answered" uses the existing answer
mark. `CreateCommentDto` and `UpdateCommentDto` use the shared `maxCommentLength`
(2,000) and the web `maxLength` matches, with an API e2e case for 2,001
characters. (c) Remembered visibility: store the last explicit new-collection
visibility choice on the account; the save dialog and Start a collection
default to it, falling back to Published. (d) Named first collection: Start a
collection sends `destination: new` with a name for every account; a blank name
uses `defaultTitle`. Retire the `first` destination only after the web stops
using it, keeping replay of completed receipts. Add API e2e coverage for each.

**M3 Home and About.** Rebuild the home hero (band, headline "Good links belong
together.", Start a collection and Read a guide, route visual with a vertical
phone version), "How to read a collection" as real HTML (the
`CollectionPreview` of the kitchen-garden fixture with four annotation callouts
in `annotation` orange; numbered key on phones), the three ideas (ink
headings), and "Guides worth following" as cards from Discover data. Rebuild
`collection-example.tsx` as the "Starting a kitchen garden" fixture using the
eight verified links listed in Artifacts. About: band hero "A guide is more
than a pile of links.", the saved-and-forgotten visual, three steps, Support
and maker cards. Update `web-product-experience.md` landing copy.

**M3b Discover, hub homepage and person profile.** Restyle `/discover`
(band with title, newest-collection cards with tags, hub, section/resource
counts, Show more collections), the public hub at `/@handle` and `/h/<id>`
(band with hub avatar, name, "@handle by Owner", description, Share,
Published collections cards), the owner's hub (same band plus View as a
visitor and Hub settings; My collections rows with Published/Private/Link
sharing pills and contributor avatars), `/hub` with no hub (Start a collection prompt, no Create hub), and the
person profile at `/username` (avatar, name, "username of Hub", bio, Public
contributions rows with the hub and what they did, own-profile Start your first
collection prompt). Remove the explicit hub-creation endpoint's web callers
(ADR-0069). Use
`public-hub.tsx`, `owned-hub.tsx`, `person-profile.tsx` and
`app/discover/page.tsx`. Controls for unbuilt features stay out until their
slice lands.

**M4 Collection reader.** Band title area (crumb, title, description, up to
three tags then +N, contributor avatars, stats, Share and Edit for editors),
sidebar with hub row and collection tree (no search box yet), sections with
descriptions, one expanded item at a time (description, then note with the
adder's avatar and username, "Added by … on …", Copy link to this item,
Discuss), Discussion panel (All / Answered filter, Ask field, avatar headers,
"On <section>" links), next-guide card, "Made with Ntumie" line. Phone: band,
section chips, full-width actions, 44 px targets. Keep existing URL contracts
(`?item=`, anchors) and pagination behavior.

**M5 Start a collection, sign in and sign up.** Replace the home first-link form
with the three-step Start a collection flow (collection → email → code) that
keeps the draft visible with Edit, then lands on the new collection with the
"Collection created" toast, the "It is live at …" panel and "Keep building it"
(Save the next link, Add a section, Share) until the collection has three links
or a section. Restyle sign-in, code, passkey, second factor, create account (no hub
option, per ADR-0069; the API stops accepting `hubName` at sign-up), no-account
and Google-confirmation screens to the boards
without changing their behavior or copy rules in `PRODUCT.md` §1.11.

**M6 Save a link and Edit.** One Save a link dialog (desktop) and full-height
sheet (phone): link with title preview, collection picker with "New
collection…" first, section, tags, note; a new collection adds name and
visibility. Edit workspace at `/c/<id>/edit`: details panel (Save changes), links
and sections list (drag plus Move up/down, "Start a section here", inline
section form, per-item menu: edit note, remove), side panels (Who can see it,
Sharing, Transfer, Delete). Contributors see only links and sections.
`/sections`, `/reorder` and `/actions` stay as no-JavaScript fallbacks and
redirect targets until removed in a later change.

**M7 Audit and release.** Run design-audit `audit` on every changed route in
light and dark at 375 and 1280 px; fix P0–P2. Update browser tests for changed
journeys. Update `CHANGELOG.md`, `PRODUCT.md` §5, the interface and experience
design docs, remove the tech-debt row, move this plan to `completed/`, then
push (with `57c934d`, `9881514`).

## Concrete Steps

From the repository root:

    bun install
    bun run infra:up                  # PostgreSQL, Redis, mail capture
    cd apps/api && bunx prisma migrate dev --create-only --name <name>   # M2, then review SQL
    cd ../.. && bun run verify        # after every milestone; expect exit 0
    bun run api:test:e2e              # M2 onward; new specs pass
    bun run test:browser              # M3 onward; updated journeys pass
    node ~/.claude/skills/design-audit/scripts/detect.mjs --json <saved page html>   # M7

Expected: `bun run verify` ends with the web typecheck "Exited with code 0";
browser tests report no failures.

## Validation And Acceptance

- A signed-out visitor completes Start a collection in three steps and lands in
  a published collection named as typed, containing the link and note; leaving
  the name blank yields the dated default; an existing account gets a new
  collection, never a destination prompt. Covered by API e2e and a browser test.
- Sign-in, sign-up, passkey, second-factor, no-account and Google-confirmation
  journeys behave exactly as before (existing browser tests pass unchanged in
  intent).
- Notes (≤ 280) save and render; section-tied comments show "On <section>" and
  filter by Answered; the last visibility choice is preselected next time.
- Every text/background pair in both themes meets 4.5:1 and every control
  boundary and focus ring 3:1 (computed in the browser); no horizontal scroll at
  360 px; touch targets ≥ 44 px on coarse pointers; no text under 14 px.
- design-audit reports no P0–P2 on changed routes; off-token values are drift.

## Idempotence And Recovery

Front-end milestones are safe to repeat. Migrations are additive (nullable
columns, new preference column) and created with `--create-only`; never accept
an auto-generated diff that drops triggers, CHECKs or partial
indexes. If a milestone is half done, the previous screens keep working because
routes and API contracts are only extended until M6/M7 retire them. The
`first` capture destination stays readable for receipt replay.

## Artifacts And Notes

Verified kitchen-garden links for the home and About fixture (checked
14 October 2026; each loaded without redirect and matched its title):

- Choosing a spot: [Positioning vegetables](https://www.rhs.org.uk/advice/beginners-guide/vegetable-basics/seed-sowing-techniques/positioning-vegetables) (rhs.org.uk);
  [Soil Texture Analysis "The Jar Test"](https://hgic.clemson.edu/factsheet/soil-texture-analysis-the-jar-test/) (hgic.clemson.edu)
- Preparing beds: [Tips on Building Raised Bed Gardens](https://blogs.ifas.ufl.edu/leonco/2022/11/17/tips-on-building-raised-bed-gardens) (blogs.ifas.ufl.edu);
  [Composting](https://www.rhs.org.uk/soil-composts-mulches/composting) (rhs.org.uk)
- Planting: [Sowing vegetable seeds](https://www.rhs.org.uk/vegetables/seeds-sowing) (rhs.org.uk);
  [Hardening Off Vegetable Seedlings for the Home Garden](https://extension.umd.edu/resource/hardening-vegetable-seedlings) (extension.umd.edu)
- Caring and harvesting: [Watering Wisely](https://wilkes.ces.ncsu.edu/2025/06/watering-wisely-how-much-your-summer-vegetable-garden-really-needs) (wilkes.ces.ncsu.edu);
  [Harvesting Vegetables](https://extension.illinois.edu/blogs/good-growing/2024-06-28-harvesting-vegetables-when-and-how-pick-your-vegetables-best-quality) (extension.illinois.edu)

Fixture descriptions come from each page's own metadata, not invented text.

## Interfaces And Dependencies

- API (`/api/v1`) stays the authority; web changes consume only DTOs from
  `packages/` contracts, never Prisma types.
- Capture DTO: `destination` (`new` | collection UUID), `name`, `published`,
  `note` (new). Comment DTO: `sectionId`, `itemId` (new, optional).
- Account preference: last new-collection visibility (new field, owner-only).
- Schibsted Grotesk stays self-hosted via `next/font/local`; no new runtime
  dependencies are expected.
