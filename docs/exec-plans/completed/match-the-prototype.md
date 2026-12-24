# Match the approved prototype

This ExecPlan is a living document. Keep Progress, Surprises & Discoveries, Decision Log and
Outcomes current as work proceeds.

## Purpose / Big Picture

The redesign was built in seven slices from the approved prototype
(`prototypes/ntumie-redesign/h-document/`, git-ignored; served with the prototype skill at
`http://localhost:8700/h-document/`). A comparison on 23 December 2026 found that several screens
were built as a mix of the old design and the prototype: about a hundred differences in frame,
spacing, words, states and flows, plus some leftovers of the old design. After this plan, every
screen a person meets is the prototype's screen, measured equal at 1440, 768 and 390 wide in light and
dark with the same data. Additions the product needs and the prototype doesn't draw stay, and are added
to the prototype. The rule this follows is in `prototypes/README.md` ("Build the approved prototype, end
to end").

## Progress

- [x] (2026-12-23) Six-area comparison, app against prototype; owner's decisions taken (Decision Log).
- [x] (2026-12-23) The public pages' blue band is an inset card below 82rem (`37e3ce02`).
- [x] (2026-12-23) M0. A local comparison run that signs in through the sign-in stand-in on seeded
      data, so signed-in screens are measured, not only read: `bun run compare:prototype` (options in
      `tooling/compare-prototype.ts`; `--list` prints the route map). The worker, seed and measures
      sit with the browser suite in `apps/api/test/browser/` (`prototype-*.ts`, `web-stack.ts`), since
      the API's packages and types live there. Not compared yet: the invitation pages, the import
      review, the reported account, the two invite dialogs and the later sign-in and sign-up steps (they
      need a token, a draft or the flow begun).
- [x] (2026-12-23) M1. The frame and shared pieces: the phone frame (3.5rem bar with its divider,
      `--sheet` page, 1rem gutters); body line height 22px and heading weights 700 as the prototype's;
      appearance per browser, signed out too (decision 6); one Not available card for collections and
      hubs (`components/not-available.tsx`, the prototype's words and one button); the public footer
      under every Start, sign-in, sign-up and invitation card (`@foot` slot routes); the shared popup at
      32rem, a bottom sheet with a grab handle on a phone; the unread count on your picture and the team
      role pill on Manage. Moved to M3, where they are drawn: the mode and comment menus as phone
      sheets, and toasts that name who or what.
- [x] (2026-12-23) M2. Public pages, sign-in and sign-up, Help, legal: the landing band, hero and
      the annotated collection (`components/anatomy-art.tsx`, the prototype's SVG, a numbered card on a
      phone); About's pile and guide; the auth card's spacing; Send feedback; Help's side list and
      section heads; the legal pages' layout, and the account sentences now saying "Leave Ntumie" (there
      is no deactivate for a person; Privacy keeps the app's own facts, decision 8); Start's
      authenticator card keeps "Step 3 of 3" and the draft. Measured equal at 1440, 768 and 390, light
      and dark, except as noted under Surprises.
- [x] (2026-12-24) M3. The collection screen: Editing is the default for
      those who can edit; the title button opens the side list below 75rem, and every keeper's face
      is on the people button; the hub search is the prototype's in-place combobox (results listed
      under the field, "/" to focus, arrows, Escape), and its dialog is removed; a thread shows
      "N replies" and Reply on one line (`thread-more.tsx`), Reply opening the box in place, and a
      visitor's Reply signs them in and comes back to the discussion; the discussion counts threads;
      the comment layout, the composer's growing box, the toolbar's 2rem buttons and the steady
      scrollbar gutter are the prototype's; the view and comment menus are sheets on a phone
      (`sheet-head.tsx`); the byline always counts sections; a held collection's Share explains in a
      toast (`held-share.tsx`); Share's note shows only for private, or link-only to its keepers;
      signed out, Save and Report go to sign-in, which names what it continues ("Sign in to save
      {title}", "Sign in to report it."), and the save waits for the sign-in; a link-only reader
      reads the prototype's note; the read-only note's Upgrade sits in its sentence; Editing's filter
      line is reading's (`filter-line.tsx`); a delete toasts the collection's name, and deleting a
      hub's last collection goes to Your home with "{hub} and “title” will be deleted on {date}"
      (`flash-toast.tsx`: carried in memory across a client navigation, never in the address or
      browser storage). Left for M8: the already-reported
      toast and the authors' display names in comment menus.
- [x] (2026-12-24) M4. Your home, hub pages, Discover, Notifications, Save a
      link, Start a hub: a hub page's Find narrows its list in place as it is typed (`hub-find.tsx`;
      the API's hub list takes `q` over titles and descriptions, the banner still counts the whole
      hub), so the hub search page (`/h/:id/search`, `hub-search-results.tsx`) is removed; Discover's
      See all hubs lists every hub in place (`hubs=all`) and Show more hubs is removed; Discover's
      column and the hub page sit where the prototype's do, and Your home's and Notifications' titles
      are its section size; Discover's cards keep the two-line title and description reserves;
      the chip row's arrow is the prototype's; text buttons and small buttons are 2.75rem on touch
      and phones; Save a link's collection picker is always the picker (only New collection when
      there is none); a hold's and a release's notices open the Audit log narrowed to that
      collection; Notifications signed out goes to sign in; Your home's no-JavaScript Find button is
      removed.
