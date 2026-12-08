# People and hubs

Status: identity and optional hubs implemented; subscriptions remain
planned in the home/subscriptions slice. Decision:
[ADR-0018](../engineering-decisions/0018-people-and-hubs-are-separate.md).
Collection grants use `viewer` and `contributor`.

## Two identities

| | Person (the account) | Hub (their publishing space) |
| --- | --- | --- |
| Identity | **username** and a name | **Hub name** and its own **@handle** |
| Has one? | Everyone with an account | Optional — selected during signup with a name, created explicitly with Create hub, or on first saved link, first collection or collection transfer; at most one per person |
| Owns | Account identity and private collection bookmarks | Every collection in it; planned hub subscriptions target its immutable ID |
| Shows up as | Commenters, contributors, History entries (`username` as plain text; a comment author's name links to their hub when that hub is public and shows its owner); invited viewers and contributors in the owner's access list (name and email) | Collection pages, Discover, its own page (`Hub name @handle`, at `/@handle`) |
| Others can | Grant collection access; email invitations are planned | **Subscribe** (planned) |
| Transferable | — | Never (collections are) |

The hub is the face: wherever something it owns appears, it shows as the hub.
People act as themselves.

## Namespaces and routes

Like YouTube channels (`/@handle`):

- **Hubs** live at `/@handle`; a **person** has no page of their own. Usernames
  and handles are separate namespaces (lowercase `[a-z0-9-]`; usernames 3–20,
  hub handles 3–60), so a person may give their hub their own username
  (`/@paul`) or another handle (`/@webcornerhub`). Every other top-level path is
  the app's own.
- Usernames reserve the app's own route words (`home`, `settings`, `profile`,
  `notifications`, `discover`, `platform`, `manage`, `capture`, `sign-in`,
  `sign-up`, `support`, `help`, `share`, `people`, `c`, `h`, `api`, `forms`, …
  plus a buffer for future routes) and every reserved handle. Handles reserve
  API path words (`api`, `discover`, `hubs`, `collections`, …). Both reserve
  `ntumie`, Ntumie's own account and hub.
- **The hub page** (`/@handle`) shows its picture, name, @handle, description,
  collection saves and count, Subscribe (a fake door until subscriptions exist),
  Share, and its public collections as rows, with **Find in <hub>** opening the
  hub's search.
- Permanent addresses use IDs: `/h/<hubId>` and `/c/<id>`. Collections have only
  the ID address.

In the interface hubs read as **@handle** and people as their plain
**username**, unlinked, so the two never look alike.

## Username availability

[ADR-0026](../engineering-decisions/0026-username-availability.md) defines the
backend-enforced policy and its GitHub/npm references. Username input is trimmed
and lowercased; stored values use 3–20 ASCII letters, digits and single internal
hyphens. Dots and underscores are invalid. Availability and reserved-name checks
remove hyphens: `UserName`, `username` and `user-name` compete for one claim;
`share` and `s-hare` are both reserved. The owner can change their own spelling.
The API checks this key during onboarding and profile changes, and a SQL unique
expression index prevents bypass. Display retains the selected lowercase
spelling. Hub handle availability keeps
its existing separate, exact-spelling rules.

An otherwise valid overlong draft can receive a backend-checked shortening
suggestion: a readable prefix, hyphen and four letters/digits, at most 20 total.
The web offers an explicit Use button; it never silently saves the replacement.
Suggestions do not reserve a name and saving rechecks availability. Live
suggestions enhance the settings form; native forms support manual names within
the same saved limit.

## Names

- People appear by username, as plain text. The owner's collection access list
  can show name and email for a direct share.
- A hub page reads "Hub name", then "@handle".

## Signing in, saving and the hub

