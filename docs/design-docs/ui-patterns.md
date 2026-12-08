# UI patterns

Status: current for the cobalt redesign (prototype `h-document`); the build follows it slice by slice.

Which screen is the reference for each reusable piece of Ntumie's interface. A new screen that needs one
of these copies the reference (its layout, wording, confirmation and re-authentication) instead of
building its own. The owner's rules for every product are in the workspace's `brand/design-taste.md`;
this page holds what is Ntumie's. Tokens and components are in `DESIGN.md` once the design is locked;
the decisions behind each pattern are in the cobalt redesign plan's Decision Log.

**How this page is kept.** The prototype, design-build and design-audit skills read it before they build
or judge a Ntumie screen. When the owner settles a pattern in a review, the session records it here in
the same change, with his words and the date, and says so; a pattern is updated, never repeated.

## Frames and navigation

| Piece | Reference | Notes |
| --- | --- | --- |
| Side list with sections | Manage (`#amina-manage`) | Pigfarm's sections: chevron items, one open, the current one bold, pages along a rule; a phone shows tabs |
| Side list, plain | Settings (`#amina-settings`) | Icons and names, the current page tinted |
| Bar with search in the middle | Discover (`#amina-discover`), Help | The product's one search field and dropdown |
| Chips that scroll, with ‹ › | Discover, Help | `DISCOVER.chipRow`; never wrap |
| Find a record, open it in place | Service › Accounts, Hubs, Reports | A search, then rows that open in place with their facts and actions; the address follows the open row (owner, 7 December 2026) |
| A role changed in a list | Manage › People, Manage access, Service › Team | A quiet menu on the row, changed at once, announced and logged; no confirm (owner, 7 December 2026). Team's too, with no exception: an old sign-in asks "Confirm it's you" first (owner, 8 December 2026: one rule for role menus) |
| Report | A collection you read, a hub's page, another's comment | A flag; one popup with the reason and a few words; the reporter is told the outcome, and the notice opens what they reported (owner, 7 December 2026) |
| Working a report | Service › Reports (`#halima-manage/reports`) | Grouped by what was reported; Open as the public sees it, Hold (Hide comment), Dismiss, or pass it on: a moderator to a manager, a manager to an admin (a handle). What Hubs or Holds does to the same thing closes its reports, and Hubs says when a hub has open ones (owner, 8 December 2026) |
| Saving | The collection in Editing (`#amina-c/starting`) | Every change saves on its own; nothing says "Saved" while all is well; only a save that can't happen speaks (Offline, Couldn't save, Retry) (owner, 8 December 2026) |
| Switching a view's mode | The collection's toolbar (`#amina-c/starting`, `#neema-c/starting`) | One mode menu for readers and keepers: its icon, name and chevron; each mode described in the menu (Editing, Compact, Detailed); never a toggle or a pair, since a keeper adds a third mode. The other controls beside it are icons of one weight (owner, 8 December 2026) |
| Share a link | Share on a collection (`#amina-c/starting`) | The apps first (WhatsApp, X, LinkedIn, Email), each its own logo in the ink's colour on a quiet circle, then the link with the blue Copy: Copy is the main action, the apps the alternatives; never the apps' brand colours, which would pull attention from Copy (owner, 8 December 2026) |
| Help | Help (`#neema-help`), an answer (`#neema-help/hide-hub`) | "Help" beside the logo opens its front page (Popular questions, then each topic with See all); no topic pills. Every other Help page has three columns: the topics as chevron sections (the one you're in open, the question you're on in blue), the page, and On this page with a marker that follows the reading. The side columns stay quieter than the answer. Was this helpful? keeps your choice selected; its thanks shows briefly (owner, 8 December 2026, from the platform's Help) |
| Hiding or deleting what people run with you | Manage › Hub › Profile | The hub's managers and editors are told, in Notifications, whenever its owner hides or deletes it (owner, 8 December 2026) |
| A choice inside a panel | Save a link › Who can read it | A pill that opens a step of its own in the panel (radio rows, Back, Done); never a popup on a popup (owner, 7 December 2026) |
| Tabs that scroll on a phone, with ‹ › | Settings, Manage | `rowArrows`: the chips' arrows, shown only where there is more; wide screens unchanged (owner, 7 December 2026) |
| A hub's own page | Your hub (`#amina-home`) | Exactly as visitors see it (Share only); its left list: the hub, Recent, What's new, the person's lists, Manage |
| All of a hub's collections | Manage › Collections | Every visibility, as YouTube Studio's Content; the hub's page shows only the public ones |
| A collection's side list | The collection (`#amina-c/starting`); built in `reader-side-list.tsx` | The hub's name, Search this hub, then "Collections": the open one checked, its sections along a rule that marks the one being read. A rail on desktop; below 75rem the same list is a drawer from the bar's chevron, and choosing a section closes it |
| A page's part of the bar | The collection's Discussion, people and Share; built through the `@bar` slot | A page adds its controls between the brand and Discover, read on the server with the page's own reads; below 64rem Discover and Share show their icons only |
| A collection's byline | The collection (`#amina-c/starting`) | The hub's name, linked, then Updated and the counts; no "From"; never the person (owner, 7 and 8 December 2026) |
| A single-task card's top line | Start a collection (`#visitor-start`), Start a hub, Sign in | A back arrow at the top left (a later step goes to the one before, keeping what was typed; the first goes back where the person came from), then "Step n of m", never a row of step names; one card width through every step; a choice step inside it (Who can read it?) has no arrow: Done is its way out (owner, 8 December 2026) |
| Starting a hub | Start a hub (`#amina-newhub`) | Start a collection's page adapted: the hub's name, then its first collection; a hub never starts empty (owner, 8 December 2026) |
| Hiding a hub | Manage › Hub › Profile (`#amina-manage/hub`) | Owner only, red, above Delete hub: out of sight for everyone outside the hub until shown again; nothing deleted; its people keep working (owner, 8 December 2026, YouTube's Hide) |
| Deleting a hub | Manage › Hub › Profile (`#amina-manage/hub`) | Owner only, red, at the page's foot; the popup names what goes and asks for the handle typed and a recent sign-in; 30 days out of sight, restorable; deleting a hub's last collection is Delete both (owner, 8 December 2026) |
| Switching hubs | The picture's menu | "Your hubs" with role and a check; Start a new hub |
| Public pages | Landing, About, Help, Privacy, Terms | Wordmark signed out (icon signed in); the one-line footer at the window's foot |
| A page of answers | Help's question (`/help/<question>`, `#visitor-help/recovery`) | Three columns: the side list (chevron topics, the one you're in open, the page you're on in blue), the answer under a crumb, On this page following the reading; "Was this helpful?" then "Next:"; a phone gets one strip of the side list, opened on the current page (owner, 8 December 2026) |
| Sign-in pages | Sign in (`#visitor-signin`) | One centred card, the faint wordmark at the foot, "Signing in as … Change" ("Creating an account as …", "… is on its way. Change"), small print below a rule; links in the link colour, never underlined (owner, 7 December 2026) |

## Lists, rows and cards

| Piece | Reference | Notes |
| --- | --- | --- |
| A person row | Manage access (the collection's Share › Manage access) | Picture, name, @username and role line, the control at the end |
| People who run or staff something | Manage › Team (`#david-manage/team`), Manage › People | Invite at the top right; People; Pending invitations; destructive actions quiet and red |
| Cards of rows | Manage pages (`mg-card`, `mg-row`) | A card's h2, then rows with their actions at the end |
| Dashboard | Manage › Overview | At a glance; Needs your attention (links to sections); latest items |

## Actions

| Piece | Reference | Notes |
| --- | --- | --- |
| Any action that asks | The shared popup (`popup`) | Question, one short sentence of consequence, fields, Cancel and the verb |
| Invite | Team's Invite a moderator | Email only; an address already in or invited is said so |
| Resend and Revoke | Team's | Both ask first |
| A destructive action in a row | Remove, Revoke (Manage › People, Team, Manage access, Manage › Access) | Red quiet text in the row (danger), and it asks first with a red confirm (owner, 7 December 2026) |
| An action that shuts something or someone out | Deactivate, Suspend, Hold, Hold hub, Cancel transfer, Turn off authenticator | Red, though it can be undone: it takes effect at once (owner, 7 December 2026) |
| How long an invitation lasts | Team, Manage › People | Team's 7 days (staff access); a hub's 30 (owner, 7 December 2026) |
| An offer the other person accepts | Transfer (Manage › People) | Neutral, never red: nothing is lost until they accept, and it can be cancelled; red is only for what's lost the moment you confirm (owner, 7 December 2026) |
| Re-authentication | "Confirm it's you" (the popup's fresh check) | Same rule for every sensitive action on a page |
| Help and support | Help (`#visitor-help`), Contact support | Answers to read; support is the form |
| Search | Discover's (the bar's field) | Dropdown with matched words, "See all results for …", Enter opens the results page, "Nothing in <place> matches …"; Help's follows it |
| Form errors | Sign-in's fields | Each error under its own field, the field marked invalid and focused |
| Confirming an email | Check your email (`#visitor-signup/code`) | A code to type, never a link (a password reset is the link); Continue, never auto-submit; resend after a countdown |
