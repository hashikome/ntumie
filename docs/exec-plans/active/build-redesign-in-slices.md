# Build the locked redesign in slices

This ExecPlan is a living document, maintained under `PLANS.md`. It is the **slice plan** for building
the locked redesign: it sets the order of the slices and each slice's acceptance. The ground rules are in
`prototypes/README.md` ("From the approved prototype to the product"). The design decisions it builds
are in [implement-cobalt-redesign.md](implement-cobalt-redesign.md)'s Decision Log, which stays their
record; that plan's M6b and M7 are replaced by this one.

## Purpose / Big Picture

The redesign was locked on 8 December 2026: the prototype `prototypes/ntumie-redesign/h-document/`
(git-ignored, served at `http://localhost:8700/h-document/`) and the root `DESIGN.md` written from it.
After this plan, ntumie.link is that design end to end. Readers read in the new reader, people keep
collections and run hubs with managers and editors, sign in through the shared Hashikome identity, and
the team runs the service from Manage.

It ships as seven slices. Each is one journey that a real person can rely on: schema, API, screens and
live acceptance together, released through the normal path and accepted live before the next starts.

**Clean sweep** (Paul, 8 December 2026: "less than 2 users in production … no keeping one-time backward
compatibilities with old code; if there is a better way that aligns with our design, do it that way").
Each slice deletes what it replaces in the same change. No shims, aliases, legacy fixtures, parallel
paths or flags for the old model. Data safety still holds: production data is never dropped and an
applied migration never rewritten without Paul's go at the time.

## The slices

| # | Slice | Needs | Deletes (each on its own line in the slice's plan) |
|---|---|---|---|
| 1 | **Reading**: the frame, the reader, discussion, Share, a hub's page as visitors see it, Landing, About, Help, Privacy, Terms, and the ntumie. account with @ntumie and its guides | nothing | the `/share` page; person profiles and `/people/[id]`; the legacy token aliases |
| 2 | **Keeping a collection**: three read settings (Public, Anyone with the link, Only people with access), Start a collection signed in, Save a link, editing in place, Manage access, Export | 1 | `/c/[id]/edit`, `/sections`, `/reorder`, `/history`, `/actions`; publish/unpublish; the private allowance |
| 3 | **Hubs**: several hubs per person with owners, managers and editors; Start a hub; the hub switcher; Your home; the hub's Manage (Overview, Collections, Comments, Access, People, Profile with Hide and Delete hub, Audit log); transfer | 2 | `/hub`; the four-tile hub mark; the one-hub rule (AGENTS.md, ADR-0001, 0017, 0018, 0069, 0014 replaced explicitly) |
| 4 | **Sign-in on Zitadel**: sign in and create an account (passkey first, password, authenticator), Settings › Sign-in and security, the ntumie. account's invitation, deactivate and delete in auth | auth's sign-in model (open, below) | better-auth, email-code sign-in, Google, recovery codes and their tables |
| 5 | **Running the service**: the team (one Admin, Managers, Moderators), Reports, Hubs, Holds, Accounts, the service's Audit log | 3, 4 | operator and admin grants; the hold-reason list; the operator lifecycle actions |
| 6 | **Hearing back**: subscriptions, notifications as events with per-kind switches, What's new, Analytics with views and clicks | 3, 5 | notifications derived from invitations; Clear all |
| 7 | **Finding and moving**: Discover and search, Import with Undo, Export, Download your data | 2, 3 | the import row pages |

Order is by journey, smallest real one first. Reading needs no model change, so it starts at once and
puts the frame under every later slice. Slices 2 and 3 don't wait for identity. Slice 4 waits for an
answer from hashikome/auth.

**Sign-in model** (Paul, 8 December 2026, decided in the workspace session and relayed here): Ntumie
gets a Zitadel project with its own roles and a Web (OIDC) application whose login address is Ntumie's
own sign-in page; its API gets a service user with the Login Client role (the login key, kept like the
other secrets). The steps around Zitadel's checks (email confirmed, second factor required, what comes
next) live in a small sign-in service in hashikome/auth, which Ntumie's API calls over HTTP on the
server's private network, never Zitadel's gRPC directly. The auth session builds it next; its endpoint
contract comes here as a draft for review, and slice 4 is planned in detail against it.

## Progress

- [x] (2026-12-08) Design locked; `DESIGN.md` written and pushed (`1f8c6ba`).
- [x] (2026-12-08) Gap map between the built app and the prototype (Artifacts below); slice order
  proposed.