- [x] (2026-12-24) M5. Manage for a hub's people: a discussion without a "?" is a
      comment (its own pill; only questions wait, and Overview counts those; the rule's one home is
      `comments/question.ts`); Overview's waiting line opens Comments unfiltered and its latest
      comments aren't greyed; a Comments row wraps on a phone as drawn; every Audit log event has
      its own address (`/manage/audit/<id>`, opened in place, Escape closes it, the address follows;
      the API's `at` starts a page at it), every opened row shows its outcome ("Succeeded" when none
      was recorded, which search matches), a row's sentence ends with its reason, and a hold names its
      collection; the Kind filter offers the kinds the reader's log holds (the API's `auditKinds`),
      and exports are Collections events (the Export kind is removed); held and released notices
      open their audit entry; a manager sees the handle read-only, "Only the owner, {name}, changes
      the handle."; Hide and Delete hub say their people are told; Find a person narrows Subscribers;
      Import's start bullet is the prototype's, an import that isn't here is the Import page, and
      "Import closed…" is removed; "Import cancelled" and "Preparing your export" are said to screen
      readers only; Export keeps its form with no collections (0, Export disabled); Recent exports
      drops the unreachable "Zip"; the Service and Platform groups use lock and layers.
- [x] (2026-12-24) M5b. Confirm it's you before the prototype's asking popups (a hub's people,
      Hide and Delete hub, Delete both, Remove access in Share and in Manage › Access, every team
      action), in place, as the popup's second step (`confirm-step.tsx`), enforced by the API
      (`sessions/proof.ts`, `RecentProofGuard`, 10 minutes for all; the owner chose one window on 24
      December 2026); a new account's set-up counts as a proof; the team's sign-in round trip and
      `recent_auth_required` are removed.