| Action | Result |
| --- | --- |
| **Sign in** | Authenticate an existing account; a verified missing identity requires explicit account creation |
| **Create account** | Verified creation offers an optional named hub, off by default. Initial hub handle equals the generated username; existing and retired hub handles are excluded. Without a hub, the person can read, bookmark, comment and collaborate (ADR-0044) |
| **Bookmark a collection** | Saves a private reference for the person (`CollectionSave.userId`); no hub is needed or created |
| **No hub yet** | `/hub` sends a hubless person to Start a collection (`/start`); a hub comes with the first collection (ADR-0069), and opening a page never creates one |
| **Import** | Owner-only, into an existing personal hub; a missing hub returns `hub_unavailable`. Contributors cannot import into shared collections |
| **Save your first link** | Sign in (or sign up) **and add the link**. No hub yet: it is created on the spot with a first private collection holding the link. A hub with collections: the person chooses the collection (or a new one), as on Save a link. Existing accounts are never turned away |
| **Save a link** / creating a collection (signed in) | The same rule: the hub is created if missing, otherwise the link goes where the person chooses |

- Sign-up derives the username from the name, or a readable random one; never
  from the email.
- A new hub is named from the person by default and takes their username as its
  handle when unreserved. Both name and handle stay editable as its purpose
  changes. Handle renames require 30 days between changes; retired spellings
  cannot be reused by anyone, including the original owner (ADR-0043).
- Someone who only reads or contributes by invitation never gets a hub.
- Paid entitlements are planned under [monetization](monetization.md) and ADR-0028;
  they extend convenience and private sharing without changing identity or ownership.

## Subscriptions

Planned: people subscribe to hubs (like YouTube), with a per-hub notifications toggle;
subscriptions belong to the person, subscribers to the hub. People are not
followed. See [hub home and subscriptions](hub-home-and-following.md).

## Data

- `users.username` (unique, reserved words blocked); `hubs.handle` stays
  unique in its own namespace.
- `hubs.owner_user_id` stays unique (one hub per person); a user may have none.
- The account-creation hook assigns usernames and optionally creates the requested named
  hub in the same transaction (ADR-0044). Explicit hub creation, first-link
  saves, collection creation and incoming transfers create a missing hub under the
  authority transaction; failed first-link saves leave none. Imports need owner
  management authority and create the missing hub when a draft starts
  (ADR-0069; hidden until a collection is committed); bookmarks require no hub.
- Person references in the API are `PersonRef { userId, username }`; hub
  references carry their own id, name and handle. There is no public person
  endpoint. Public hub responses include the owner reference.
- `Hub.showOwner` (default true) controls the public person/hub relationship.
  Opting out removes the hub owner reference and name from public API responses,
  and comment authors' names stop linking to that hub. Email and saved
  collections remain private.

## Settings and account entry points

Profile editing lives under the account menu's **Your account** entry at
`/settings`. The account menu lists Your hub (when the person has one),
Notifications, Your account, Manage (when authorized) and Sign out, with Privacy,
Terms and Help at its foot. A hubless person's `/hub` goes to Start a collection.
Settings initializes newly available hub controls from the returned profile
without discarding newer edits. Notification preferences belong in Settings, in
their own section.

## Public hub connection

Settings labels the preference **Show owner**. When enabled, the hub's owner
reference appears in public hub responses, and a comment author's name links to
their hub when it has published collections. When disabled, the hub keeps its own
name and `@handle` without owner attribution, and comments show the author's
username as plain text. The signed-in account menu still links privately to the
person's hub. A hidden public relationship never means the person has no hub or
should create another. Contributor lists and immutable content authorship are
unaffected.

## Personal bio

User.bio is optional plain text, independent of the hub description. Profile
settings offers a 500-character textarea beneath Username. Both autosave and
native forms persist it without creating a hub. The API trims outer whitespace
and stores blank input as null; omitted updates preserve it. Non-string and
overlong input is rejected. No public page shows it; operators see it in Manage's
account detail.

## Private display preferences

User stores nullable `time_zone`, exposed only as `timeZone` in authenticated
GET/PATCH profile. Null means Automatic (device timezone); explicit IANA names are
validated and normalized by the API. The preference follows the account, renders
on the server, and never appears in public responses. See
[ADR-0045](../engineering-decisions/0045-account-timezone-preference.md).