- [ ] Slice 1 Reading (steps below). Implemented locally / published / deployed / accepted live.
  - [x] (2026-12-08) Step 1a: the locked tokens (`36a055d`).
  - [x] (2026-12-08) Step 1b: the frame's bar and account menu; browser suite 115 of 117 pass. The
    other two (signed-out pages follow the device; a new account's Appearance shows System) fail on
    the previous code too: they predate the light-first decision's code and are fixed with the
    appearance settings in slice 1's audit step.
  - [x] (2026-12-08) Step 2: the reader. Removed: the band, the hub tree and phone menu
    (`reader-tree.tsx`, `reader-menu.tsx`), section chips, Next in the hub, "Made with Ntumie", the new
    collection's first-steps panels (`collection-start.tsx`, `copy-link.tsx`), "+ Add a description",
    the reader's openable items with Copy link, Discuss, Add a note and Added by (`/forms/item-note`),
    the `?item=` address, and the outline's `next`. The edit page keeps the old item rows until
    slice 2 replaces it. Browser suite 113 of 115; the two theme tests above still fail. Until step 3,
    a comment is attached to a link only through `?compose=comment&attach=<id>`.
  - [x] (2026-12-08) Step 3: the discussion. The comment box is always open; "#" points a question to
    a section and a link (a select without a script); the owner pins one question (migration
    `20261208160000_comment_pin`: `pinned_at` on the comment, one per collection); the answer sits under
    its question, other replies fold behind "N replies"; a ⋮ menu holds Pin, Edit, Delete (with a
    confirmation) and Hide; the question's author marks its answer too; names link to the author's
    hub. Below 75rem the discussion is a sheet from the bar. Removed: the "About" select that followed
    the reading, `?attach=`, the one-line prompt, and the owner's box-less empty state. Not yet: quotes
    (the prototype's "Quote" from selected text) and Report (slice 5). Browser suite 113 of 115 (the two
    theme tests).
  - [x] (2026-12-08) Step 4: Share as one popup (`share-popup.tsx`) on collections, hubs, profiles and
    About: the apps (WhatsApp, X, LinkedIn, Email, their own marks in the ink's colour, real share links),
    then the link with the blue Copy; on a phone, the phone's share sheet. Signed in, Copy still hands
    out the tracked `via` link. Removed: `/share` and `share-screen.tsx`, `share-action.tsx`,
    `share-link.tsx`, `sharePath`. The owner's access controls moved to `/c/<id>/access`, from a Manage
    access icon in the owner's toolbar (slice 2 reshapes them into the prototype's Manage access).
  - [x] (2026-12-08) Step 5: a hub's page as visitors see it (`public-hub.tsx`): the banner card
    (picture, name, @handle, description, collection saves and count, Subscribe as the fake door, Share),
    then its public collections as rows (links, saves, updated) with "Find in <hub>" (the hub's search).
    Removed: person profiles (`person-profile.tsx`, `/people/[id]`, `/<username>`, `PeopleController`
    and `people.e2e.spec.ts`, `PersonProfile`, `Contribution`, `publicSaved`, `publicContributions`), the
    "show what I saved" setting in the API and forms, every link to a profile (names are plain text), the
    hub's Contributors, Communities and Partners tabs and the contributors API, and new "profile" shares.
    Not yet: sorting a hub's collections by name (the API has no sort; slice 3), the generated hub
    pictures (slice 3), the subscriber count (slice 6).
    Waiting on Paul: dropping `users.show_saved_collections` and the old "profile" share records.
    A person without a hub now goes from `/hub` to Start a collection. Browser suite 113 of 115.
  - [x] (2026-12-08) Migration `20261208190000_drop_person_profiles` (Paul's go): past "profile" shares
    and `users.show_saved_collections` deleted; "profile" is no longer a share kind.
  - [x] (2026-12-08) Step 6, in three parts. (a) done: Landing and About as the prototype draws them (the hero a blue
    card on the frame; About's "A note from me", signed, with the longer story; "One idea each", "How a
    collection comes together", "Need a hand?" and "Who makes it" removed) and the one-line public
    footer (the company, Privacy, Terms, Help, Send feedback). (b) done: `/privacy` and `/terms` from the
    prototype's drafts (`lib/legal-docs.tsx`), each with its "to confirm" marks for Paul and a lawyer.
    (c) done: Help (`/help`, `/help/<topic>`, `/help/<question>`, `/help/search`, `/help/contact`) from
    the prototype's legal.js, its 27 answers in `lib/help-topics.tsx`; "Help" and Search Help in the bar
    (`@bar/help`); "Was this helpful?" a GET form whose answer PostHog records from the address
    (`helpful` is kept by the analytics filter; without script nothing is recorded). Contact support sends
    through the email outbox (`POST /api/v1/support`, budget 3 a minute) with the person as Reply-To;
    signed in, the account's address. `/support` and `/support/imports` deleted, every link moved to
    Help. Deploy note: production `EMAIL_SUPPORT_URL` becomes `https://ntumie.link/help/contact`.
    Not built: the search dropdown of answers as you type, and the `/` key (the field is a plain search).
    The answers describe the final product (a generated portrait with Shuffle, hub roles), as the
    boards do; the account center (auth, account.ntumie.link) will change the sign-in answers.
  - [x] (2026-12-08) Step 7: the API's startup creates the ntumie. account, @ntumie and the five
    guides in one transaction when the account's fixed ID is missing (`operations/official-account.ts`,
    content in `official-guides.ts`), one replica at a time (an advisory lock); present, nothing is
    touched; a username, email or handle someone else holds, or a reserved "ntumie" handle (reservations
    outlive a deleted hub), is a logged skip (`official_account.ensured` with `conflict`), never a takeover. Fixed
    IDs mark the official rows, for slice 5's "nobody can report it". "ntumie" is a reserved handle
    and username. Links point at the web origin's `/help/<topic>`, their metadata written ready. Test
    databases skip it (`NODE_ENV=test`); its e2e test runs it directly.
  - [x] (2026-12-08) Step 8: finish-work on slice 1. Code review (three reviewers) and security review
    fixed; the design audit's findings and Paul's prototype changes of the evening built (one shape per
    kind of control and one button size, popups without a title band, feedback as a form, About and
    the + swapping, "/" on each page's main search, visitors writing a comment kept on the server
    while they sign in); docs, DESIGN.md, CHANGELOG and lessons written. The handbook's Ntumie chapter
    is updated with the release of the complete version (it describes what's live, linking pushed
    commits only).
- [ ] Slice 2 Keeping a collection.
  - [x] (2026-12-13) Step 1: bio and Show owner retired (`a89eb08`); no public hub response names
    its owner (`88674d9`).
  - [x] (2026-12-13) Step 2: three read settings (ADR-0075), `4061ee3`; migration with Paul's go.
  - [x] (2026-12-13) Step 3: Manage access, `d3f9e5c` (verify green; API e2e 326; browser 120 pass, 2 skipped). Invitation email approved in the prototype (emails.html
    `collection-invite`, `collection-invite-contributor`; Paul: "looks good"). Build order:
    (a) API: `collection_invitations` (collection, email, role, message, inviter, token hash, 30-day
    expiry; one per collection and email); `POST :id/shares {emails[], role, message}`: an active
    account is added at once, any other address gets an invitation; both get the email
    (`packages/email` collection-invitation, via the outbox); `PATCH :id/shares/:userId {role}`;
    invitations listed with the shares, their role changed or removed; the 3-person cap counts
    pending invitations; `POST /collection-invitations/accept {token}` for the invited address's
    session adds the share. (b) Web: the Manage access popup as the prototype's `shareHtml`
    (Add people by email → send step with chips, Reader/Contributor and Message → People with access
    with role selects and Remove asking first → General access select with an Undo toast → Copy link;
    at the cap the Upgrade fake door), opened from the reader toolbar's people icon for the owner;
    Share's link step gets "Anyone with this link can read it. Reset link" for the owner; the
    `/c/invite#token=` landing (as `/invitations/accept`). (c) Remove `/c/[id]/access`,
    `collection-share-access.tsx` and the operation helper's grant, revoke, set_visibility and
    reset_link.
    Added on Paul's decisions of 13 December (via the workspace session): invitation emails capped
    at 10 a day per account (`invitation_limit`, nothing queued past it); mail other than codes
    stops at `EMAIL_DAILY_SHARE` (20) a day and waits in the outbox until 00:00 UTC, codes never
    held (`email_outbox.counted`). The popup's "Everyone with access across your hub" link waits
    for slice 3's Manage › Access page. An ended session sends the person to sign in and back to the
    collection; the action isn't resumed.
    Done so far: API, email, types, the limits, API e2e (326 pass); web popup, forms, Share's Reset
    link, `/c/invite` and `/c/invite/continue`; old page removed. Open: browser suite, verify, look.
    Docs left for finish-work's docs stage: PRODUCT.md §1.5 and capabilities, design docs
    tenancy-and-access, sharing, monetization, collections-and-resources (publishing, allowance).
    After the commit, on the security review's findings: support mail keeps 5 a day of the
    20 (refused past it, `support_limit`), Contact support 3 a day per source, invitations the
    other 15 (`bb4da80`, `4d2f8ca`); told to Paul with step 4's brief.
  - [x] (2026-12-13) Step 4: Save a link and Start a collection signed in (prototype save.js); verify green, API e2e 331, browser 121 pass, 2 skipped. Build order:
    (a) API: destinations are every collection the person may write (policy service, holds
    respected), each with its sections and link counts, marked "last used" from the newest
    capture receipt whose collection is still writable, and the section last saved into there
    (the receipt's resource, else the last section); `newSectionTitle` (a heading after the last
    section, holding the link; in the receipt fingerprint); a link already in the collection
    answers `alreadySaved` instead of silently returning it; the server always names a new
    collection (the dated default, en-GB "Saved links, 13 Dec", de-duplicated); tags stop at 8
    (`maxTags`, `normalizeTags`, every DTO; collections-and-resources and bulk-import design docs).
    A replayed save answers `alreadySaved` as the first did (`capture_receipts.already_saved`).
    (b) Web: one Save a link panel as the prototype: the link with its preview and errors (the
    prototype's wording, example hosts named apart); the Collection field opening a step
    (Back, "Choose a collection", Find, New collection, You are here, Last used, the rest with
    link counts); the Section field opening a step (New section or New section "<typed>",
    sections with counts, Above the sections), a new section named in the field with ×, "No
    sections yet · + New section"; New collection shows the audience pill with its step and
    "You'll name it and describe it on the collection itself."; "Add a note or tags" (280, 8
    tags); Saving…; a missing domain shows "Not saved." with Save without a preview. Without a
    script the same choices post as radios and a select. After saving: an existing collection
    opens at the new link with "Saved to <section> in <collection>"; a new one opens with
    "Collection started. Name it, and say what it's for." Every signed-in Start a collection
    opens the panel with New collection chosen.
    The landing in Editing comes with step 5, which builds Editing in the reader; until then a
    new collection opens in the reader. The first hub is named "<First>'s collections" and
    nothing asks for a hub name first (Paul: "proceed, with the recommendations"; ADR-0069
    amended). `icons.tsx` removed with the old form.
    Removed: the signed-in branch of `start-collection.tsx` and `/start` for signed-in people
    (redirect to the panel); `collectionDescription` (API, types, form, draft); the
    Name/description fields, the "who can see it" fieldset and the collection radios list in
    `save-link-fields.tsx`; `GET capture/suggested-name`; `start-steps.tsx` and
    `start-collection-prompt.tsx` if nothing else uses them.
  - [x] (2026-12-14) Step 5: Editing in place in the reader, and the keeper's toolbar (prototype app.js dDoc,
    the D editing handlers, toolbar()); verify green, API e2e 326, browser 122 pass, 2 skipped. Build order:
    1. The mode menu gains Editing for those who can edit (owner and contributors): Editing, Compact,
       Detailed, each described. Editing is in the address (`?mode=editing`), so a new collection
       from Save a link opens in it, with "Collection started…" and the title selected.
    2. Lines by kind, in place: the title ("Name this collection") and description ("What this
       collection is for"); a section's title ("Section title") and description (500); a link's
       note ("Why it's here", 280); tags as `×` chips and the tag field (/tag: chips, suggestions
       from the collection, at most 8). Enter ends a line and opens the next; Backspace on an empty
       note or section description removes it; counts show in the last 40 characters.
    3. Adding: the end line "Type / for a link, section, note or tag, or paste a link"; `+` beside a
       line opens one below it (a section's `+` at its top); `/` lists only the kinds that fit
       there (Link, Section, Section description, Note, Tag). A pasted or typed link is added with
       "Looking up the page…" until its title comes; a collection's address becomes a reference;
       a link already there says so. A new section starts after the chosen line and takes the
       lines after it.
    4. Arranging: a click selects a line (Ctrl+click opens the link); the handle drags it, or opens
       Move up, Move down, Remove link/section; Alt+↑/↓ moves it. A link moves with its note, a
       section with its links; off a section's end a link goes into the next or previous one.
       Removing a section puts its links into the section above (or the top).
    5. Every change saves on its own, with nothing shown while all is well; a failure says so
       (Couldn't save, with Retry; Offline). Two people editing: a stale write is refused with
       the current version and the page reloads that line.
    6. The keeper's toolbar: Manage access and Delete collection at the left (the owner's), the
       mode menu, then Focus; Export arrives with step 6. Delete is the prototype's confirmation
       popup with the collection's impact (`/impact`), replacing the one on `/actions`.
    Decided (Paul, 2026-12-13): Editing needs JavaScript; without it the mode menu offers Compact
    and Detailed, and Editing says it needs JavaScript. An empty section is allowed: Editing shows
    "A section can't be empty: add a link to it." under it as a hint, and readers don't see it
    until it holds a link.
    API: contributors may change the title and description (the owner alone the read settings and
    delete); a section's title is editable (`PATCH` on a heading); a section may be empty
    (`requireNonemptySections` and `section_empty` removed, imports included); `DELETE` on a
    heading keeps its links. ADR-0007 and PRODUCT.md amended for these editing rules.
    Removed: `/c/[id]/edit`, `/c/[id]/sections`, `/c/[id]/reorder`, `/c/[id]/history`,
    `/c/[id]/actions` and their components and form actions (`section-actions.ts`,
    `reorder-actions.ts` and the rest only they use); `POST :id/transfer` with its service path
    (`ensurePersonalHub` there), DTO, types and tests; `GET :id/activity` with its service, types
    and tests; comments on/off (`collections.comments_enabled` by migration, `commentsEnabled` in
    the DTO and types, the `comments_disabled` answer); the operator's unpublish, which becomes
    "set to Only people with access" with its reason logged.
    As built: the operator had no unpublish (the owner's went in step 2), so `collection.restrict_access`
    ("Set to Only people with access") is a new operator command, refused by neither a hold nor the
    private people cap. Manage › Collections' Delete opens the collection, whose toolbar has the
    popup; its Edit and Add a link are offered to contributors. Listings and the collection's counts
    leave empty sections out. Deviations from the board: a section's handle and + sit beside its
    title (the board's offset lays them on its first link's); the tag field stays enabled at 8 so its
    limit message can be reached; "Collection deleted." as the toast. Left for later: the moved line
    isn't selected after a move; a change refused for a version conflict is dropped, not replayed.
  - [x] (2026-12-14) Step 6: Export one collection (prototype openExport). The keeper's toolbar
    (owner and contributors) has Export: "Export “<title>”", "One file, to read, print or pass on.",
    PDF (default), Word or Markdown with their hints, Cancel and Export; a plain form to
    `/forms/collection-export`, which passes the API's file through, so it works without a script.
    The API refuses readers (403); files are named after the title; each link carries its page's
    description and its note; sections with no links are left out.
  - [x] (2026-12-14) Step 6b: Private is premium (Paul, 14 December 2026; ADR-0078; API e2e 334, browser 126): public and link-only collections are
    free and unlimited; making a collection private is a premium feature with no free allowance.
    A free account choosing "Only people with access" (Save a link's audience pill, Share, Manage
    access, import drafts) gets the Upgrade fake door, recording interest, and the collection keeps
    its setting; the API refuses `visibility: private` from a free account (403). Existing private
    collections of a free account (production's unpublished ones become private) stay private and
    become read-only: those already added keep reading; no content edits and no adding people (the
    Upgrade fake door instead); the owner may still delete it, remove people, or switch it to Public
    or Anyone with the link, which unlocks it. Premium private collections have no people limit for now: the 3-person
    cap and its Upgrade door go (paid tiers are decided with subscriptions). The operator's "Set to
    Only people with access" still works (moderation, not a plan feature). A remembered default of
    private falls back to Public for a free account. An entitlement on the account marks premium
    (no plans are sold yet). Recorded in a new ADR amending ADR-0075, with PRODUCT.md, monetization,
    tenancy-and-access, sharing and the backlog row.
- [x] (2026-12-15) Slice 3 Hubs.
  - [x] (2026-12-14) Step 0: gap map (`ref/slice-3-gap-map.md`, git-ignored); Paul's answers in the Decision
    Log; the prototype amended to them first (AMENDMENTS.md, "Slice 3 decisions"; 21 journeys pass).
  - [x] (2026-12-14) Step 1: the model and the current hub, under today's screens. Migration
    `20261214130000_several_hubs` (the one-owner-per-person constraint dropped; `users.current_hub_id`,
    backfilled to each owner's hub). One home, `hubs/current-hub.ts` (`hubRole`, `hubsOf`, `currentHub`);
    every "the hub this person owns" lookup goes through it; `ensurePersonalHub` locks the user row; the
    session lists `hubs` and `currentHubId` (`hubId` stays the current hub until step 2). ADR-0079
    replaces 0001, 0014, 0017, 0018 and 0069; 0077 and 0078 amended; 0068 and the `partners` fake door
    removed (dropped in the 8 December gap map). Verify green (API e2e 403); browser 126 pass, 2 skipped.
    Left for later steps: the policy's `owned` set and `availability.ts` still compare `owner_user_id`
    (step 4 moves them onto `hubRole`, and `currentHub`'s fallback onto `hubsOf`); imports still make
    their hub when the draft starts (step 6, with the empty-hub migration); code comments citing ADR-0069
    describe today's hide-when-empty behaviour and change with it (step 6).
  - [x] (2026-12-14) Step 2: Your home, the switcher and Start a hub. Your home at `/home` (the logo's
    address; sections `/home/recent|shared|saved|communities`): with a current hub the left list (its
    page as visitors see it with Share only, Recent, Shared with me, Saved, Communities fake door,
    Manage); with none the person's banner, 3 cards and the library. What's new and Subscriptions are
    left out (Q8). The account menu's Your hubs (role, check on the current one; `POST me/current-hub`
    and `/forms/current-hub`), Start a hub / Start a new hub, Manage for staff only. Start a hub at
    `/hubs/new` (two steps, no bar) and `POST /hubs` (hub and first collection in the request's one
    transaction through Save a link's path; handle from the name avoiding handles, reservations,
    reserved words and usernames; 5 a day; audited `hub.started`, migration
    `20261214140000_hub_started_audit`). `/h/<id>` and `/@handle` are the visitor view for everyone
    (Back to your hub for people in it; `?sort=name`, API `sort`); a hub with no public collections
    opens (Q4). Removed: `/hub`, `OwnedHub`, the owner branches and `?view=public`, the menu's Your hub
    row, `SessionView.hubId`, `StartCollectionPrompt`, the owner's list rows and their CSS, the hub
    list's contributors. Shared with me leaves out hubs you have a role in.
  - [x] (2026-12-14) Step 3: the hub's Manage frame, Profile, Collections, Overview and the hub
    picture. Manage takes Your home's frame (`lib/manage-sections.ts`, `manage-nav.tsx`): the pages of
    the person's role in the current hub (owner: Overview `/manage`, Collections `/manage/content`, a
    Hub item with Access `/manage/people` and Profile `/manage/hub`, Import with New import and Review,
    the Audit log last), then the staff's pages as they were; a page outside the role says so, and
    someone with no hub and no staff role gets Not available. Accounts moved to `/manage/accounts`; the
    staff's collection list is Collection review (public and held only; `GET manage/collections`
    staff-only). Profile: the generated picture with Shuffle (`hubs.picture_seed`, migration
    `20261214160000_hub_profile`, which also audits `hub.description_changed` and
    `hub.picture_changed`), Upload as a fake door (`hub_picture`), name (60) and description (500, on
    change only) saved as each is left, the handle for the owner (`PATCH hubs/:hubId`,
    `GET hubs/:hubId/profile|handle-availability`, with a `retired` status). The hub picture is the
    person avatar's blocks in a square, seeded by `id` or `id#<seed>`, revalidated by ETag and versioned
    by `v`. Collections and Overview read `GET hubs/:hubId/manage/collections|overview` (Saves only;
    questions, imports and collection invitations waiting; latest 3 collections and comments).
    Removed: the four-tile mark, Settings › Hub and the `Profile`/`PATCH profile` hub fields,
    `profile/handle-availability`, `OperatorNav` and `ManageNavigation` with their CSS, the shared rows
    of Manage › Collections. Left for later steps: Comments, People and manager/editor sections (4, 5),
    Access by collection (5), Hide and Delete hub (6), Analytics and Subscribers (6).
  - [x] (2026-12-14) Step 4: people and roles. Migration `20261214180000_hub_people` (`hub_members`,
    `hub_invitations` with hashed single-use tokens, 30 days; the audit's `hub.member_*` actions and
    manager/editor roles). `hubRole`/`hubsOf`/`currentHub` read memberships (owned first); the policy
    resolves hub role → direct share → link key → public in its one plan query (`hubRoleSql`), with
    `canDelete` (runs, or an editor's own collection: the one place `creator_user_id` counts) and
    `hubRole` replacing `isOwner`; `availability.ts` lets the hub's people past holds and a stopped
    owner. Private follows the hub owner's plan (`requireHubPlan`, `requireOwnerPlan` for Start a hub;
    `SessionHub.premium`, `capabilities.premiumHub` for the Upgrade door). Manage › Hub › People
    (`/manage/people`; Access moved to `/manage/access`): people with role and since, invitations with
    Resend and Revoke, Invite people (Editor or Manager for the owner, editors for a manager), role
    menu (owner), Remove and Leave with the prototype's confirmations; `HubPeopleService` locks the hub
    row for every change. Invitations mail through the outbox (`renderHubInvitation`), spend the day's
    sharing emails, and accept at `/invitations/accept` (a hub token is told from a service one by
    `POST hubs/invitations/check`), signed out through sign-in or sign-up
    (`/invitations/accept/continue`); accepting makes the hub current. Managers get the owner's Manage
    but owner-only pages; editors Collections, People and their own Audit log events; imports are for
    those who run the hub. Manage access lists the hub's people with fixed roles above the
    collection's; the discussion badges Owner/Manager/Editor/Contributor; the bar's people menu lists
    `keepers` by role (replacing the activity-derived contributors list and `contentActions`); names
    link to the oldest hub their person owns (Q5); the switcher shows each role; Save a link offers
    every hub's collections. Q11: shares kept, unlisted while a hub role covers them. Left for later
    steps: Ownership and Transfer (6), Access across the hub and the Audit log's hub scope (5),
    the self-delete guard (6).
  - [x] (2026-12-14) Step 5: Access, Comments and the Audit log across the hub. Manage › Hub › Access
    (`/manage/access`, `/manage/access/<collection>`; `GET hubs/:hubId/manage/access`, those who run the
    hub): everyone with access across its collections by person (Reader / Contributor / Remove, Remove
    asking first; managers and editors with their fixed hub role, their direct shares unlisted (Q11);
    invited addresses), Shared by link (Copy link, Reset link, Turn off with Undo), the collection
    select, Find a person in the browser only; changes through `/forms/access-role|link-reset|
    access-visibility`. Manage › Collections' Access and Manage access's "Everyone with access across
    your hub" (for a collection in the current hub) open it filtered. Manage › Comments
    (`/manage/comments`, owner and manager; `GET hubs/:hubId/manage/comments`, cursor bound to hub and
    filters): discussions newest first, collection select, All / Waiting / Answered / Hidden counted
    across the hub, Hide or Show through the discussion's own moderation (`comment-hidden|shown`
    notices), a row opens its discussion; Overview's waiting questions open it on Waiting, and Latest
    comments gets All comments. The Audit log (Q7, ADR-0024 widened): the current hub's events
    (everyone's for owner and managers, an editor's own), each person's sign-ins, the team's for the
    team; entries carry `kind`, `collectionTitle` (the current hub's own events only, also searched)
    and `actorRole`; the page rebuilt to the prototype (day headings, past-tense sentences, rows open in
    place, Search, Kind, When with Custom days resolved in the reader's zone). Removed: `GET me/people`,
    `listPeople`, `HubPerson`, `peopleRows`, the old Access list, Overview's `newestWaiting` stand-in,
    the audit table (`AuditEffect`, `auditTarget`, the Action filter, `audit-filter*` CSS).
    Deviations: no Subscribers or Blocked (Q8); no Where from or session filter (not recorded); Kind
    offers the kinds the reader's role can hold; Search applies on Enter; every unanswered discussion
    is Waiting (no "?" test, no Comment pill); an event has no address of its own; Access isn't
    paginated; retention copy follows SECURITY.md.
  - [x] (2026-12-15) Step 6: hide, delete and transfer. Migration `20261215100000_hide_delete_transfer`
    (`hubs.hidden_at|hidden_by_user_id|deleted_at|delete_after|deleted_by_user_id`, `hub_transfers`,
    `import_drafts.hub_id` nullable, the audit's `hub.hidden|shown|deleted|restored|transfer_*`).
    Out of sight is one home, `hubs/availability.ts` (`openHub`, `openHubJoin`, `hubInSight`,
    `availableCollections`), used by the policy, the hub's page (`GET hubs/:id` and `by-handle` now
    read the viewer and return `state` to its people), Discover, search and name links; while a hub
    is deleted only its owner has a role in it (`hubRole`, `inHubOf`, `hubsOf`). The owner's Hide /
    Show, Delete hub (handle typed, 30 days) and Restore (`HubLifecycleService`, `/forms/hub-state`)
    in Manage › Hub › Profile, and Show it again / Restore it on the hub's page; the purge job
    (`purgeDeletedHubs`, in the API's maintenance tick). A hub is never empty: the last collection's
    Delete offers its owner Delete both (`withHub`, the hub's 30 days) and tells anyone else why
    (`hub_never_empty`), counted under the hub's row lock. Transfer (`HubTransferService`): People's
    Ownership card for the owner (a manager of 7 days, the free-plan warning when the hub has private
    collections, Cancel transfer), the email (`renderHubTransfer`) to `/invitations/accept`
    (`invitations/check` tells a transfer from an invitation), accepted by the manager it names;
    it lapses on demotion, removal, leaving and the hub's deletion; Overview's "Your transfer to X is
    waiting for them to accept". Imports: a hubless person's draft waits on them and its hub is made
    with its first committed collection. Q10: deactivating or deleting the account is refused
    (`hub_has_people`) while it owns a hub with managers or editors; /account lists them with Hand
    over. The separate migration `20261215110000_delete_empty_hubs` (with a test of its own in
    `tooling/`) waits for Paul's go and is not applied to the dev database. Removed: ADR-0069's
    hide-when-empty remnants and comments, `requireActiveOwner`/`ownerActive` (now
    `openToNewPeople`), the hub page's owner-active-only check, `HubPeopleList`'s local `Confirm`
    (now `ConfirmPopup`). Deviations: no subscribers and no "they're told" (slice 6); no Export link
    in Delete hub (slice 7); the confirmations are notices without the hub's name; a deleted hub
    leaves its managers' and editors' switchers; accepting a transfer is one audit row (the
    prototype writes two); Settings' refusal lives on the current /account page until slice 4's
    Leave Ntumie. A hidden or deleted hub reads as the prototype's "Not available".
  - [x] (2026-12-15) One page width (Paul: "now the page is used well, let's go with that"): Your home,
    Manage and a hub's page share one centred measure, 60rem, so the side list stays in place between
    them; a collection's row in Manage has its facts in columns the rows share; Not available takes the
    measure instead of the side list's column. Start a hub keeps sign-in's small card. Settings takes
    60rem when slice 4 builds it (the prototype has it); the service's wide tables take the full width
    in slice 5.
  - [x] (2026-12-15) Review fixes: a deleted hub takes no new work (`hubForNewWork`, session
    `newCollectionHubId`); Manage's and the hub's collection pages page by the database's exact
    timestamp (`recent-page.ts`); inactive members show in People to those who run the hub; a transfer
    waits while its owner isn't active; stopping an account cancels the hub invitations it sent;
    someone who joins during a hold can't open the held collection; failed role changes, Show and
    Restore say why; an invitation survives a limit or an outage.
  - [x] (2026-12-15) Finish-work: code review (1 P1, 2 P2, 4 P3) and security review (2 medium, 1 low), all
    fixed with tests: a deleted hub takes nothing new, a hold keeps out people who join after it, no transfer
    while the owner is stopped, exact-time paging, inactive members listed. Docs brought to the several-hubs
    model. The design audit waits for slice 7, as in slices 1 and 2. The migration that deletes hubs with no
    collections is held until Paul releases it.
- [ ] Slice 4 Sign-in on Zitadel. The contract is approved (workspace
  `plans/shared-identity/tasks/sign-in-service.md`, with 07cb2ac, 11f6340, 7de69be, 30fff23 (Ntumie's API joins `auth-signin-ntumie`) and 8d25c44 (auth emails codes and links;
  pages `/sign-in/new-password?token=`, `/invitations/accept?token=`, `/sign-in?invite=`): an invited existing
  account gets the role only when it signs in with the emailed `invite`); auth has built the service
  and offers a rehearsal endpoint on request. Carry into the slice: Replace authenticator says the old
  app stops once you continue (Zitadel holds one authenticator); "Last used" is kept by Ntumie from
  `credentialId`; `flow-expired` goes back to the email step; pass the visitor's real IP.
  Account center (Paul, 8 December, relayed by auth): sign-in changes, Confirm it's you and Leave live at
  account.ntumie.link, which ships with Ntumie's Settings slice; the account center keeps the official
  first and last name and the email, Ntumie keeps how the person is seen (display name, username,
  photo, bio), and Settings › Account calls Ntumie's "Display name" (Create your account's name: superseded
  by the 16 December decision (4), both names, sent to the service);
  Settings drops Deactivate, Restore and Cancel deletion and their endpoints; leaving first asks to
  transfer or delete owned hubs, then opens Leave Ntumie; the account center links back to
  `/settings/account`.
  Contract (workspace sign-in-service.md, "The account center", 415d650): Your account and Delete my
  account call `account/link {sub, section?}` (`section: "leave"`) and redirect to its one-time url
  (60 s). Leaving is a hook on Ntumie's API: `POST {"sub"}` signed `Signin-Signature: t=<unix>,
  v1=hex(HMAC-SHA256(t + "." + raw body))` with Ntumie's sign-in key; refuse a `t` more than 5 minutes
  off; answer 409 `{message, url}` while the person owns hubs (the account center shows it and deletes
  nothing), else delete in one transaction and answer 200, idempotently (gone already: 200); auth
  deletes nothing on a timeout (15 s) or any other answer. Names (superseded: required at sign-up and
  at an invitation's set-up, Decision Log 16 December); `person {sub}` gives the email. Passkey set-up passes
  `setup/passkey/begin`'s publicKey (residentKey required, rp.name "Ntumie") to
  `navigator.credentials.create` as given, base64url-decoding `challenge`, `user.id` and
  `excludeCredentials[].id`, and sends the credential back as JSON with base64url fields.
  Revised (175454d): a sign-in through Ntumie is no proof for the account center, which asks "Confirm
  it's you" itself (a passkey bound to account.ntumie.link, else password, authenticator code and an
  emailed code Ntumie never sees); each product's passkeys are its own (Ntumie's stay on ntumie.link).
  Nothing changes in what Ntumie calls.
  Superseded (Paul, 13 December 2026, relayed by auth; workspace sign-in-service.md "Settings",
  0ba46e1): no account center. Ntumie's own Settings change the account through the sign-in service
  (Your account, Sign-in and security), reusing auth's approved account screens without their bar or
  address. Confirm it's you is always two (`confirm/start`); a change needs a flow that proved two
  things within 10 minutes, else flow-expired, then Confirm it's you inside the change's popup and a
  retry. Endpoints: `methods`, `name`, `email/change` (+ `/confirm`), `setup/passkey/*`,
  `setup/password`, `setup/totp/*`, `remove` (never the last way in), `account/leave` (after Ntumie's
  own checks and data deletion), `person`. No account/link, one-time link or leave hook.
  `confirm/start` takes `{idToken}` (relayed by auth, 13 December 2026; workspace sign-in-service.md,
  ff8789f): right before the call Ntumie's API refreshes the person's sign-in with their refresh
  token (offline_access, refresh-token grant on Ntumie's Zitadel app) and sends the fresh id_token
  (azp/aud Ntumie's client, issued within 5 minutes), never the person's ID; a failed refresh sends
  them to sign in again; anything else is 403 not-allowed. `person` still takes `{sub}`. Prototype
  these two Settings pages in Ntumie's prototype first (Paul asked).
  - [x] (2026-12-16) Step 0: gap map (`ref/slice-4-gap-map.md`, git-ignored); Paul's answers in the Decision
    Log; the prototype amended (both names at sign-up; a code for a new address's invitation). Steps 1-8
    in Plan of Work, "Slice 4".
  - [x] (2026-12-16) Step 1: the sign-in client (`apps/api/src/signin/`: the service's client, the OIDC
    part with the ID token checked by `jose` and the callback checked as Ntumie's own, the settings
    validated at startup) and the contract's stand-in (`test/fixtures/signin-fake.ts`, the service and
    the issuer over HTTP), proved by `test/signin-client.e2e.spec.ts` and unit tests; `jose` and `zod`
    are the API's own dependencies.
  - [x] (2026-12-16) Step 2: migration `20261216180000_sign_in_identity`, additive: `users.auth_subject`
    (numeric, unique), `given_name` and `family_name` (both or neither), and `sign_in_passkeys` (auth's
    passkey ID, the credential ID, added, last used); the database's refusals proved by
    `test/sign-in-identity.e2e.spec.ts`. The schema now also declares `idx_collection_invitations_email`,
    which a slice 2 migration made, so `migrate diff` reports no difference.
  - [x] (2026-12-16) Step 3: sign-in on the service (verify green: API 455; web 67; browser 131 pass, 2
    skipped):
    - API: `apps/api/src/signin/` (controller, service, accounts linking per identity-sso rule 5),
      `apps/api/src/sessions/` (Ntumie's own sessions, table `user_sessions`, migration
      `20261216200000_user_sessions`; cookies `session` and `signin` from `@ntumie/config/cookies`).
    - better-auth is removed whole: `apps/api/src/auth/`, email-code sign-in and its emails, Google,
      the account pages, `/confirm`, Settings › Sign-in and security, service-invitation acceptance,
      the bearer plugin. Operator pending deletion and its prune stay until step 5.
    - The drop of better-auth's tables is held in `ref/held-better-auth-drop/` for Paul's go at release.
    - Web: the prototype's cards for Sign in (email, how, password, second step, reset, new password),
      Create an account (email, code, names and passkey or password) and Start a collection (step 1 of 3).
    - Tests: the API e2e suites and the browser suite run on the stand-in; `test/sign-in.e2e.spec.ts`
      and the browser's "signing in and creating an account" journeys are new. The tests of what step 3
      removed (service invitations and their administration, email change, recovery, Google) are
      deleted, for steps 4 and 5 to rebuild.
  - [x] (2026-12-17) Step 4: invitations, all Ntumie's own (verify green: API 463; browser 133 pass, 2 skipped):
    - API: `POST /api/v1/invitations/preview` (team, hub and transfer, replacing
      `/hubs/invitations/check`) and `POST /api/v1/invitations/team/accept`
      (`apps/api/src/modules/invitations/`, `apps/api/src/operations/team-invitations.ts`); team
      invitations last 3 days; migration `20261217090000_team_invitation_states` ends `verifying`
      and `declined` rows as cancelled and narrows the states.
    - The admin's invitation goes to the ntumie. account's address at deploy, unless that account is
      an admin or its invitation waits; `BOOTSTRAP_ADMIN_EMAIL` and the unused Google settings are
      removed from the stack file, release file, `.env.example` and tooling.
    - Sign-up takes the names given on an invitation's card, so set-up asks only how to sign in.
    - Web: the prototype's one light card at `/invitations/accept/continue` (no longer works, another
      account, Own a hub, Join a hub or the team), names, code and Choose how you'll sign in for a new
      address, sign-in for an account; the role is given once the invited address is in. The old
      hub and transfer resume pages are removed. Collection invitations keep `/c/invite`.
    - The held better-auth drop also drops `verifications`.
  - [x] (2026-12-17) Step 5: Settings (verify green: API 470, web 69; browser 132 pass, 2 skipped, and the one failure fixed and rerun alone);
    Paul approved its decisions (Decision Log, 17 December 2026):
    - API: `apps/api/src/signin/sign-in-settings.{controller,service}.ts` under `/api/v1/me/sign-in`
      (view, confirm start and its steps, name, email and its code, passkeys, password,
      authenticator) and `/api/v1/me/leave`; the change flow lives on the session (migration
      `20261217120000_settings_changes`: `change_flow`, `changes_until`, passkey names,
      `password_changed_at`; self-deactivated accounts made active). A sign-in with a passkey or the
      authenticator, or a confirmation, opens changes for 10 minutes and sets `verified_at`; every
      credential change ends the other sessions; each change is audited (`security.*`,
      `account.left`).
    - Leave: hubs with managers or editors are handed over first; then `deleteAccountData`, then
      `account/leave` (or `people/remove`). Operator Delete account deletes at once; pending deletion,
      Cancel deletion and the prune are removed. Dropping `self_deactivated` and
      `deletion_scheduled_for`, and deleting the accounts still waiting, is held in
      `ref/held-account-deletions/` for Paul's go. **Reversed in slice 5** (Decision Log, 17 December
      2026, each product runs its people's lifecycle): deleting waits 30 days through Leave (the
      person can cancel) or the admin's Deactivate; `self_deactivated` and `deletion_scheduled_for`
      stay, and that held folder is superseded. Slice 5 step 3 rebuilds it.
    - Web: `/settings/{account,security,notifications,device,leave}` and `/left`; each change a
      server-drawn dialog (`?change=`), upgraded to a modal; `lib/settings-forms.ts` handles the forms.
      Removed: `profile-editor.tsx`, the settings field and time zone components and the `(editor)`
      route.
    - Prototype amended: Confirm with the password is two screens (AMENDMENTS.md).
    - Tests: `test/sign-in-settings.e2e.spec.ts` (9) and four `[settings]` browser journeys; the old
      Settings journeys moved to the new pages, the username-suggestion and section-drafts journeys
      removed with the controls.
  - [x] (2026-12-17) Step 6: records and docs. ADR-0080 replaces ADRs 0004, 0010, 0033, 0035, 0039,
    0040, 0041, 0044, 0046 and 0065 (removed) and the Google part of 0036; 0002, 0023 and 0042 follow it.
    The design docs, SECURITY.md, runbooks, ARCHITECTURE.md and AGENTS.md describe sign-in on the
    service (`docs/design-docs/sign-in.md`).
  - [x] (2026-12-17) Step 7: rehearsal against auth's local stack (auth `origin/main` aee7af0f0, its
    `deploy/dev` with Ntumie set up, at web 3004 and API 4004): a passkey account, then the full name,
    the email and its code, a password, the authenticator, signing in again with the new address, the
    password and the authenticator, the authenticator off with the passkey, and Leave Ntumie, whose
    last auth mail was "Your Ntumie account was deleted"; every step passed. The API's sign-in
    settings are wired for production: network `auth-signin-ntumie`, secrets
    `ntumie_signin_key_20261216_v1` and `ntumie_signin_client_20261216_v1` (`SIGNIN_KEY_SECRET_NAME`,
    `SIGNIN_CLIENT_SECRET_NAME`), client ID 404263537427353098, issuer `https://auth.hashikome.com`.
  - [x] (2026-12-17) Step 8: finish-work. The code review confirmed 11 defects. Fixed with a test
    that fails before the fix: a session's renewal never reached the browser (the row now decides;
    the cookie keeps 400 days), the admin's Leave refusal, a refused Accept on the invitation card,
    Start's card lost on a refused email step, a refused resend's countdown (auth's `Retry-After`
    now reaches the web). Fixed with a test, not run without the fix: reactivating left an old
    deletion schedule. Fixed without a test: the theme form's return, unreported refusals,
    sign-outs at auth with a made-up visitor. Not fixed: a removal at auth that fails is not
    retried (tech-debt tracker; the owner's decision); a change whose own session is ended mid-call
    isn't audited (low; left as a note). The security review found nothing at its bar; untested
    hardening: an authenticator half set up is cleared at sign-in, sign-out and leaving, and only a
    flow's first `confirmed` opens the change window. `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`
    are `SERVER_SECRET` and `API_PUBLIC_ORIGIN`; the unused username-availability route is removed.
    Verify green (API 470, web 69); browser 135 pass, 2 skipped.
  Sign-in service changes (relayed by auth, 14 December 2026; auth branch product-emails, contract
  workspace 0d8cf6c, unreleased): `invitations` takes optional `team`, `as`, `inviter` (wording only)
  and answers with `sub`; new `invitations/revoke {email}` (the link then answers expired); every
  product's sign-in emails share one layout ("This link/invitation expires in …", a "Sent to
  <address> …" footer and a note). Turn off authenticator is neutral, never red (design-taste.md
  644b4ba; prototype and ui-patterns amended).
  Settings rule (Paul, 14 December 2026, relayed from the Soko session; workspace design-taste.md):
  a setting is changed in place or in a dialog, never in a form that expands elsewhere on the page.
  Change name, Change email (the new address, then its code) and Change password each open a dialog,
  after Confirm it's you when one is due; HashiNet's Settings is the model. The prototype's expanding
  forms (settings.js `sec.pw`, `form.sec-setup row-open`, and any like them) are amended before slice
  5 builds them.
  Prototyped (13 December 2026): one Settings list, no split by owner in the interface (Paul: "identify
  the roles, not split them in the interface"). Who keeps what:
  - Sign-in service (Zitadel): full name (first and last, `name`), email (`email/change`), passkeys,
    password, authenticator (`setup/*`, `remove`), the account itself (`account/leave`), and the notice
    email for each change.
  - Ntumie: display name, username, picture (Gravatar or a drawn portrait), time zone, notification
    choices, member since, each passkey's added and last-used dates, Download your data, and the
    checks and data deletion before `account/leave`. On this device stays in the browser.
  Auth sends the sign-in emails (confirm, reset, the admin's invitation) in Ntumie's look and words,
  from Ntumie's address; the service answers "sent", never a code (Paul, 8 December 2026). Hub and
  moderator invitations stay Ntumie's.
- [ ] Slice 5 Running the service.
  - [x] (2026-12-17) Step 1, the team model: `team_members` (one admin, managers, moderators; the
    migration copies operators as moderators and only the ntumie. account's admin grant), the rank
    rule in `team-policy.ts`, invitation role `moderator` and `manager`, `SessionView.teamRole`, the
    side list's Service and Platform groups. The grant tables wait in `ref/held-team-grants/`.
  - [x] (2026-12-17) Step 2, Team: one page for admins and managers (People's form), with its
    invitations waiting or lapsed in the last 30 days; invite by rank, Resend, Revoke, Remove with a
    free-text reason (`audit_logs.note`), the admin's role menu; each row says what the reader may do.
    A manager's moderator invitation names them as a manager. `admin:recover` re-sends only the
    ntumie. account's invitation, and the waiting admin invitation replaces `admin_bootstrap` (held
    drop). Fixed from step 1: a moderator without a hub opens on Collection review.
  - [x] (2026-12-17) Step 3, Accounts: rows open in place at `/manage/accounts/<id>` with every hub
    and its role, how they sign in (auth's `person`, outside the transaction), devices, the team
    role, and invitations waiting for a searched address; one row of actions with free-text reasons:
    Sign out, Suspend or Lift the suspension (managers and the admin, below their rank), Deactivate or
    Reactivate (the admin). Every hub a person owns blocks Leave and Deactivate. Deactivate and Leave
    wait 30 days (`deletion_scheduled_for`); a leaving person's session reads only their deletion,
    Cancel deletion and sign-out; a deactivated one is refused sign-in by name. What they wrote in
    others' hubs keeps their name, marked Deactivated. Reasons are free text everywhere (500 at most,
    old fixed reasons converted to their words). The admin's immediate delete, `account/leave` and
    the account detail page are gone; Verify identity waits for step 8.
  - [x] (2026-12-17) Step 4, Holds: find a public, open collection by its link or ID (a `/c/<id>`
    address or the bare ID; anything else isn't shown), Hold with a free-text reason, the held list
    newest first (20 a page, with its count) and Release from its row. A hold keeps what the public
    saw (migration `20261217220000_hold_snapshot`: `title`, `hub_handle`, `links`), so the team never
    opens a held collection; the owner's held note carries the reason. Gone: the hold-distribution
    "restrict" action, `GET manage/collections`, `GET operations/collections/:id`, Collection review
    (`/manage/collections` and its `[id]`) and the shared Manage table it was the last user of. Paul's
    live notes 61 and 62: Service reads Hubs, Holds, Reports; Platform reads Team, Accounts.
  - [x] (2026-12-18) Step 5, Hubs (managers and the admin): find a hub by name, handle, owner or ID
    (bare or `hub-<id>`); rows open in place at `/manage/hubs/<id>` with its facts, people and public
    collections. Hold hub and Release hub (migration `20261218010000_hub_holds`: `hub_holds`, one row a
    hub, its version the hub's). A held hub is out of sight for everyone outside it (`openHub`,
    `openHubJoin`), takes no one new (invite, resend, accept, a collection's invitation), can't widen a
    read setting, reset a link or share; its people see the reason on the hub's page. On a held hub the
    admin also hands it to one of its managers or editors (the old owner leaves it; with none, a
    blocked popup says to close it) or closes it (`hubs.closed_by_team`: deleted like a hub, out of
    sight for its owner too, purged after 30 days unless the admin reopens it, still held). Every hub
    action is audited with the hub's ID. A moderator has no hub commands.
  - [x] (2026-12-18) The admin from the server: `admin:bootstrap-admin EMAIL` invites the first
    admin (only while there is none), `admin:transfer-admin EMAIL` moves the role and the ntumie. hub
    to someone on the team; both at an interactive terminal, the address typed again, audited.
    `admin:recover`, the fixed ntumie. account and its startup invitation are gone; the ntumie. hub
    is made for the admin (`official-hub.ts`). With no admin, the status route says so.
  - [x] (2026-12-18) Step 6, Reports: a reader reports a collection, a hub or a comment that anyone
    can read (the flag on the collection's toolbar and the hub's page, Report in a comment's menu;
    never their own, a private collection or the ntumie. hub), one waiting report each, at most 20 a
    day (`reports` table, `POST /api/v1/reports`). Manage › Service › Reports, for the whole team,
    groups them by what was reported, waiting first then Done (30 days): Hold, Hold hub (managers and
    the admin), Hide comment, Dismiss, Pass to a manager (a moderator, on a hub), Pass to an admin (a
    manager), each with its reason and audited; holding in Hubs or Holds closes the reports it
    answers, and a hub's panel shows its open reports. A comment the team hid stays hidden: its hub's
    people see it marked and can't show it again (`hidden_by_team`). The reporter hears back in
    slice 6.
  - [x] (2026-12-18) Step 7, Audit log: the team's events by role (the admin all; a manager account,
    hub, hold, report and team actions; a moderator hub holds, holds and reports; each their own);
    sign-ins each person's own, the admin also the team's (no one else's); a hub's owner and
    managers read the team's holds and hub actions on it, and anyone its actions on their account,
    as "The Ntumie team" (who acted is never sent, nor found by search); a team action keeps the
    country Cloudflare reports (`audit_logs.country`), never an address or device; team events kept
    two years (`team-audit.ts`).
  - [x] (2026-12-18) Step 8, the 30-day deletion and Verify identity: the maintenance job deletes an
    account 30 days after Leave or Deactivate (its access and every invitation it sent or was sent,
    then their comments and the person; the links and sections they added to others' hubs stay
    without a name), queues its account at
    auth in `pending_removals` in the same transaction and retries `people/remove` with a growing
    wait until auth answers; a sign-in with a subject still queued is refused (`sign_in_deleted`).
    Verify identity in Accounts (admins and managers, below their role; active or suspended
    accounts): three answers, none of them public, matched whole, the count only, two needed,
    three checks an account a day and five a week, audited with the count and reason, never the
    answers. Removing someone from the team never touches their account. The Audit log tells an
    owner or manager of the team's actions on every hub they run, closed ones too. The sign-in
    client's unused `account/leave` call is gone.
  - [x] (2026-12-18) Check recovery answers: built as Verify identity in step 8 (the answers, none
    public, matched whole; the count only; 3 checks a day and 5 a week; audited without the answers).
- [x] Slice 6 Hearing back (branch `slice-6`, merged into local `main` 23 December 2026; plan below).
  - [x] Step 1, Subscriptions (18 December 2026). A signed-out Subscribe replays for whoever signs
    in (`PendingAction.anyone`); Discover's hub order stays until slice 7.
  - [x] Step 2, Blocking (19 December 2026). The hub's people are told `person_blocked` when they
    share with or invite a blocked account; the blocked person meets the action's usual refusal.
    Blocking also drops invitations to them in the hub; the Audit log files it under Access.
  - [x] Step 3, Notifications as events (19 December 2026; verify green; browser 139 pass). Rows
    hold ids only and are drawn when read; a collection is named as the reader may see it now, or
    by the hold's snapshot. An outcome notice outlives what it's about (hub and collection set
    null), so it reads "a hub" or "a collection". Import has two kinds: `import_ready` (found each
    minute once a draft's lookups settle) and `import_done`. Held and released open the
    collection. A comment and its notices share a transaction (query budget 12 → 14). Clear all
    and `users.notifications_cleared_at` are gone; the gear opens Settings › Notifications.
  - [x] Step 4, What reaches you (19 December 2026; verify green). `users.notifications_off`
    holds the groups turned off (CHECK on its members); off groups are filtered when read, from the
    list and the badge. `GET|PATCH /api/v1/notifications/settings`; a hub's switch is its
    subscription's mute. Each card is one form: a switch saves it as it changes, Save without a
    script (not offered on the hubs card while its switches are disabled).
  - [x] Step 5, What's new (22 December 2026; verify green). `GET /api/v1/me/whats-new` works
    each item out: waiting questions (Overview's "waiting": no accepted answer) on the current
    hub's collections and those the person contributes to, not their own, up to 5, first; then,
    newest first, the people subscribed now who subscribed in the last 7 days (owner and managers;
    from `hub_subscriptions`, so subscribing again counts once), collections their unmuted
    subscriptions first published in 7 days (`published_at`, open hubs, up to 4) and this week's
    saves of the hub's collections by people outside the hub (up to 2).
    Six at most. With a hub, `/home/new` after Recent; without, a card beside the library (the
    page redirects to `/home`).
  - [x] Step 6, Analytics (22 December 2026; verify green). `collection_daily_views` (by source
    category: discover, search, hub, shared, other; never the referrer) and `resource_daily_clicks`
    (external links only), counted once per beacon through `reading_events` (the event id alone,
    kept two days); daily rows kept 180 days by the maintenance tick, `hub_daily_subscribers` too.
    `POST collections/:id/views` and `POST resources/:id/clicks` check the policy (a link key goes as
    `k`, never kept) and skip the hub's people and contributors (`keeps`); the web sends the view
    once the page is visible and the click with `keepalive`, the link staying direct. `GET
    hubs/:hubId/analytics?period&collection` for owners and managers. Views, clicks and
    subscribers are exact; a count of saves from 1 to 4 is "few" ("fewer than 5") in Analytics,
    Overview, Manage's collections and What's new (its saves row from five), and a saves change
    is hidden when either side is "few" (Paul, 23 December 2026: hide saves only; the rule is
    what the page shows, not a guarantee, since a day's few can be worked back from a total).
    Saves count readers only: the hub's people are left out, as from views. Manage › Analytics after Comments for runners, the
    team's service tab beside it; Overview's Views tile, Analytics link and each latest row's
    views; the reader toolbar's chart icon. The team-only page and its CSS are gone.
  - [x] Step 7, Docs and close-out (23 December 2026). ADR-0082 (notifications as stored events)
    and ADR-0083 (first-party reading counts, amending ADR-0070); ADR-0079 widened with
    subscriptions and blocking; notifications, hub home and subscriptions, people and hubs, Manage,
    PRODUCT, RELIABILITY, SECURITY, the privacy page (who sees subscribers; counts 180 days,
    notifications 90) and the CHANGELOG. Help already says what Subscribe does; the board adds no
    topic.
  - [x] Close-out (finish-work, 23 December 2026). The reviews' fixes: a block removes only the hub
    invitations its blocker could revoke, audited as revoked; a notice names a readable collection
    by its current title; every open draft is checked for "ready" each minute, so stuck drafts
    hold up none (`import_done` carries no counts); a view's source comes from an in-memory trail
    of in-app addresses (`PageTrail`), since the referrer carries only the origin; seeded guides are
    published as made; owning the ntumie. hub ends its new owner's subscription; the toolbar's
    Analytics shows only for the current hub's collections.
    Paul, 23 December 2026: a collection's contributors' saves are not readers' saves either
    (`readerSave`, one home for Analytics, Overview, Collections and What's new). Whose save it
    is is fixed when saved (`collection_saves.by_keeper`, migration `saves_by_keepers`), so adding
    or removing a role can't reveal by difference whether someone saved.
- [x] Slice 7 Finding and moving (branch `slice-7`, merged into local `main` 23 December 2026; plan in
  `completed/slice-7-finding-and-moving.md`, with Paul's answers of 23 December 2026). Discover and
  search, Import with Undo, Export, Download your data; finish-work's design audit over slices 1 to
  7. The complete version waits for Paul's word to push.

## Surprises & Discoveries

- The gap is in the model more than the screens: one hub per person (`Hub.ownerUserId @unique`,
  `apps/api/prisma/schema.prisma:72`), better-auth sign-in, operator/admin grants, and a published
  flag plus a link-sharing switch where the design has three read settings.
- The prototype gave public collections `ntumie.link/<handle>/<name>` links. Paul kept `/c/<id>`
  (below), and the prototype was corrected.

## Decision Log

- Decision: what the locked prototype doesn't have is retired, not kept: the profile's bio (the
  prototype's profile is name, username and timezone), the hub's "Show owner" setting (a comment's
  author links to their hub whenever it's public, as the prototype's `whoName` does), and the
  `?item=` item links (editing in place replaces the edit page that writes them). Their columns,
  fields, API and tests go in slice 2, with a migration Paul approved here.
  Rationale: "if they are not in the new design then we retire them."
  Date/Author: 2026-12-08 / Paul

- Decision: one shape per kind of control, wherever it sits: every button a rounded rectangle at
  `radius-control`; pills only for tags, chips and segmented filters; cards, popups and sheets keep
  their larger radii. The prototype changes first (the hashikome-ef session applies it), then the
  build follows it, starting in slice 1's finish.
  Rationale: a button that changes shape from page to page isn't read as the same control; the
  account center chose rounded rectangles, so Ntumie and its account center read as one product.
  Date/Author: 2026-12-08 / Paul (prototype note #55)

- Decision: the redesign ships as a complete version, never as a stand-in. Each slice ends with
  finish-work and a local fast-forward of `main`; `main` is pushed (which deploys) only when the
  slices so far make a version where every screen, Help answer and official guide matches what the
  product does. Nothing temporary bridges a gap a later slice closes: Help keeps the designed answers,
  and each one becomes true when its slice lands. Help and the guides describe sign-in (slice 4),
  the read settings, Manage access and Export (2), hubs and their Manage (3), Report (5) and Import's
  place in Manage (3, 7), so the first complete version is the seven slices together.
  Rationale: "we can't afford putting fixtures now then remove them later."
  Date/Author: 2026-12-08 / Paul

- Decision: each slice is built whole, then finish-work runs on it in full (code and security review,
  simplify, design audit and design build of its screens, docs, CHANGELOG, handbook, lessons,
  cleanup) before the next slice starts. design-audit and design-build may also run on a screen while
  it is built.
  Rationale: issues are fixed early, in small batches; one found after later slices built on it costs
  more.
  Date/Author: 2026-12-08 / Paul

- Decision: every collection's link stays `ntumie.link/c/<id>`; a link-only collection's adds its key.
  Rationale: renaming a hub or a collection never breaks a shared link (ADR-0053, AGENTS.md's
  durable-links invariant).
  Date/Author: 2026-12-08 / Paul.
- Decision: the slice order above; reading first, identity when auth's model is settled.
  Rationale: smallest real journey first; nothing is built on better-auth only to be thrown away.
  Date/Author: 2026-12-08 / Claude (proposed; Paul to confirm on review of this plan).
- Decision: Report on a collection, hub or comment arrives with slice 5, never as a fake door.
  Rationale: a report that goes nowhere misleads someone reporting harm; fake doors stay for
  interest-only features (Communities, paid plans).
  Date/Author: 2026-12-08 / Claude (proposed).

- Decision: the reader's items don't open. Each link reads straight through: title, site and tags,
  the page's description in Detailed, then the note. "Added by", Copy link and Discuss leave the
  reader; links and sections are anchors (`#item-<id>`, `#section-<id>`) for the discussion (step 3)
  and hub search.
  Rationale: the locked prototype's reader (D, "plain list, structured") has no open state; this plan's
  first wording of step 2 came from the old code.
  Date/Author: 2026-12-08 / Claude (per the locked prototype).
- Decision: the reader's view lives in its address (`view=compact`, `tag`, `q`, `find`, `tags=all`,
  `focus=1`), drawn on the server, so the mode menu, tags, Find, Save and Focus work without
  JavaScript; menus are popovers. The reader reads the whole collection (pages of 100), so sections,
  tag counts and Find cover all of it.
  Rationale: the browser suite runs with JavaScript off; a 20-item page made the filter wrong.
  Date/Author: 2026-12-08 / Claude.
- Decision: a page adds its part of the bar through the `@bar` parallel route (a collection: the
  drawer's chevron, Discussion, its people, Share), reading through `readShared` so the bar costs no
  extra request.
  Rationale: the bar lives in the layout; the slot renders on the server and works without JavaScript.
  Date/Author: 2026-12-08 / Claude.

- Decision: the sign-in service's contract is approved (workspace `plans/shared-identity/tasks/sign-in-service.md`,
  ff6648b, revised 03ebe7b: Ntumie's API passes its authorize parameters to the service, which talks to
  Zitadel; the browser never visits auth). Start a collection proves every address with a code first,
  then a known address signs in. Revised the same day (Paul, relayed by the auth session): each product
  has its own accounts (Ntumie's people are their own organization in Zitadel), so leaving Ntumie
  deletes the account; Ntumie's role is given at sign-up and at invitation, never on sign-in; Ntumie's
  user ID stays mapped to the Zitadel `sub`, so a linked Hashikome account later is only a mapping.
  Changing how someone signs in, Confirm it's you, and leaving or deleting the account move to auth's
  account center at account.ntumie.link; Settings links there.
  Rationale: no screen tells which addresses have an account; each product stays a standalone brand.
  Date/Author: 2026-12-08 / Paul (the contract's approval relayed by the workspace session; both
  decisions given in this session too).

- Decision: Settings is prototyped and approved ("okay, good enough"), built in slice 4 against the sign-in
  service's Settings endpoints. One list, one look: Account, Sign-in and security, Notifications, On this
  device; who keeps what is in the slice 4 notes, never split in the interface ("identify the roles not split
  them in the interface"). Account: the profile card as Manage › Profile's (picture, Display name, Username,
  Time zone, member since), then Your data (Download your data, Leave Ntumie). Sign-in and security: Sign-in
  details (Full name, the account's first and last name, and Email; each Change asks Confirm it's you), then
  Ways to sign in (passkeys as a bordered list, password, authenticator app). The display name is Ntumie's;
  the full name is the account's ("it's a sign in detail"). The time zone is set automatically from the device,
  or found by city. Adding a passkey and the authenticator's set-up and replacement are step dialogs (the
  steps view above the title, the back arrow from step 2; scanning and its code are one step); Replace starts
  with the current app's code, or Confirm it's you when the app is lost. Settings pages are titled cards of
  rows, as Notifications'. Recorded in `docs/design-docs/ui-patterns.md` and, for every product, in the
  workspace taste file (step dialogs, time zones).
  Rationale: Notion's, Google's and GitHub's account settings; HashiNet's sign-in flows; one settings
  experience instead of an account page moved into Settings.
  Date/Author: 2026-12-13 / Paul.

- Decision: slice 2 follows the prototype where the gap map found it disagreeing with the code or docs:
  the third read setting is "Only people with access"; the link-only key is kept encrypted and shown to
  readers again; a private collection is free for up to 3 people (Upgrade fake door); invitations reach
  addresses with no account; section titles edit in place, contributors edit title and description, an
  empty section is allowed while editing, 8 tags; export for keepers and contributors; Shared with me lists
  only people added, link readers save but don't comment; Manage access is a popup in slice 2. Collection
  transfer, the activity endpoint and comments on/off go; the operator's unpublish becomes "Only people with
  access". Build order: bio and Show owner, read settings, Manage access, Save a link, Editing, Export.
  Rationale: build exactly what the prototype shows; pre-deployment, nothing to keep compatible.
  Date/Author: 2026-12-13 / Paul ("proceed as recommended").
- Decision: slice 3's open questions (gap map, step 0), as recommended. (1) The hub owner's plan decides
  whether the hub's collections can be private, whoever chooses it; a transfer to a free owner goes ahead
  with a warning, and its private collections become read-only. (2) No total limit on hubs; a creation
  budget of about 5 new hubs a day per person. (3) A hub is never empty: Delete both; the migration
  deletes production's existing empty hubs (Paul's go asked again at the time), only those holding no
  import draft; imports make their hub when the first collection is committed. (4) A hub with no public
  collections opens for visitors ("No public collections yet"); Hide keeps it out of sight. (5) A name
  links to the oldest visible hub its person owns, or is plain text. (6) Editors read and edit every
  collection in the hub, private included, delete what they made; their Manage is Collections, People
  (read only, with Leave) and the Audit log; the switcher says "Editor". (7) The hub's Audit log: owner
  and managers see every event in the hub, editors their own; sign-ins stay personal. (8) Later slices'
  parts stay out until their slice; Blocking joins slice 6; Import stays reachable from Manage until 7.
  (9) Upload a hub picture is a fake door; the generated picture and Shuffle ship. (10) No self-delete or
  self-deactivation while owning a hub with managers or editors; a suspended owner's hub stays open to
  its people. (11) Direct shares are kept when someone joins the hub. (12) A new hub's handle avoids
  people's usernames too. Smaller: Your home at `/home`; hub invitation and transfer emails link to
  `/invitations/accept`; an address with no account can be invited into a hub; a hub description is
  capped at 500 for new edits; an editor's hub collections are in Manage › Collections, not Shared with
  me. The prototype was amended first (AMENDMENTS.md, "Slice 3 decisions").
  Rationale: the prototype where it is consistent; one rule and one home where it contradicted itself
  or a settled decision ("the owner pays", monetization.md).
  Date/Author: 2026-12-14 / Paul ("proceed as recommended, for the smaller choices too").

- Decision (Paul, 16 December 2026), for slice 4: (1) the team's and the admin's invitations last 3 days,
  as the sign-in service sets them (were 7); a hub's stay 30. (2) An invited person gives their first and
  last name as they accept, before choosing how they sign in: "otherwise we don't know this person"; the
  inviter gives only the address. The acceptance cards are the prototype's `#visitor-invite/<address>`,
  one light card. (3) A collection lists who can edit it by role (ADR-0015 narrowed in step 4 of slice 3,
  confirmed). (4) Create your account asks for first and last name too, both required: "it should ask for
  both names, that's the structure we are taking". The display name starts as the two together and is
  Ntumie's to change; the names are the account's, sent to the sign-in service (its contract takes them
  only at an invitation's set-up today, so sign-up needs `name` right after set-up, or the contract
  widened: open question for auth).
- Decision (Paul, 16 December 2026): slice 4's gap map questions, as recommended ("yes"). Settled by
  `identity-sso.md`: an existing account links on its first Create your account, by the proved address;
  team roles stay Ntumie's grants, and Ntumie's Zitadel project has only the default role. (1) Ask auth to
  take both names at a sign-up's set-up too; until then Ntumie calls `name` right after set-up. (2) Every
  invitation (team, hub, collection, the admin's startup one and the ntumie. account's) is Ntumie's own:
  its email and link, 3 days for the team and 30 for a hub, the role given by Ntumie at acceptance; a new
  address proves itself with "Check your email" between the names and Choose how (prototype amended).
  (3) Operator and admin grants don't carry across a first link; the team is re-invited. (4) Deactivated
  accounts become ordinary ones; those scheduled for deletion are deleted when the slice ships (Paul's go
  asked again then). (5) Ask auth for a product-key call that deletes one of the product's people, for an
  operator's removal (slice 5). (6) Change email is built (`email/change`); ADR-0041 is replaced in the
  slice's record. (7) Everyone is signed out once when it ships; sessions last 7 days, renewed with use.
  Rationale: the prototype and the contract where they agree; Ntumie's own records where authority is
  Ntumie's.
  Date/Author: 2026-12-16 / Paul.
- Auth's answer to (1) and (5), 16 December 2026: released as auth-7922440 (live 16 December
  2026, 16:54 UTC); the contract is workspace 522f9b6. (1) One rule for every product: a new
  account's set-up after `sign-up/start` needs `givenName` and `familyName` unless `sign-up/start` had
  them, else `name-required`; so Ntumie sends the names at set-up and needs no `name` call after it.
  (5) `people/remove {sub}` with the product's key deletes one of the product's own people and emails
  them; `{}` for anyone already gone or not the product's, `not-allowed` for the product's Invitations
  account; Ntumie checks who may and deletes its own data first. The 15 December invitation change is
  released (auth-a75a9d5).
- Decision (Paul, 16 December 2026, asked at step 3): steps 3 to 5 share one cut. Invitation acceptance,
  Settings › Sign-in and security and the account pages run inside better-auth's handler on its sessions,
  so step 3 removes better-auth whole, with those routes and their tests, and steps 4 and 5 rebuild them
  on auth; between the steps the branch lacks them (nothing is pushed; verify stays green). No two
  session systems side by side. Ntumie's own sessions take a new table, so step 3's migration is
  additive; better-auth's tables (`sessions`, `accounts`, `verifications`, `two_factors`, `passkeys`,
  and the user columns only it reads) are dropped in one separate migration held for Paul's go at
  release, as the empty-hubs one ("Yes, held migration").
  Date/Author: 2026-12-16 / Paul.
- Decision (Paul, 17 December 2026, approving slice 4 step 5): (1) Confirm it's you with the password
  is two screens, the password and then the emailed code, as auth answers (the prototype amended);
  (2) leaving is blocked only by owned hubs with managers or editors, and a hub run alone goes with
  the account; (3) the operator's Delete account deletes at once, here and at auth, with pending
  deletion, Cancel deletion and the prune removed; (4) dropping `self_deactivated` and
  `deletion_scheduled_for` and deleting the accounts still waiting is held in
  `ref/held-account-deletions/` for his go, and self-deactivated accounts become active; (5) Download
  your data is a fake door, and Notifications and On this device move under the side list unchanged.
  Also accepted: Shuffle is a fake door; the time zone finder is a datalist of every zone; Replace
  authenticator offers only Contact support; other sessions end on every credential change;
  `qrcode.react` 4.2.0.
- Decision (Paul, 17 December 2026): slice 5's gap map questions, as recommended ("yes"). (1) Replaced
  the same day, below: the admin's action is Deactivate, not Delete account. (2) Hold, suspension and removal reasons are free
  text, required, at most 500 characters, stored on the hold or suspension and its audit row, shown
  to the hub's people for holds, never logged. (3) Team events are kept 2 years with the session and a
  rough country only, no raw IP or device. (4) Only what anyone can read can be reported; the API
  refuses the rest; a comment the team hid is shown again only by the team. (5) The one Admin is the
  official account; `admin:recover` only re-sends its invitation; admin grants on other accounts are
  not carried over. (6) Slice 5 records each outcome durably (report status, holds, audit rows);
  slice 6 turns them into notifications, with no interim notice or email. (7) A failed removal at the
  sign-in service is retried: the worker retries `people/remove` until auth answers `{}`. (8) The
  recovery check is built in Accounts for admins and managers (named Verify identity, below), at most
  3 checks per account per day; accounts with no private collection need the other two to match.
  (9) `restrict_access` goes; a manager team invitation email worded like the moderator's; a held hub
  can't widen a read setting or add people; the hub's Subscribers row waits for slice 6; releasing a
  handle reserves only the exact `hub-<id>` form; every team action needs a sign-in within 5 minutes.
- Decision (Paul, 17 December 2026, reviewing the amended Accounts): each product runs its own people's
  lifecycle (recorded for every product in the workspace's `plans/shared-identity/tasks/sign-in-service.md`).
  Deleting waits 30 days, in two actions. Leave Ntumie (the person's own): their data is hidden and
  they're signed out; they can still sign in within the 30 days, are told their account is scheduled
  for deletion in N days, and can cancel it ("the data belongs to the person, not the admin"). The
  admin's Deactivate (admin only, Leave's hand-over check first, a reason, a recent sign-in): their data
  is hidden, they're signed out and can't sign in, and only the admin can reactivate them within the
  30 days (account state `inactive`, kept). After 30 days, either way, Ntumie deletes its data and removes the account at auth with
  `people/remove`, retried. Resetting a sign-in and
  changing an email stay in auth's console; Ntumie's recovery action is Verify identity (a count of
  matching answers). Account actions are one row of buttons with short labels: Sign out, Verify identity,
  Suspend (or Lift the suspension), Deactivate. The gap map's "the `inactive` state goes" is reversed: it is Deactivate's state. A suspended person can't
  sign in, so they can't Leave Ntumie: they write to support from the account's address, support
  confirms it's them with Verify identity, and the admin deactivates the account, which deletes it in
  30 days. Suspension itself deletes nothing and has no end date. This brings back the scheduled deletion slice 4 removed
  (`deletion_scheduled_for`, Cancel deletion, the prune), so `ref/held-account-deletions/` is reworked to
  keep `deletion_scheduled_for`.

- Decision: deactivating ends access only, and a hub has its own lifecycle (Paul, 17 December 2026,
  recorded in the workspace's shared-identity sign-in-service task). Deactivate signs out and refuses
  sign-in but keeps the person's records under their name, marked deactivated; after 30 days, from
  Leave or Deactivate, Ntumie deletes the person's own data and calls `people/remove`, while a hub's
  records and history keep the name. A hub's sole owner can't leave or be deactivated until ownership
  passes or the hub is closed; a gone or abusive owner's hub is held by the admin, then handed over or
  closed, and a closed hub is deleted with its content after 30 days. Steps 3, 5 and 8 follow it.
- Decision (Paul, 17 December 2026, asked at step 3, confirming the rule above): every hub a person owns
  blocks Leave and Deactivate, alone or not: it is handed over or deleted first. During the 30 days
  after Leave or Deactivate, what they wrote in others' hubs stays under their name, marked
  "Deactivated"; their profile is gone. Suspension still hides a person's hubs.
- Decision (Paul, 17 December 2026, every product; workspace brand/design-taste.md): a blocked action
  still looks like a button and says why when pressed, in a popup with one OK; never greyed out, never
  a hint line under the row. Under a row of actions stays at most one short standing note. Applied at
  step 3 to Accounts' Deactivate and Settings' Leave Ntumie; Verify identity (step 8) and Manage › Hub's
  Transfer (the hub slice) follow it when they're built.
- Decision (Paul, 17 December 2026, every product, as auth's): every invitation lasts 7 days: the
  team's (was 3), a hub's and a collection's (were 30); Resend starts the 7 days again. This replaces
  the 3 and 30 days decided on 16 December. A hub transfer isn't an invitation: it waits with no expiry.
- Decision (Paul, 17 December 2026, every product; workspace brand/design-taste.md, replacing "a form's
  own button greys until it's filled in"): a button is disabled only while its request is in flight. A
  feature off because of a state looks muted, and pressing it still says why. A form's own button never
  greys to block: pressing it shows a message under each missing or wrong field, focus on the first.
  Checked 17 December; each is fixed in the slice that owns its screen:
  - Manage › Hub's Transfer (`hub-people.tsx`), disabled until a manager has been there a week;
  - Hub profile's Save handle (`hub-profile-editor.tsx`), greyed until the handle checks available;
  - Manage access's Invite (`manage-access-popup.tsx`), greyed with no address; its held-collection
    control too;
  - Delete collection (`delete-collection.tsx`), greyed until its impact loads;
  - passkey buttons (`passkey-step.tsx`, `settings-passkey.tsx`), greyed where passkeys aren't supported;
  - Send feedback (`feedback.tsx`), greyed for its countdown;
  - Import review (`import-review.tsx`): row selection greyed at 50, Save greyed while a row is edited.
- Decision (Paul, 17 December 2026, at step 3's review): the prototype's lifecycle amendments stand
  (the hub blocker, the Deactivated mark, the Deactivate wording, blocked actions as popups). A
  manager's team invitation email is worded like the moderator's ("Zawadi Said, a manager on the Ntumie
  team, invited you…"). Existing audit rows are converted once, by migration: the team's actions take
  their new names and the old fixed reasons the words they showed, so the log reads in one vocabulary;
  nothing is dropped, and rows are never edited after that.
- Decision (Paul, 18 December 2026, at step 5): no Release the handle. A hold already hides an
  impersonating hub, and the admin hands it over or closes it; a forced neutral handle added a trigger
  change and a reserved `hub-<id>` form for little gain. The prototype, API, database and tests lose
  it. Hand over, Close hub and Reopen hub are built as the prototype draws them.
- Decision (Paul, 18 December 2026, after step 5, every product; relayed by the workspace session
  and confirmed with him): the admin is a person's own account on the platform team, and the ntumie.
  hub and its guides go with the role. `admin:bootstrap-admin EMAIL`, at the server, is the only way
  to the first admin: no address in configuration, no invitation at startup, no setup page. With no
  admin Ntumie serves normally; its status and startup log say "no admin: run bootstrap-admin EMAIL".
  `admin:transfer-admin EMAIL` (the address typed again, audited) moves the role and the hub to
  someone on the team whose sign-in is set up; the old admin stays a manager, signed out. The admin
  role never moves in the interface. `admin:recover` folds into bootstrap-admin. `admin@ntumie.link`
  stays the live admin account; nothing changes for it.
- Decision (Paul, 18 December 2026): Ntumie's admin stays `admin@ntumie.link`, the product's own
  address; the move to a person's address is for products whose admin was a company `admin@`
  address. Removing someone's last role ends their access and schedules their deletion for the team
  only (a team member removed with no hub of their own); a hub role removed takes only that role,
  since anyone may hold a Ntumie account without one. Built in step 8 with the deletion job.
- Decision (Paul, 18 December 2026, from the slice 5 security review): nobody on the team works
  what is their own. Hold, Release, Dismiss, Pass and Hide are refused on a hub the member owns,
  manages or edits, and on a comment they wrote; another team member handles it. Verify identity's
  joining month stays an answer although Accounts shows the join date to whoever checks: an
  outsider still needs two real answers.
- Decision (Paul, 18 December 2026): (3) at the deletion a person's comments are erased, as the
  usual standard does (one others answered stays as "[deleted]" for its replies); the links,
  sections and collections they added to others' hubs stay without a name. Suspension withdraws
  every invitation the suspended person sent, as built. A reader can never report their own
  content: the API refuses a hub they have a role in and their own comment, as the interface
  already hides Report there.
- Decision (Paul, 18 December 2026, on his return): (1) the team's actions on a hub show to its
  owner and managers for every hub they run, closed ones too, not only the current one. (2) The
  invitation rule below stands: "while they made the invites they had the role, so just because
  they are leaving, that doesn't nullify what they did while they were here." (4) Verify identity's
  third answer is the email of who they last shared with (the newest share on a collection in a hub
  they own, or the newest collection invitation they sent) or the whole address of the last link
  they saved in a private collection; the joining month is read in UTC. (5) Removing someone from
  the team never deactivates them: "in ntumie a user is a reader before anything else so there is
  no case an account will have no purpose"; the admin's Deactivate in Accounts stays. (6) No answer
  can be public (no name, username or site), and a week's limit of five joins the day's three.
- Decision (Paul, 18 December 2026, relayed by the workspace session and confirmed with him; workspace
  509707f, 971ce7f, d93f411): an invitation stands for as long as its sender could send it when they
  did. Moving the admin role or a hub's ownership, and any role change, keep the invitations the
  person sent (the new holder withdraws any they don't want); a role change withdraws invitations
  addressed to them, so an old offer can't restore a lost role. Leaving keeps what they sent (they
  can cancel within 30 days); removal and deactivation withdraw it, and reactivating doesn't bring
  it back. Acceptance no longer checks the sender. Built at step 8's start.
- Decision (Paul, 18 December 2026, at step 6): a comment the team hides stays hidden from readers;
  the hub's people still see it, marked hidden by the Ntumie team, and can't show it again. A report
  keeps its outcome; the reporter is told when slice 6 builds notifications as events.

- Decision (Paul, 18 December 2026, planning slice 6): (1) Notifications are in-app only: no
  notification email, digest or unsubscribe link; email carries confirming an address and invitations.
  (2) Invitations stay email-only; the always-on group is the Ntumie team's actions on your hubs and
  collections, and a notice when your suspension is lifted or your account is reactivated; the
  Settings row says so. (3) A hub's owner and managers see who subscribes (the notice, Access'
  Subscribers); saves stay anonymous; the privacy text says so. (4) Block is on a subscriber row (the
  board); hub-wide, a blocked account can't subscribe, comment or be shared with or invited, and its
  direct shares in the hub end; public and link-only stay readable; refusals are neutral and the
  person is never told. (5) A view with no referrer counts as Shared links; only the source category
  is stored. (6) The held and released notices open the collection, whose held note gives the reason
  (audit events have no address). (7) Team members who run a hub are told of the team's actions on
  it, like anyone who runs it. (8) A new thread always reads "asked a question on". (9) A collection
  reaches its hub's subscribers once, the first time it becomes Public while its hub and it are open.
  Taken as recommended in the gap map: recipients are fixed when the event is written (the former
  owner too, on a hand-over); every event is written and switches filter when read, except the
  publish fan-out, which skips who muted the hub or turned the kind off; a notice of a comment, a
  reply, a share or a publish drops when its recipient can no longer read the thing, outcome notices
  never; notices hold ids and draw text when read (a held collection's title from the hold's
  snapshot); kept 90 days, paged by 50; a deleted account's notices to it and from it go with it; a
  view is a visible load of the collection page by anyone outside the hub's people, "views, not
  people"; daily counts kept 180 days; "fewer than 5" applied by the API to every count of readers'
  actions, subscriber counts exact; the hub's people can't subscribe and joining ends a
  subscription; Unblock doesn't restore one; the Imports notice is built now on today's import;
  Discover's hub cards get Subscribe now, its sorting waits for slice 7; Analytics follows Comments
  for those who run the hub.

## Outcomes & Retrospective

None yet.

## Context And Orientation

- Web: Next.js App Router in `apps/web/src/app` (about 48 routes), components in
  `apps/web/src/components`, tokens in `apps/web/src/app/globals.css` (`@theme`).
- API: NestJS in `apps/api/src/modules` (avatars, collections, comments, exports, health, hubs, imports,
  interest, operations, recovery, resources, search, sharing, users) and `apps/api/src/auth`
  (better-auth). Schema `apps/api/prisma/schema.prisma`.
- Design: root `DESIGN.md` (locked tokens, components); patterns in `docs/design-docs/ui-patterns.md`;
  the prototype's files named per screen below; its journeys in
  `prototypes/ntumie-redesign/checks/`.
- First admin today: `BOOTSTRAP_ADMIN_EMAIL` prepares a service invitation on startup
  (`apps/api/src/modules/operations/administration.service.ts:26-29`, `AdminBootstrap`). Slice 5
  replaces it.

## Plan Of Work

### Slice 1: Reading

Someone who is sent a collection reads it in the new reader, joins its discussion, shares it, opens the
hub it belongs to, and finds answers in Help. Every page sits in the new frame. On deploy, the ntumie.
account, its @ntumie hub and the five official guides exist.

Steps, each ending with `bun run verify` and a commit on `slice-1`:

1. **Tokens and the frame.** Replace `@theme` in `globals.css` with `DESIGN.md`'s canonical block. Add
   frame, sheet, on-danger, band, on-band-muted, the badge size, xs/card/band radii. Remove
   `--text-body`, `--radius-tag`, danger/success-soft and `on-primary-muted` (renamed on-band-muted),
   and change every use; the layout variables `--gutter` and `--row-inset` go with the old frame. Build the frame: the tinted page with the white sheet
   (reversed in dark), the bar (wordmark signed out, the icon signed in; Discover, About, Sign in and
   Start a collection, or Discover, the + and your picture), the account menu as a popover (it opens
   without a script), and one icon set (`bar.tsx`, `account-menu.tsx`, `icon.tsx`, `layout.tsx`;
   `session-nav.tsx` and `primary-links.tsx` deleted). Every route takes the frame now; their insides
   change in their own steps and slices. Help beside the logo comes with Help (step 6); the one popup
   and the toast with Share (step 4), where they are first used.
2. **The reader** (prototype `app.js`: `dDoc`, `readerIcons`, `collMenuItems`): the toolbar with the
   mode menu (Compact, Detailed; Editing for those who can edit), Save (the saved-collections API) and
   Focus; Find and the tag filter; sections that read straight through, each link with its note; the
   side list (rail on desktop, drawer from the bar below 75rem); the collection's part of the bar
   (`collection-reader.tsx`, `reader-document.tsx`, `reader-toolbar.tsx`, `reader-side-list.tsx`,
   `section-spy.tsx`, `app/@bar`, `app/c/[id]/page.tsx`, the outline API).
3. **Discussion** (`comments.tsx` and its parts; `apps/api/src/modules/comments`): newest first,
   sections and links as anchors, mark the answer, pin (a migration adds the pin), hide.
4. **Share** as the one popup: the apps first (WhatsApp, X, LinkedIn, Email in the ink's colour), then
   the link and the blue Copy; the phone's share sheet on phones (`share-screen.tsx`,
   `share-action.tsx`, `share-link.tsx`). Delete `app/share/page.tsx` and its components.
5. **A hub's page as visitors see it** (prototype `home.js`): its public collections and Share
   (`public-hub.tsx`, `app/[handle]/page.tsx`, `app/h/[id]/page.tsx`). Subscribe stays the existing fake
   door until slice 6. Delete person profiles: `person-profile.tsx`, `app/people/[id]`, the profile
   branches of `[handle]`, `users/people.controller` and its tests.
6. **Landing, About, Help, Privacy and Terms** (prototype `public.js`, `legal.js`). Help: topics, one
   page per question in three columns (side list with chevrons, the answer, On this page), "Was this
   helpful?", Next, and Contact support as a form. Its content lives in one typed module in the web app.
   `/help/<topic>` replaces `/support`, which is deleted. Privacy and Terms are drafts with "to confirm"
   marks until Paul's review.
7. **The ntumie. account on deploy.** One idempotent startup step in the API creates the account
   (name "ntumie.", username "ntumie", email admin@ntumie.link), its hub @ntumie and the five official
   guides (getting-started, sharing, running-a-hub, account-and-sign-in, whats-new; content from the
   prototype's `structure.js` `GUIDES`, linking to `ntumie.link/help/<topic>`). Reserve "ntumie" as a
   username and handle. Nobody can report @ntumie or its guides. The invitation to set up its sign-in
   is sent by slice 4; until then the account has no way in of its own.
8. **Finish.** Run finish-work on `slice-1` in full and fast-forward `main` locally; no push until the
   version is complete (Decision Log). Paul accepts the complete version live.

Slices 2-7 get the same level of detail when their predecessor is accepted, from the gap map below
and the prototype.

### Slice 2: Keeping a collection

Someone who keeps a collection starts it, saves links into it from anywhere, edits it in place in the
reader, decides who can read it, shares it with people, and exports it. Built on `slice-2`; each step
ends with `bun run verify`, the browser tests and a commit; finish-work closes the slice before slice 3.

0. **Gap map** (done 13 December; `ref/slice-2-gap-map.md`, git-ignored). Paul's decisions on it are in the
   Decision Log ("proceed as recommended").
1. **Retire the bio and "Show owner"**, one migration.
2. **Three read settings:** Public, Anyone with the link, Only people with access (the prototype's `READ`),
   one field over today's `published` + `linkSharingEnabled`; the link-only address `?k=<key>` with its key
   kept encrypted, so readers can copy it again and Reset link (in Share) makes a new one; Start a collection
   signed out takes the three settings. The data migration maps published → Public, link sharing on →
   Anyone with the link, the rest → Only people with access (run with Paul's go at the time). ADR-0028 and
   ADR-0025 replaced explicitly; SECURITY.md's link-token rule replaced by a decision record.
3. **Manage access** (the popup): invite by email as Reader or Contributor with a message, an address with no
   account included (an invitation, accepted at sign-up; its email designed in the prototype first); the
   people list with role changes and remove; a private collection is free for up to 3 people, the owner
   included, with an Upgrade fake door at the limit; making a collection private with more asks to remove
   people first. Shared with me lists only people added; link readers save but don't comment.
4. **Save a link and Start a collection signed in** (the bar's +; save.js): Start is Save a link with New
   collection chosen; the collection opens in Editing with a dated name to replace. Destinations include
   collections shared with you as contributor, a new section, Save without a preview.
5. **Editing in place** in the reader and the keeper's toolbar (Manage access, delete, export): section titles
   edit in place, contributors edit the title and description, a section may be empty while editing, at most
   8 tags (ADR-0007 and PRODUCT.md amended).
6. **Export one collection:** PDF, Word or Markdown, as the prototype's Export popup, for keepers and
   contributors.
7. **Finish.** finish-work in full; fast-forward `main` locally; no push (complete version rule).

Later slices' parts stay out until their slice: the toolbar's Analytics (slice 6), "Delete both" and
hub-wide access with managers (slice 3), Manage › Access as a page (slice 3).

Removed in slice 2, each in the step that replaces it:
- `/c/[id]/edit` and its components
- `/c/[id]/sections`
- `/c/[id]/reorder`
- `/c/[id]/history`
- `/c/[id]/actions` (its operations move to the popups)
- publish and unpublish (the read settings replace them), with their API commands
- the private collection allowance (`private-allowance`), its API, config and tests
- the `?item=` item links (`primitives.tsx`, `item-disclosure.tsx`, the edge cache's `item`)
- the profile's bio: its field, `users.bio` (migration), API and tests
- the hub's "Show owner": its setting, `hubs.show_owner` (migration), API and tests; a comment's
  author links to their hub whenever it's public
- collection transfer (`POST :id/transfer`), reachable only from `/c/[id]/actions`
- the collection activity endpoint (`GET :id/activity`), used only by `/history`
- comments on/off (`collections.comments_enabled`, the `comments_disabled` answer), set only on `/edit`
- the operator's "unpublish": it sets the collection to Only people with access, its reason logged
- remembered link shares (`source = 'link'` rows), with `recordLinkAccess`

### Slice 4: Sign-in on Zitadel

Someone signs in with a passkey or a password (then the authenticator, if set up), creates an account
with an emailed code and both names, resets a password by email, accepts an invitation, and changes
their account in Settings; leaving deletes the account at once (reversed in slice 5: deleting waits 30
days). Auth's sign-in service proves who they
are; Ntumie keeps its users (UUIDv7, every key unchanged, mapped to the Zitadel `sub`), its sessions and
its grants. Built on `slice-4`; each step ends with `bun run verify`, the browser tests and a commit;
finish-work closes the slice.

0. **Gap map** (done 16 December; `ref/slice-4-gap-map.md`, git-ignored). Paul's answers are in the
   Decision Log ("yes"). The prototype was amended first (AMENDMENTS.md: both names at sign-up; a code
   for a new address's invitation).
1. **The sign-in client and its fake** (done). An API module `signin/`: the service's HTTP client (the
   key, the visitor's address and agent, the closed step and refusal sets, anything else read as
   unavailable), the OIDC part (PKCE, state, the code exchange, userinfo with the same `sub`, the ID
   token checked against the issuer's keys, `done`'s address checked as Ntumie's own callback, the
   refresh for Confirm it's you). A stand-in for the contract over HTTP in the test fixtures (the service
   and the issuer on one local address, the codes auth would email kept for tests), proved by its own
   spec; the API e2e tests and the browser suite move onto it in step 3, with a process entry for the
   browser suite's separate API. Settings: `SIGNIN_URL`, `SIGNIN_KEY` (`_FILE`), `SIGNIN_ISSUER`,
   `SIGNIN_CLIENT_ID`, `SIGNIN_CLIENT_SECRET` (`_FILE`), all or none, masked in every test run. The
   network `auth-signin-ntumie`, the two secrets in `docker-stack.yml` and `release.json`, and the
   production requirement come with auth's set-up of Ntumie (step 7), which makes the secrets.
2. **The model, additive** (done). One reviewed migration that better-auth keeps working beside:
   `users.auth_subject` (unique), `given_name`, `family_name`; a passkey table of Ntumie's own (user, the
   service's id, `credentialId`, added, last used). Ntumie's own sessions (token hash, user, expiry,
   renewed with use over 7 days, `verified_at`, `method`, the service's signed `session`, the refresh
   token encrypted) replace better-auth's `sessions` in step 3, with the routes that use them, so each
   step ends green. Deactivated accounts become ordinary ones; deleting those scheduled for deletion is
   a separate migration held for Paul's go, as the empty-hubs one.
3. **Sign in, create an account, reset, Start a collection signed out**, as the prototype's cards
   (`#visitor-signin`, `#visitor-signup`, `#visitor-start`), through the web's native forms and sealed
   flow cookie. The first Create your account of an address with a Ntumie user links it (`identity-sso.md`
   rule 5); its grants don't come across. Names: sent at set-up (`sign-up/start` or `setup/*`; Decision
   Log, auth's answer of 16 December). A suspended user gets no session. Sign-out ends the service's session too.
   Local development signs in through auth's `deploy/dev` (its README, "A local auth for a product's
   development") or the stand-in run as a process; the runbook says which. Ntumie's entry in auth's
   `products.json` (callback, pages, `sign_up`, `on-sign-in`, passkey domain `ntumie.link`) goes to the
   workspace session once these pages' addresses exist.
4. **Invitations, all Ntumie's own:** the team's (3 days) and the admin's startup one, the ntumie.
   account's (admin@ntumie.link) on deploy, a hub's and a collection's (30 days); a new address goes
   names, Check your email (`sign-up/start`), Choose how; an existing account signs in. The role is given
   by Ntumie at acceptance.
5. **Settings:** Account (the profile card, Download your data, Leave Ntumie) and Sign-in and security
   (Full name, Email with its change, passkeys with Last used, password, authenticator; step dialogs);
   Confirm it's you in each change's popup (`confirm/start` with a refreshed ID token); `confirmed`, or a
   sign-in with a passkey or the authenticator, sets the session's `verified_at`, which operator writes
   keep needing within 5 minutes. Leave Ntumie: owned hubs handed over or deleted first, then Ntumie's
   data deleted and `account/leave`.
6. **Records and docs.** One new decision record replacing ADR-0004, 0033, 0035, 0039, 0040, 0041, 0044,
   0046 and 0065 explicitly (0036's Google callback part too); the design docs and runbooks the gap map
   lists; the Cloudflare edge rule's cookie name listed for Paul.
7. **Rehearsal** against auth's local stack (auth's `deploy/README.md`, "A local auth for a product's
   development"), on auth's main (auth-7922440 or later), the whole journey once, before finish-work.
8. **Finish.** finish-work on `slice-4`, then a fast-forward of `main`; no push until the version is
   complete.

Removed in this slice, each on its own:
- better-auth and `@better-auth/passkey`, and the `/api/v1/auth/{*any}` mount
- email-code sign-in: `/code/send`, `/code/verify`, its emails and the web's code pages
- Google sign-in: its code, `google-connection.ts`, `security-config.ts`, the `GOOGLE_*` settings and
  secrets, the release's callback check
- recovery codes and `two_factors`; better-auth's `passkeys`, `accounts` and its `sessions` shape
- `verifications` as better-auth's store (the invitation and email uses move to Ntumie's own tables)
- `email-registration.ts`, `account-recovery.ts`, `handover-proofs.ts`, `EmailChangeIntent` and its two
  email templates
- deactivate, restore and cancel deletion: `account-lifecycle.ts`'s actions, `/account/*`, the
  `/account` page, `users.self_deactivated` and `deletion_scheduled_for`, the deletion prune (the
  columns kept and the scheduled deletion rebuilt in slice 5, step 3)
- the `/confirm` page (Confirm it's you is the change's popup)
- the `bearer()` plugin and Swagger's bearer and better-auth cookie entries
- the `better-auth.*` cookie names (the session cookie gets a product-neutral name)
- `SERVER_SECRET` and `API_PUBLIC_ORIGIN` by those names (the server secret keeps its value under a
  neutral name, so link keys keep working)
- the web's `security-forms.ts`, `passkey-button.tsx`'s better-auth paths, `google-sign-in.tsx`,
  `settings/security` as it is, `sign-in/factor`, `sign-in/google`, `sign-in/complete`, `sign-up/confirm`

### Slice 5: Running the service

The service's own team (one Admin, the ntumie. account; Managers; Moderators) keeps Ntumie running:
reports from readers, holds on collections and hubs, accounts and the team itself, each action with a
free-text reason in the Audit log. Nobody acts on someone at or above their own role; no role reads
private content. Each product runs its own people's lifecycle (Decision Log, 17 December 2026). The
gap map is `ref/slice-5-gap-map.md` (disposable); the prototype is the authority on screens. Each step
deletes what it replaces, ends with `bun run verify` and a commit; the browser suite runs at steps 1,
3, 6 and 8.

1. **The team model.** `team_members` (one row per member: role admin, manager or moderator; one admin,
   the official account, by a partial unique index), copied from the grants; a rank-aware
   `team-policy.ts` (each role's powers and the rank rule, roles read inside the transaction on each request);
   the operations gate, team acceptance, suspension, the first link and Leave read and write it;
   `service_invitations.role` `operator` becomes `moderator`, and `manager` is allowed;
   `SessionView.teamRole`; the side list's Service and Platform groups for the pages that exist.
   Tests: each role against each team route (403 and the audited denial); the rank table.
2. **Team.** Invite (an admin a manager or moderator, a manager a moderator), Resend, Revoke, Remove
   below your rank; the role changed in place (admin only, Confirm it's you); lapsed invitations listed
   30 days; the manager's invitation email; `admin:recover` only re-sends the ntumie. account's.
3. **Accounts.** The row opens in place; every hub with its role; Signs in with (auth's `person`);
   Invitations waiting; one row of actions: Sign out, Verify identity (step 8), Suspend or Lift the
   suspension, Deactivate or Reactivate (admin, Confirm it's you); free-text reasons. Deactivate ends
   access only: `inactive`, signed out, sign-in refused, records kept under the name, marked
   deactivated; only the admin reactivates. Leave Ntumie: `inactive` with `self_deactivated`; the
   person sees the scheduled deletion on sign-in and can cancel it within 30 days. A hub's sole owner
   can neither leave nor be deactivated: ownership passes first, or the hub is closed.
   `ref/held-account-deletions/` reworked.
4. **Holds.** Find by link or ID (Public and open only); the hold's snapshot and reason; the held list;
   Release; the owner's held note with the reason.
5. **Hubs.** Hub search and facts; Hold hub and Release hub (`hub_holds`, through every hub read);
   Release the handle (admin), reserving only the exact `hub-<id>` form, the owner's cooldown cleared.
   A hub whose owner is gone or abusive: the admin holds it, then hands it to another member or
   closes it; a closed hub is deleted with its content after 30 days.
6. **Reports.** Reporting a collection, hub or comment anyone can read; the Reports page with Hold,
   Hold hub, Hide comment, Dismiss, Pass to a manager, Pass to an admin; closing from Hubs and Holds.
7. **Audit log.** Team events scoped by role, the team's own sign-ins only, owners see team actions on
   what's theirs as "The Ntumie team"; a rough country only, no IP or device; team events kept 2 years.
8. **The 30-day deletion and Verify identity.** The job that, 30 days after Leave or Deactivate,
   deletes the person's own data (profile, contact details, settings, private items; a hub's records
   and history keep the name) and calls `people/remove`, retried until auth answers; Verify identity (three answers, a count only, 3 a day,
   audited).
9. **Docs and close-out.** One ADR replacing 0013, 0009, 0023 and 0022, and ADR-0080 widened (deleting
   waits 30 days; `people/remove` for both cases); `service-operations.md`, its runbook, `SECURITY.md`,
   `ui-patterns.md`; CHANGELOG; finish-work.

Removes, each in its step:
- the `operator_grants`, `admin_grants` and `admin_bootstrap` reads (step 1; the tables in a held drop)
- `SessionView.operator` and `SessionView.admin`, and `run`'s capability (step 1)
- "operator" as a role name in API fields, types, labels and the email (steps 1 and 2)
- `GET operations/operators`, `operations/operator-invitations`, `operators/:id/revoke` (step 2)
- `/manage/invitations`, its page key, form branch and reader (step 2)
- `admin:recover <any email>` (step 2)
- the reason catalog: `operationReasons`, the `reasons` map, `IsIn(operationReasons)`, the web selects (step 3)
- the account detail page `/manage/accounts/[id]` and its session table (step 3)
- `availableAccountActions`' lifecycle set (step 3)
- the admin's immediate `account.delete` and `removeAtAuth` (step 3)
- Leave Ntumie's immediate deletion and `account/leave` (step 3)
- `collection.restrict_access` (step 4)
- `GET manage/collections`, `/manage/collections` and its `[id]` (step 4)
- `GET operations/collections/:id` (step 4)
- the operator-sees-every-sign-in branch of the audit (step 7)
- ADR-0013, 0009, 0023, 0022 and the superseded parts of `service-operations.md` (step 9)
- the retention lines in `docs/SECURITY.md` and `service-operations.md` that keep the team's events
  365 days (step 7 keeps them two years, as the Audit log and the privacy page say) (step 9)

### Slice 6: Hearing back

People hear back from Ntumie: subscribers about new collections from hubs they follow, people about
replies and shares, owners about subscribers and imports, and everyone about what the Ntumie team
did to what is theirs. Owners see how their collections are read, as counts only. The prototype
(`home.js`, `notifications.js`, `settings.js`, `analytics.js`, `manage.js`) is the authority on
screens; the gap map is `ref/slice-6-gap-map.md` (disposable). Each step deletes what it replaces,
ends with `bun run verify` and a commit; the browser suite runs at steps 1, 3 and 6.

1. **Subscriptions.** `hub_subscriptions` (hub, person, `muted`, when; keyed by IDs), `hubs.subscriber_count`
   kept by a trigger, `hub_daily_subscribers` (gained, lost) for Analytics. Subscribe and Subscribed on
   the hub page and Discover's hub cards (signed out: sign in, then subscribed), refused for the hub's
   own people and a hub out of sight; a daily budget. Your home › Subscriptions with the bell (mute)
   and "Latest from your subscriptions". Manage › Access › Subscribers with Remove (owners and
   managers). Subscriber counts on the hub's banner, Overview, Service › Hubs, and in Delete hub's
   text. Joining a hub ends a subscription to it.
2. **Blocking.** `hub_blocks`; Block on a subscriber row (it ends the subscription) and the Blocked card
   with Unblock, audited `hub.block` and `hub.unblock`. The policy service refuses a blocked account's
   subscribe, comment, share and invitation in the hub, neutrally; Block ends their direct shares there.
3. **Notifications as events.** `notifications` (recipient, kind, actor, hub, collection, comment,
   report and audit IDs, a small detail; no text), written in the event's transaction: question and
   reply, share, publish (once, the first time Public: `collections.published_at`; fanned out by the
   worker to unmuted subscribers), subscriber, import ready, the team's holds and hub actions, hide and
   delete hub to its managers and editors, the reporter's outcome, suspension lifted and reactivated.
   The page as drawn (New and Earlier, rows with avatar or hub picture, the dot, the empty card, the
   gear), the badge counting the same scope; text drawn when read; notices of what the recipient can
   no longer read drop, outcomes never. Kept 90 days (the maintenance tick). The shipped "they're told"
   copy becomes true.
4. **What reaches you.** Settings › Notifications: the kinds' switches (Questions and comments, Shared
   with you, New from hubs you subscribe to, New subscribers and Imports for those who run a hub; the
   always-on row), and Hubs you subscribe to with a switch each (the same mute as the bell); saved as
   they change; filtered when read, the badge too.
5. **What's new.** Your home's What's new (a side-list page with a hub; a card beside the library
   without one): waiting questions, new subscribers this week, new from subscriptions (7 days), saves
   this week; six at most, each one link.
6. **Analytics.** First-party daily counts in PostgreSQL, never who: views by source
   (`collection_daily_views`), link clicks (`resource_daily_clicks`), from beacons like `ShareOpen`
   (the link stays direct; a link key is never stored or logged); saves from `collection_saves`;
   kept 180 days. Manage › Analytics as drawn for owners and managers (tiles with the period before,
   the chart and its table, Top collections, Where readers come from, Links readers open most,
   Subscribers; 7, 28, 90 days; one collection), the toolbar's Analytics, Overview's views and
   subscribers, the team's service tab. "Fewer than 5" is applied by the API.
7. **Docs and close-out.** An ADR for notifications as stored in-app events; an ADR for first-party
   reading counts (amending ADR-0070); ADR-0079 widened (subscriptions); `notifications.md`,
   `hub-home-and-following.md`, `people-and-hubs.md`, `manage-workspace.md`, PRODUCT.md, RELIABILITY,
   SECURITY, the privacy page (subscribers seen by the hub's runners; Analytics kept 180 days) and
   Help; CHANGELOG; finish-work.

Removes, each in its step:
- `FakeDoor feature="subscriptions"` in `public-hub.tsx` and `hub-card.tsx` (step 1)
- `"subscriptions"` in `interestFeatures`, the `soon-subscriptions` notice, and their tests (step 1)
- the tech-debt row for subscriptions and the "slice 6" comments (each in its step)
- `notificationScope` and the `service_invitation` reads in the notifications and session controllers (step 3)
- `NotificationView`'s `service_invitation` shape and the page's `detail` and `roleName` (step 3)
- Clear all: `POST notifications/clear`, its form branch, the `cleared` notice (step 3)
- `users.notifications_cleared_at` (step 3, a migration)
- the old notifications CSS and the invitation-only notifications e2e test (step 3)
- the single "Invitations · Always on" Settings component (step 4)
- the team-only placement of Manage › Analytics, and its page as it is (step 6)

## Concrete Steps

    git switch -c slice-1
    bun install && bun run infra:up
    cd apps/api && bunx prisma migrate dev --create-only --name <name>   # review the SQL
    cd ../.. && bun run verify                                         # after every step; exit 0
    bun run api:test:e2e && bun run test:browser

## Validation And Acceptance (slice 1)

- A signed-out visitor opens a public collection at `/c/<id>`: switches Compact and Detailed, filters
  by a tag, opens Focus, reads the discussion and opens the hub; on a phone, Share opens the phone's
  sheet; on a desktop, the popup with the apps first and Copy.
- A signed-in reader saves the collection, comments, and the owner pins and marks an answer.
- `/help` lists the topics; each question has its page with the side list, the answer and On this page;
  Contact support sends.
- A fresh database started twice has exactly one ntumie. account, one @ntumie hub and five guides.
- No route, component, API or token listed under Deletes remains (`rg` finds none).
- design-audit finds no P0 or P1 on any slice-1 screen at 1440 and 390, light and dark; contrast and
  sizes as `DESIGN.md`.

## Idempotence And Recovery

Each step is a commit on `slice-1`; a half-done slice resumes from its last green commit. The startup
step in 7 is idempotent by its unique username and handle. Migrations are create-only and reviewed. If
a slice ever needs a fresh baseline that drops the deployed database, that is Paul's own step at the
time: back up, reset, deploy, then bootstrap.

## Artifacts And Notes

Gap map (8 December 2026), summarised. **RESTYLE**: Landing, About. **RESHAPE**: the reader, discussion,
Start a collection, sign-in, Save a link, editing, Manage access, Export, the hub page, Your home,
Discover, hub search, Help, Settings, the hub's Collections/Analytics/Access/Audit log, Holds,
Accounts, Team, Import, Share. **NEW**: Privacy, Terms, the hub switcher and Start a hub, Download your
data, hub Overview/Comments/People, Reports, service Hubs, notifications as events, subscriptions, the
ntumie. account. ADRs to replace explicitly in their slices: 0001, 0017, 0018, 0069, 0014 (slice 3);
0004, 0035, 0039, 0040, 0044, 0046, 0065, 0033 (slice 4); 0013, 0009, 0023 (slice 5); 0028, 0025
(slice 2); 0068 dropped.

## Interfaces And Dependencies

- The web talks only to Ntumie's API; clients never import Prisma or `apps/api` internals.
- Durable links use IDs: `/c/<id>`, `/h/<id>`; `/<handle>` is a readable alias for a hub's page.
- hashikome/auth (Zitadel) for slice 4 through the model being settled; nothing else outside the
  repository.