- [x] M6 (24 December 2026). The Ntumie team's Manage and the invitation pages. Fixed to match:
      - a team invitation's card names its real role ("to be a manager"), the admin's kept;
      - the transfer card says "On the free plan, its private collections become read-only." when
        the new owner's plan would lock some (the preview carries it, from the plan rule);
      - joining the team lands on Manage › Reports with "You're on the Ntumie team as a <role>.";
        joining a hub says "You <edit|manage> <hub> now.", by either path (signed in, or after
        sign-in or a new account);
      - an invitation's sign-in shows the invited address with no Change, its way back to the card;
      - an invitation's password step drops "You can add a passkey later in Settings." (an
        ordinary sign-up keeps it, as the prototype does);
      - Accounts: an open account's hubs, and its hub and collection invitations' Open, go to
        Manage › Hubs; a collection invitation reads "waiting";
      - the side list's Service and Platform icons are lock and layers;
      - the Hubs row picture is 2.5rem with a 0.5rem radius; Subscribers sits under Hub, after
        Hub ID;
      - the Audit log's team rows name the account or hub they acted on ("suspended deals254",
        "signed peter out of Ntumie", "held Small space growing") and end with the reason;
      - "What the team did to this account" shows the username in the Audit log's search box;
      - Team › Invite's refusals name the address;
      - the team's and a hub's people's toasts name who or what first ("deals254 suspended",
        "Peter Mwangi is a manager now", "Invitation sent to …"), and keep what happens after.
      Removed:
      - "Then sign in as usual." on the transfer card (the join card keeps it).
      Kept, by the 23 December decisions: paging, account search on Enter, the invitation entry
      page, no sessions in the Audit log, the team's own hubs and @ntumie without actions (their
      panel has no Actions section). Kept on this plan's reading of those decisions (error pages,
      empty-list and moderation wording), to confirm: the Manage error page (`operator-failure`),
      "No accounts yet." and "No hubs yet.", Hide comment's ", and can't show it again". Kept
      because removing it would make the panel untrue: the Hubs panel's "Deleted by its owner: …"
      and "Hidden by its owner." (the team's list includes such hubs, and the panel's pill reads
      Public for them).
      Moved to M8 (each needs a migration): an "already accepted" card (hub invitations and
      transfers are deleted once accepted, so a used link can't be told from a withdrawn one; the
      card keeps "or already accepted" until then), and the actor's team role in an event's Who
      (the audit role column allows hub and share roles only).
      To raise: an open account or hub moves to the top of its list (the prototype opens it in
      place); the bootstrap admin's invitation card, which the prototype doesn't draw; the team's
      rows about a collection say "held a collection" where the prototype names it, because
      ADR-0024 reads no event's title outside the current hub's own (naming it from the hold's
      public snapshot would need that record widened); a team invitation's row names neither the
      address nor the role, and a refused try reads "was refused a service action" (the row doesn't
      record what was tried); toasts join the prototype's naming to the app's consequence ("deals254
      suspended. They're signed out and can't use Ntumie."), and "You left <hub>" is the app's.
      Found in the side-by-side comparison and fixed: a group's pages in Manage's side list are
      words only; a row's buttons stretch to its role menu (40px); Manage's subtitles run the page's
      width; an account row's date leaves out the current year. The plain-form path keeps its
      generic notices until M9 removes it.
- [x] M7 (24 December 2026). Settings, sign-in and sign-up, Help and the emails. Fixed to match:
      - On this device is one card: its "kept in this browser only" line, Appearance as Light, Dark
        and System buttons that apply at once, and "Open links to other sites in this tab" as a
        switch that saves as it changes, "Saved" beside its label (Notifications' switches too);
        a row after a card's line or heading keeps its space;
      - the time zone is found by city or country ("Dar es Salaam / Tanzania · UTC+3", six at most,
        "No city matches …. Try a nearby capital."), in place of the list of zone names;
      - an empty display name reads "Enter a display name."; Create your account and the invitation
        card name the missing name ("Enter your first name." or "Enter your last name.") and keep
        what was typed; a short code reads "Enter all six digits.";
      - "Use a password instead" switches in place; a new authenticator's scan follows Confirm it's
        you with no "Continue" step; the setup key has Copy key; "Lost your current app? contact
        support." opens Contact support with the message written;
      - Remove passkey and Leave Ntumie ask first, then Confirm it's you, then act; the answer
        is kept in a sealed, 10-minute cookie (for that passkey, tied to the session cookie under
        its real name, cleared at sign-in and sign-out) with a one-time value that only Ntumie's
        own confirmation passes on as `go`, so the change runs by itself only after that answer and
        that confirmation, never from a link; the answer is recorded only where the question is
        answered, and the confirm step shows only after it (otherwise the question shows);
      - sign-in's leads read "Sign in to <what was waiting>." ("Sign in to comment on <title>.",
        "Sign in to open Manage."), without "Sign in again" or "Your session ended";
      - Help: an empty search goes back to Help; "How do I hand my hub over?" is back under Hubs;
        the bar's Discover hides on a phone where the bar has a search, as on Discover;
      - the team's and a hub's people's confirmations are said to screen readers only, as the
        prototype does (a removal still says nothing visible; deleting a collection keeps its toast);
      - the emails take the prototype's layout (emails.html): the wordmark with its blue dot, a
        24px headline, the 600-weight button, the footer's "Need help? See Help, or reply to this
        email to contact support." and the plain text's "Ntumie" header, "--" before who and why,
        and its sign-off; the support inbox's own email leaves out "Need help?". One `renderEmail`
        draws the headline, paragraphs, action and plain-text twin for every reader's email.
        Every email's Reply-To is the support inbox, as the transactional-email design says and
        the prototype shows: the hub and collection invitations and the transfer no longer reply
        to the inviter (which also showed the inviter's address to whoever was invited);
      - a card's hint sits under its heading (Notifications' hub card too), and a hub's name in
        Notifications has its label's weight;
      - the browser suite's sign-in stand-in accepts an authenticator code from the window before,
        as a real check does, so a code typed at a window's edge no longer fails a test.
      Removed: the Save preference button, the theme picker's "Saving…" and "Appearance saved."
      notices, the zone-name list, the "Confirmed. Continue to scan" step, the `?error=names`
      path, the old email footer ("Need help? Visit support") and each template's own plain-text
      builder.
      Already matching: the sign-in and sign-up footer, the appearance read on signed-out pages
      (decision 6), the authenticator header during Start, and the fields' sizes, labels and
      paddings in both themes (measured by the comparison's new field check).
      For M9: "Use a password instead" is a link only so the plain-form path keeps working; it
      goes back to the prototype's button when that path goes.
      Moved to M8: Shuffle's portrait (it needs a picture seed on the person, a migration).
      To raise: the emails' footer is built as the prototype draws it ("Need help? See Help, or
      reply to this email to contact support."), where the workspace's email standard says "Need
      help? Contact support." linking the support form (one line to put back); Lost your authenticator's "Use a
      passkey" needs the sign-in service to accept a passkey in place of the current code; the
      prototype underlines links in running text, the app underlines none; the sign-in card sits
      60px lower than the prototype's (carried from M2).
- [x] M8. The API additions the decisions need, and a plain comment's notice ("commented on",
      a "comment" kind, which needs a migration of the notices' kinds) with "your comment" for replies
      to one; the share destination recorded, so Analytics' "Not said" goes.
      Done (24 December 2026), one migration (`m8_api_additions`): a plain comment's notice and
      "replied to your question / your comment / a discussion you're in"; comment authors' full
      names; "You reported this…" for a collection, hub or comment the reader has an open report
      on; a referenced collection's description and link count; each share's destination
      (required, one of Copy, WhatsApp, X, LinkedIn, Email, the phone's share menu); a team
      member's role on their audit events; a used invitation or handover link answers "This
      invitation has been accepted" (a token-hash record, no email kept); Shuffle for a person's
      portrait (`POST /profile/picture`, the person_picture fake door removed); a hub search
      result's site and why it matched (a tag, its note, its description).
      Owner's changes on 24 December 2026, made in the app and the prototype alike: first and last
      name one under the other at full width (every product; handed to the workspace session), and
      the sign-in, sign-up, reset and invitation cards 30rem wide (Start's stay 34rem; UI patterns).
- [x] (2026-12-24) M9. No-JavaScript fallbacks removed. The owner: "if most of feature won't work without it,
      then no need to assume operations without it". An action that runs through the page's script
      loses its second, no-script branch. Reading stays server-rendered: pages, links, paging, the
      Find fields and the native forms a script only enhances (sign-in, Save a link, a comment,
      Help's contact), whose one path serves both. Removed:
      - Settings: Account's `<noscript>` Save; Notifications' two `<noscript>` Saves; the
        redirect-with-notice branches of `profile-save`, `notification-settings`,
        `device-preferences` and `theme`, with the notices only they used (`profile-invalid`,
        `settings-saved`, `device-saved`, `appearance-saved`, and the rest left unused).
      - Settings › Change your name: the `error=names` redirect and its reading on the invitation
        card.
      - Sign-up: "Use a password instead" back to the prototype's button.
      - Manage: Audit log's `<noscript>` Apply; Hub access's `<noscript>` Show and Save; the
        redirect-with-notice branches of `hub-profile`, `hub-people`, `hub-state`, `team`,
        `operation` and `identity`, with their notices; hub-forms' private-on-free branch "chosen
        without a script".
      - Manage access: the `<noscript>` role and Save on a person, the `<noscript>` role and message
        when inviting, and the general access Save; access-forms' redirect-with-notice branches.
      - The invitation pages: the `<noscript>` "paste the full link" forms (team and hub
        invitations, collection invitations).
      - The reader: Find's submit button (Enter submits); the composer's reference `<select>`.
      - The `<noscript>` role Saves in Manage › Team and Manage › People, and Manage › Hub's
        profile Save.
      - A session that ends during a Manage action no longer re-posts the form natively (the
        old route back through sign-in): it signs in again and returns to the page.
      - The hub's own page: Show it again and Restore it send in place (they were plain forms).
      - The browser tests' no-JavaScript runs of these actions; their JavaScript runs stay. Sign-up
        needs a script now (Create a passkey, or "Use a password instead" as a button).
      Kept: Editing's "Editing needs JavaScript" note, the dates' UTC reading without a script, and
      the Holds Find button (the prototype has it).
- [x] (2026-12-25) M10. The prototype carries the additions and decisions (the 404, error and
      expired-draft pages, Audit log paging, Premium on the audience step, "Use my Gravatar", the
      admin can't leave, one section and one link per comment, the app's Help and privacy text, the
      export-ready, data-download and support emails). Finish-work: no code or security defects; the
      review's cleanups applied (dead notice codes, unread `returnTo` fields, one home for the
      scripted step helper and the Secure-cookie rule); the hub handle's button waits for the script.
      Docs follow M9. The owner's answers below are in the app and the prototype.

## Surprises & Discoveries

- Kept on purpose, to raise with the owner: the app wraps paragraphs with `text-wrap: pretty` (no
  one-word last lines), so a few lines break a word earlier than the prototype's; Help's phone strip
  runs the full width, where the prototype's stops 2rem short of the right edge (an accidental width);
  the bottom sheet's grab handle sits 0.5rem down, as the prototype's `.sheet-card` intends (a later
  rule of its own puts it flush). The sign-in card sits 60px higher than the prototype's because its
  prototype-only note shares the centring space.
- M3's readings of the prototype: the discussion's total counts threads, not every reply, as its
  filter does; a reference to another collection is not a link (no note, no tags), so the byline,
  the delete popup and the API's link counts leave references out; the side list keeps collections
  oldest first, where the prototype lists them in the order its data was written (to raise). The skip
  link stays "Skip to content" on every page; the prototype's "Skip to the document" only fits a
  collection (to raise).
- M5's readings, kept to raise: the Audit log's line keeps the app's retention ("sign-ins are kept
  for 90 days and the team's events for two years"), which is what the service does, where the
  prototype says "Kept for a year"; an editor's line says it holds their own changes, as the API
  shows them; Recent exports keeps "Couldn't be made" for a job that failed, which the prototype
  doesn't model; People keeps "· Inactive" (a real account state); Analytics keeps its faded bars for
  days with 1–4 saves, as the "Fewer than 5" decision asks. Without a script, a not-found page in
  Manage streams empty (its words come in by script), which the no-JavaScript decision accepts.
- M5b's readings: only Delete both (a collection with its hub) asks Confirm it's you; a plain Delete
  collection doesn't, as the prototype marks it. The prototype's Report popup would ask too (it has no
  `fresh` mark, likely by accident); reporting isn't a Manage or team action, so it doesn't ask (to
  raise). A new account's set-up counts as a proof for 10 minutes, as it already did for sign-in
  changes, so a just-made account could take a team action in that time if it had a team role (to
  raise). Without a script, a guarded action whose session hasn't proved itself is refused with a
  generic notice; the no-JavaScript paths go in M9.
- The branch began before `main`'s one-baseline migration; it was rebased onto `main` before M1's
  commit.

- Signed-in screens could not be measured locally: the dev database was empty and the local sign-in
  needs auth's shared development service. M0 uses Ntumie's own stand-in
  (`apps/api/test/fixtures/signin-fake.ts`) instead of changing that shared service.

## Decision Log

The owner accepted every recommendation on 23 December 2026:

- Decision: Confirm it's you before Manage and team actions, in place, as the prototype draws it.
  Rationale: ADR-0080 already requires a recent proof for changes; the in-place step is the prototype's.
- Decision: the Audit log records no address, device or session for an event; the prototype drops
  "Where from". Rationale: privacy; the data is not collected.
- Decision: saves from 1 to 4 read "Fewer than 5" everywhere; views, clicks and subscribers are exact.
  Rationale: saves are private; the prototype contradicted itself.
- Decision: a top-level discussion with "?" is a question, otherwise a comment; Overview's waiting
  count and notifications follow. Rationale: the prototype's rule.
- Decision: Private shows Premium on Start's audience step (ADR-0078). The prototype is updated.
- Decision: appearance is a per-browser choice, applied signed out too.
- Decision: Shuffle your portrait is built (a person's picture seed).
- Decision: the privacy notice and the Help answers on import and export keep the app's text, which
  describes what the service does; the prototype is updated.
- Decision: the API returns whether the reader already reported a collection, a referenced
  collection's link count and description, and records which app a Share went to.
- Decision: a comment points at one section and one link at most, as built.
- Decision: kept rules the prototype doesn't show: the one admin can't leave; the team can't act on
  its own hubs or @ntumie; account search keeps the email out of the address; Share's Copy uses a
  tracked link.
- Decision: an export of up to 3 collections downloads at once; more are prepared and emailed.
- Decision: additions that stay and go into the prototype: paging, the 404, error and expired-draft
  pages, empty-list wording, the invitation pages that keep the token out of logs, moderation wording,
  the export-ready and support emails.
- Decision: no-JavaScript fallbacks are removed (ADR-0064 stands): Find's submit buttons, the
  composer's reference `<select>`, Manage access's `<noscript>` role and Save, the home library's Find
  button. Reading stays server-rendered.

The owner decided on 24 December 2026, for M8:

- Decision: a verified Gravatar is the picture until the person shuffles; Shuffle steps through the
  drawn portraits for everyone, and "Use my Gravatar" goes back to it. Rationale: the owner, 24
  December 2026: Gravatar wins at first sign-in, and its owner can still shuffle to the drawn ones.
- Decision: an accepted hub invitation or handover leaves a record of its link (the token's hash,
  the hub, who accepted and when, no email), so a used link reads "This invitation has been
  accepted". Rationale: tells a used link from a withdrawn one without keeping the invited email; a
  record of its own keeps the invitation tables to what is still pending.

- Decision: every Ntumie invitation (hub, team, the first admin, collection) is Ntumie's own email.
  A new address signs up from the invitation card: both names, auth's sign-up code, then set-up.
  Anyone can be invited to the team before they have an account. Rationale: Ntumie's sign-up is
  open, so an invitation is an offer rather than the only way in (as it is in Soko and HashiNet,
  where auth's link must prove the address). Sending through auth would save that one code but
  bring auth's per-visitor send limit, one open invitation per address (a newer link replaces the
  older), two senders, and a release that waits on auth. It keeps the shared-identity plan's rule
  that every Ntumie invitation is Ntumie's own. The owner first chose auth on 24 December 2026,
  then chose this the same day, before any of it was committed.

The owner decided on 25 December 2026, at M10:

- Decision: where the app differs on purpose, the app stands and the prototype is updated: the Audit
  log's retention line (what the service does), "Skip to content" on every page, collections oldest
  first in the side list, `text-wrap: pretty`, Help's full-width phone strip, the grab handle 0.5rem
  down, and the sign-in card's position.
- Decision: Confirm it's you stays on actions that take something away; Report, a hub role change and
  a new account's first 10 minutes don't ask.
- Decision: every reader's email ends "Need help? Contact support.", linking Help's contact form (the
  workspace's email standard).
- Decision: links in running text are underlined, as the prototype draws them.

## Outcomes & Retrospective

Every screen in the prototype's `nav` was compared with the app at 1440, 768 and 390 in both themes:
on 25 December 2026, 74 screens at 1440 light, the differences left are the data's (dates, counts,
seed rows) or recorded additions, with none new since M8's run. `bun run verify` passes; the browser
suite passes (142 of 143 at the first run; the one failure, Manage access's Upgrade losing its return
address in the review's cleanup, was fixed and rerun). The owner's walkthrough in the local app is
pending.

What it taught: a built screen has to be measured against the prototype as it is built, not after;
the comparison tool (`bun run compare:prototype`) is how. Removing a path needs a search for every
caller, including names built from a prefix and native forms posting to the handler.

## Context And Orientation

The web app is `apps/web` (Next.js App Router: routes in `apps/web/src/app`, components in
`apps/web/src/components`, one stylesheet `apps/web/src/app/globals.css`). The API is `apps/api`
(NestJS). Shared types are `packages/types`; emails `packages/email`. The prototype's screens are
routed `#<persona>-<screen>`; its personas, screens and walkthrough are declared in
`prototypes/ntumie-redesign/h-document/app.js` (`proto({...})`), its styles in `app.css`.

The differences, area by area, with file and line on both sides, are listed in the comparison notes
(kept in the local handoff for the duration of this plan); each milestone below names its groups.

## Plan Of Work

M0: a local comparison script beside the browser verification (`tooling/`), which starts the app on
the sign-in stand-in with a seed matching the prototype's people and collections, signs in as each
persona, and measures named elements at 1440, 768 and 390 in light and dark on both the app and the
prototype, printing the differences. It is a local tool: the prototype is not in the repository.

M1, the frame and shared pieces: the phone frame (bar 3.5rem with its divider, page `--sheet`,
gutters 1rem, the band's inset); heading weights (700); the hero buttons; the dark band's colours;
the Not available card (collections and hubs: one card, the prototype's words, one button); the public
footer under every Start, sign-in and sign-up card; phone menus and confirmations as bottom sheets; the
account menu's unread count and the team role pill; toasts that name who or what.

M2 to M7 follow the comparison's area lists: fix to match, remove leftovers, and implement the
decisions in their area. M8 adds the API fields and records the decisions need, with tests. M9
removes the fallbacks. M10 updates the prototype with what stays, runs finish-work and merges.

## Concrete Steps

Each milestone on the local branch `match-prototype` (from `main`, with `landing-band` merged
first): change, then `bun run verify` (exit 0), then the M0 comparison for the milestone's screens
with no unexplained difference, then one commit.

## Validation And Acceptance

Accepted when the M0 comparison reports no difference on any screen in the prototype's `nav` beyond
the recorded additions, `bun run verify` passes, the browser suite passes, and the owner walks the
prototype's walkthrough in the local app.

## Idempotence And Recovery

Every milestone is a commit on a local branch; nothing is pushed until the owner says so. A milestone
can be redone from its parent commit.

## Artifacts And Notes

The comparison's raw notes and screenshots are disposable (`ref/`, scratch).

## Interfaces And Dependencies

M8 changes the API: `packages/types` gains the reported flag, a reference's link count and
description, the share destination, and a person's picture seed; each change has its migration (on
the baseline chain) and tests.
