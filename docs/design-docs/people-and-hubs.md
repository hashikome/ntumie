# People and hubs

Status: identity and optional hubs implemented; subscriptions remain
planned in the home/subscriptions slice. Decision:
[ADR-0079](../engineering-decisions/0079-hubs-run-by-owners-managers-and-editors.md), which also lets a person own, manage
or edit several hubs (slice 3 of the redesign; this document follows it as it lands).
Collection grants use `viewer` and `contributor`.

## Two identities

| | Person (the account) | Hub (their publishing space) |
| --- | --- | --- |
| Identity | **username** and a name | **Hub name** and its own **@handle** |
| Has one? | Everyone with an account | Optional — created with a collection, never empty (ADR-0079); a person may own, manage or edit several |
| Owns | Account identity and private collection bookmarks | Every collection in it; planned hub subscriptions target its immutable ID |
| Shows up as | Commenters, contributors, audit entries (`username` as plain text; a comment author's name links to their hub whenever that hub is public); invited viewers and contributors in the owner's access list (name and email) | Collection pages, Discover, its own page (`Hub name @handle`, at `/@handle`) |
| Others can | Add them to a collection, or invite their email address | **Subscribe** (planned) |
| Transferable | — | By its owner, to a manager of at least 7 days who accepts; its collections stay in it |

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
- **The hub page** (`/@handle`, `/h/<hubId>`) is the same for everyone: its
  picture, name, @handle, description, collection saves and count, Subscribe (a
  fake door until subscriptions exist) and Share, then its public collections as
  rows, with **Find in <hub>** opening the hub's search and Sort (Last updated or
  Name). A hub with none says "No public collections yet." People in the hub see
  it as visitors do, with **Back to your hub** in place of the actions.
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
| **Sign in** | Through the sign-in service with a passkey, or a password and any authenticator ([sign-in](sign-in.md)); an address without an account is sent to Create an account |
| **Create account** | The address proved with an emailed code, both names, then a passkey or a password; no hub is made. The display name starts as the two names and the username is generated. Without a hub, the person can read, bookmark, comment and collaborate |
| **Bookmark a collection** | Saves a private reference for the person (`CollectionSave.userId`); no hub is needed or created |
| **No hub yet** | Your home (`/home`) is the person's own banner with Start a collection; a first hub comes with the first collection (ADR-0079), and opening a page never creates one |
| **Start a hub** | `/hubs/new`, from the account menu: the hub's name (at most 60, not one the person already runs), then its first collection (first link, optional name, who can read it); `POST /api/v1/hubs` makes both in one transaction, at most 5 a day per person. The handle comes from the name (whole words, about 18 characters, `-2` when taken), avoiding handles in use or retired, reserved words and people's usernames. The new hub becomes current |
| **Import** | Those who run the hub (owner, managers), into the hub their new work goes to; with no live hub, the draft waits on the person and its first committed collection makes the hub. Contributors and editors cannot import |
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
- `hubs.owner_user_id` names the hub's one owner; a user may own several hubs, or none.
- The account-creation hook assigns usernames; it creates no hub (ADR-0079). First-link saves and
  collection creation create a missing hub under the authority transaction; failed first-link saves leave none. Imports need
  management authority and create the missing hub with the first committed collection; bookmarks require no hub.
- Person references in the API are `PersonRef { userId, username }`; hub
  references carry their own id, name and handle. There is no public person
  endpoint. Public hub responses carry the hub's id, name, handle and description,
  never its owner's name or account.
- A comment author's name links to their hub whenever it is public. Email and
  saved collections remain private.

## Settings and account entry points

Profile editing lives under the account menu's **Your account** entry at
`/settings`. The account menu lists Your hubs (each with its picture and role, a
check on the current one; choosing one makes it current through
`POST /api/v1/me/current-hub` and opens Your home), Start a hub (Start a new hub
once there is one), Notifications, Your account, Manage (service staff only) and
Sign out, with Privacy, Terms and Help at its foot. People in a hub reach its
Manage from Your home's left list.
Settings initializes newly available hub controls from the returned profile
without discarding newer edits. Notification preferences belong in Settings, in
their own section.

## Public hub connection

A public hub shows itself by its name and `@handle`; no public response names its
owner. A comment author's name links to their hub whenever it has
a public collection. There is no setting for it and no personal bio: a person is
their picture, name and username beside what they write, and their hub is their
public face.

## Private display preferences

User stores nullable `time_zone`, exposed only as `timeZone` in authenticated
GET/PATCH profile. Null means Automatic (device timezone); explicit IANA names are
validated and normalized by the API. The preference follows the account, renders
on the server, and never appears in public responses. See
[ADR-0045](../engineering-decisions/0045-account-timezone-preference.md).
