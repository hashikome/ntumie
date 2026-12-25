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
| Side list with sections | Manage (`#amina-manage`) | A client product's sections: chevron items, one open, the current one bold, pages along a rule; a phone shows tabs |
| A page's width | Your home, Manage, Settings, a hub's page | One centred measure, 60rem, beside the side list or alone, so the list stays put between pages (Paul, 15 December 2026; workspace design-taste.md); only wide tables and things side by side take the full width |
| Side list, plain | Settings (`#amina-settings`) | Icons and names, the current page tinted. One icon means one thing: no two items of the side list and the account menu share an icon (Paul, 25 December 2026: the hub's grid, the team's Manage a shield, Subscriptions a feed) |
| Bar with search in the middle | Discover (`#amina-discover`), Help | The product's one search field and dropdown |
| Chips that scroll | Discover | `ScrollRow`: one line, the chosen chip in view, a fade on the edge with more; never wrap, never ‹ ›, no visible scrollbar (Paul, 25 December 2026, every product) |
| Find a record, open it in place | Service › Accounts (`#ntumie-manage/accounts`), Hubs, Reports | A search, then rows that open in place with their facts and actions; the address follows the open row |
| An account's actions | Accounts' open row (`#ntumie-manage/accounts`) | One row of buttons with short labels, least to most severe: Sign out, Verify identity, Suspend (or Lift the suspension), Deactivate (or Reactivate); only those the reader may use, each asking first with a required reason; under the row at most one short standing note (Paul, 17 December 2026) |
| A role changed in a list | Manage › People, Service › Team (`ChangeRole`); Manage access | On a person's opened row, **Change role**: a dialog titled "Change {name}'s role", the roles as choices each with what it does, the current one chosen, "It takes effect straight away."; after Confirm it's you when the sign-in is old, announced and logged. Manage access keeps its quiet Reader / Contributor menu per collection |
| Report | A collection you read, a hub's page, another's comment | A flag; one popup with the reason and a few words; the reporter is told the outcome, and the notice opens what they reported |
| Working a report | Service › Reports (`#halima-manage/reports`) | Grouped by what was reported; Open as the public sees it, Hold (Hide comment), Dismiss, or pass it on: a moderator to a manager, a manager to an admin (a handle). What Hubs or Holds does to the same thing closes its reports, and Hubs says when a hub has open ones |
| Saving | The collection in Editing (`#amina-c/starting`) | Every change saves on its own; nothing says "Saved" while all is well; only a save that can't happen speaks (Offline, Couldn't save, Retry) |
| Switching a view's mode | The collection's toolbar (`#amina-c/starting`, `#neema-c/starting`) | One mode menu for readers and keepers: its icon, name and chevron; each mode described in the menu (Editing, Compact, Detailed); never a toggle or a pair, since a keeper adds a third mode. The other controls beside it are icons of one weight |
| Share a link | Share on a collection (`#amina-c/starting`) | The apps first (WhatsApp, X, LinkedIn, Email), each its own logo in the ink's colour on a quiet circle, then the link with the blue Copy: Copy is the main action, the apps the alternatives; never the apps' brand colours, which would pull attention from Copy |
| Help | Help (`#neema-help`), an answer (`#neema-help/hide-hub`) | "Help" beside the logo opens its front page (Popular questions, then each topic with See all); no topic pills. Every other Help page has three columns: the topics as chevron sections (the one you're in open, the question you're on in blue), the page, and On this page with a marker that follows the reading. The side columns stay quieter than the answer. Was this helpful? keeps your choice selected; its thanks shows briefly (from the platform's Help) |
| Hiding or deleting what people run with you | Manage › Hub › Profile | The hub's managers and editors are told, in Notifications, whenever its owner hides or deletes it |
| A choice inside a panel | Save a link › Who can read it | A pill that opens a step of its own in the panel (radio rows, Back, Done); never a popup on a popup |
| Tabs that scroll on a phone | Settings, Manage, Your home, Help | `ScrollRow`: one line, the current tab in view when the page opens, a fade on the edge with more; no arrows, no visible scrollbar (Paul, 25 December 2026, every product) |
| A hub's own page | Your hub (`#amina-home`) | Exactly as visitors see it (Share only); its left list: the hub, Recent, What's new, the person's lists, Manage |
| All of a hub's collections | Manage › Collections | Every visibility, as YouTube Studio's Content; the hub's page shows only the public ones |
| A collection's side list | The collection (`#amina-c/starting`); built in `reader-side-list.tsx` | The hub's name, Search this hub, then "Collections": the open one checked, its sections along a rule that marks the one being read. A rail on desktop; below 75rem the same list is a drawer from the bar's chevron, and choosing a section closes it |
| A page's part of the bar | The collection's Discussion, people and Share; built through the `@bar` slot | A page adds its controls between the brand and Discover, read on the server with the page's own reads; below 64rem Discover and Share show their icons only |
| A collection's byline | The collection (`#amina-c/starting`) | The hub's name, linked, then Updated and the counts; no "From"; never the person |
| A single-task card's top line | Start a collection (`#visitor-start`), Start a hub, Sign in | A back arrow at the top left (a later step goes to the one before, keeping what was typed; the first goes back where the person came from), then "Step n of m", never a row of step names; one card width through every step (sign-in, sign-up, reset and invitation cards 30rem; Start a collection and Start a hub 34rem, for their choices; Paul, 24 December 2026); a choice step inside it (Who can read it?) has no arrow: Done is its way out |
| Starting a hub | Start a hub (`#amina-newhub`) | Start a collection's page adapted: the hub's name, then its first collection; a hub never starts empty |
| Hiding a hub | Manage › Hub › Profile (`#amina-manage/hub`) | Owner only, red, above Delete hub: out of sight for everyone outside the hub until shown again; nothing deleted; its people keep working (YouTube's Hide) |
| Deleting a hub | Manage › Hub › Profile (`#amina-manage/hub`) | Owner only, red, at the page's foot; the popup names what goes and asks for the handle typed; 30 days out of sight, restorable; deleting a hub's last collection is Delete both |
| Switching hubs | The picture's menu | "Your hubs" with role and a check; Start a new hub |
| Public pages | Landing, About, Help, Privacy, Terms | Wordmark signed out (icon signed in); the one-line footer at the window's foot |
| A page of answers | Help's question (`/help/<question>`, `#visitor-help/recovery`) | Three columns: the side list (chevron topics, the one you're in open, the page you're on in blue), the answer under a crumb, On this page following the reading; "Was this helpful?" then "Next:"; a phone gets one strip of the side list, opened on the current page |
| Sign-in pages | Sign in (`#visitor-signin`) | One centred card, the faint wordmark at the foot, "Signing in as … Change" ("Creating an account as …", "… is on its way. Change"), small print below a rule; links in the link colour, never underlined |

## Lists, rows and cards

| Piece | Reference | Notes |
| --- | --- | --- |
| A person row | Manage › Hub › People, Team (`OpenRow` in `people-list.tsx`), as Accounts | Picture, name, one quiet line "{Role} since {date} · @username"; it opens at every width, one at a time, into two columns of facts (who they are; what they did here: invited by "{name}, on {date}" first), then the actions flat under both, 44px tall on a phone. Accounts' rows open at their own address |
| A list's filters | Every Manage list: Team, People, Access, Accounts, Comments, Collections, Hubs, Holds, Reports, the Audit log (`FilterBar`, `SentFilterBar`, `AuditFilters`) | A labelled Search, then a labelled select per filter (none for a search alone), Clear filters once one is set, there only (an empty result says just that nothing matches); a select's label reads with its first choice ("Show: All collections") and the select is as wide as its longest choice; the count above, where an intro would sit ("1 of 4 people · 2 invitations", "7 hubs"); kept in the address, an opened row too; a row's extra inputs (Custom's dates) on a row of their own. Records are rows that open in place (`OpenRow`), never cards of fields. Each keeps its own width, the search the widest, none stretched to fill the row; on a phone the search takes its own row and the selects pair two to a row (workspace design-taste.md) |
| People who run or staff something | Manage › Team (`#ntumie-manage/team`), Manage › People | Invite at the top right; People; **Invitations** (never "Pending"): "Expires {date}" while waiting, "Expired {date}" or "Revoked {date}" in red, kept 30 days with Resend only, accepted ones gone; destructive actions quiet and red; a row offers only what the reader may do to that person (Team: someone below them, never themselves) |
| Cards of rows | Manage pages (`mg-card`, `mg-row`) | A card's h2, then rows with their actions at the end |
| A settings page | Settings › Notifications (`#amina-settings/notifications`) | Titled cards of rows: a card's title and one-line intro, then rows of a setting's name, one short line and its control on the right; a change is made in place or in a dialog, never in a form that opens under its row (Change name, Change email, Change password: one dialog in steps, Confirm it's you first when one is due; Paul, 14 December 2026). No bold second line under a heading. Every Settings page, Account and Sign-in and security too; a profile (a picture with its name and fields) is Manage › Profile's card instead: the picture block, then fields stacked at full width, saved as you go (Paul, 13 December 2026: "a settings page that delivers a uniform cohesive experience") |
| A set-up that takes steps | Sign-in and security › Add a passkey, Set up your authenticator app | A dialog titled for the task; above the title, the back arrow (from step 2) and "Step 1 of 2", as Start a collection (none for one step), as HashiNet's sign-in flows (Paul, 13 December 2026); a passkey is added, then tried; the authenticator is scanned, then confirmed with its code |
| A table of records | Manage › Collections (`#amina-manage/content`, `HubCollectionTable`) | Column headings over aligned facts (Title and Held, Visibility on every row, Owner with avatar, Updated, Size, Saves, numbers right-aligned); the whole row opens the record, shown by its highlight, never an underline; no action column when the record's page has the action; below 44rem each row is its title, then Visibility · Owner, then Updated · Size · Saves |
| A collection's row in Overview | Manage › Overview's latest collections (`HubCollectionLine`) | Title, then views, saves and updated in columns the rows share, Analytics at the right; below 75rem the facts sit under the title |
| Dashboard | Manage › Overview | At a glance; Needs your attention (links to sections); latest items |
| An account's details | Manage › Accounts, an opened account (`#ntumie-manage/accounts/deals254`) | The state's mark only on the row's line; in the details, Status is a plain-text row under Joined in the Account column: "Active", or one sentence with who, when and the short reason ("Suspended by Halima Said on 7 Dec 2026. Reason: Spam"). The rest of a reason is a Reason details row under Hubs. No mark or block above the columns (owner, 25 Dec 2026: "put status under Joined") |
| A date | Every screen, email and export (`LocalTime`) | Day, short month, year: "7 Dec 2026"; "7 Dec" within this year where the row allows it; the month is never spelled out (owner, 25 Dec 2026) |

## Actions

| Piece | Reference | Notes |
| --- | --- | --- |
| Any action that asks | The shared popup (`popup`) | No title band: the question is the heading, a small × in the top-right corner, one short sentence of consequence, fields, then Cancel and the verb at the bottom right. A popup with no question (Share, Save a link) takes its title as the heading, so the × sits beside a title, never over a field (a rule for every product: the workspace's brand/design-taste.md) |
| Invite | Team's Invite (`#ntumie-manage/team/invite`) | The address and a role below the inviter's (the admin a Manager or Moderator, a manager a Moderator); an address already in or invited is said so |
| Accepting an invitation | The team's (`#visitor-invite/grace@example.org`), a hub's, an offer of ownership | One light card: one sentence (who invited which address to what), First name and Last name only when the address is new, then **Continue to Ntumie** (an offer of ownership: Accept ownership; a button that finishes a flow names where it goes, never a bare "Continue"); then Choose how you'll sign in, or sign in as usual (Paul, 15 December 2026). Create your account asks for both names the same way, both required (Paul, 16 December 2026) |
| Resend and Revoke | Team's | Both ask first |
| A destructive action in a row | Remove, Revoke (Manage › People, Team, Manage access, Manage › Access) | Red quiet text in the row (danger), and it asks first with a red confirm. Team's Remove asks for a reason and says what it doesn't do: "They keep their account, but lose the team's pages and audit events at once. Inviting them again is the only way back." |
| An action that is blocked | Accounts' Deactivate while the person owns hubs; Settings' Leave Ntumie; Verify identity with no checks left | Still looks like a button, never greyed or explained by a hint line under the row; pressed, it opens a popup that says why (the question names the obstacle, one sentence of what to do first) with one OK (Paul, 17 December 2026, every product; workspace design-taste.md) |
| Checking someone is who they say | Verify identity (Accounts' row) | A popup asking "Is this <username>?", one sentence (type what they wrote; only how many matched shows, never the records; two must match), the three answers as fields, a required reason, then "Check the answers"; it reports the count and the checks left, never which answer was wrong |
| An action that shuts something or someone out | Deactivate, Suspend, Hold, Hold hub, Cancel transfer | Red, though it can be undone: it takes effect at once |
| How long an invitation lasts | Team, Manage › People | 7 days for every invitation, the team's, a hub's and a collection's, as auth's (Paul, 17 December 2026, every product) |
| Turning off a way to sign in | Turn off authenticator (Settings › Sign-in and security) | Neutral, never red, its popup too (Paul, 14 December 2026; workspace design-taste.md) |
| An offer the other person accepts | Transfer (Manage › People) | Neutral, never red: nothing is lost until they accept, and it can be cancelled; red is only for what's lost the moment you confirm |
| Re-authentication | "Confirm it's you" (the popup's fresh check) | Same rule for every sensitive action on a page |
| Help and support | Help (`#visitor-help`), Contact support | Answers to read; support is the form |
| The search key | Every page's main search (Help's and Discover's bar, a hub's "Find in", "Search this hub") | Shows "/", and "/" focuses it; one per page; a collection's own Find has none; hidden on phones |
| Search | Discover's (the bar's field) | Dropdown with matched words, "See all results for …", Enter opens the results page, "Nothing in <place> matches …"; Help's follows it |
| Form errors | Sign-in's fields | Each error under its own field, the field marked invalid and focused |
| Confirming an email | Check your email (`#visitor-signup/code`) | A code to type, never a link (a password reset is the link); Continue, never auto-submit; resend after a countdown |
