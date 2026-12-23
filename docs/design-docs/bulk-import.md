# Bulk import

Status: built (Manage › Tools › Import). Settled in
[ADR-0084](../engineering-decisions/0084-imports-match-collections-review-once-and-undo.md). Code:
`apps/api/src/modules/imports/` and the web's `app/manage/import/`, `lib/import-forms.ts`,
`components/import-drop.tsx`, `components/import-selection.tsx`.

Bulk import is Save a link at scale: the same rules for every link, one review to fix things before
they land, and a way back. A browser's bookmarks or a CSV goes into one hub's collections: each folder
into the collection whose title matches it, or into a new one; Review shows each link as Ready or
Needs attention; Import adds them in the background; Done says where they went and offers Undo.

## Who imports, and where

An import fills the hub it names (`hubId`), for those who run it, its owner and managers
(`runsHub`); editors and contributors have no Import (403). Its collections are the hub's that the
person can still write into: not held from them, not read-only (a private collection whose owner is on
the free plan). Someone without a hub, or naming a deleted one, is refused and nothing is made. An
import is its person's alone: anyone else, or its person once they no longer run the hub, gets 404.
The worker checks again at every batch: the account is active and the person still runs the hub.

## Journey

1. **Start** (`/manage/import`): the resume line for the newest waiting import ("CSV file is waiting
   for review: 3 ready, 1 need attention." with Continue); sources (Chrome, Edge, Firefox, Safari,
   CSV), each with how to get its file, CSV with "Download the template"
   (`/manage/import/template`, Export's columns with two example rows); the drop area, which sends the
   file on choosing or dropping it ("Read the file" without a script); and what happens next. A file
   that can't be read says why under the drop area.
2. **What we found** (`/manage/import/<id>`, step 1 of 3): each folder and where it goes:
   `“Seeds” → Seed starting indoors`, or `“Recipes” → New collection “Recipes”`, with how many links;
   folders deeper than a section, folded into their section, are named. **Review links** goes on.
3. **Review** (step 2 of 3): tabs **Ready** and **Needs attention**, ten links shown with Load more.
   Each row says its link, where it goes (collection and section) and, when it needs attention, why
   and what to do. Rows are chosen with checkboxes; the selection bar (shown by CSS while any is
   checked, so it needs no script) changes their collection or section, or offers Retry, Use the
   file's title, Leave out, and Clear selection. Leave out says how many with Undo (up to 100 links
   at a time). **Import N links** adds the ready ones; **Cancel** forgets the import.
4. **Done** (step 3 of 3): how many links went where, the new collections and their read setting in
   one line, **Undo import** while it can be undone, **Import another file**, and **Review them** for
   links still needing attention.

States the board doesn't draw: while pages are looked up, What we found and Review say "Checking N
links: their titles and descriptions come from each page." and refresh; a commit or undo running
says so ("Adding N links. This page updates when they're in.") and hides the step's buttons; one that
gave up after three attempts says what to do; an import that is gone says "This import is no longer
here". Review's title names the file's kind ("Review Browser bookmarks", "Review CSV file").

Every screen is plain forms posted to `/forms/import-*` (the upload to `/forms/import-start`), with
the import's `version`; a script adds sending on change and the Leave out toast, each with a
`<noscript>` fallback.

## Files

One file up to 10 MB. Browser bookmark HTML (Netscape's format) or a CSV; text files aren't read (a
list of links is a CSV with a `url` header). The kind is told from the content: the bookmarks doctype,
or an `<a … href=` in the first megabyte, with a pattern that can't run past the next tag. A file with
a NUL byte is refused.

**Bookmarks.** Browser wrappers ("Bookmarks bar", "Other bookmarks", "Favorites bar" and the
toolbar's marker) are stripped at the top. A folder is a collection, its subfolder a section; deeper
folders fold into their section and are named. Links outside any folder go to "Bookmarks". A
folder's or section's `<DD>` is its description; a link's `TAGS` (comma-separated) and `NOTE` are
kept, and its label is the file's title. A section folder with no links is an empty section.
Nesting beyond 64 levels is refused.

**CSV.** Export's eight columns (`collection, collection description, section, section description,
url, title, tags, note`), matched by name in any order, with the names other tools use (`link`,
`folder`, `name`, `labels`, `notes`…); only `url` is required, unknown columns are ignored. Tags are
separated by `;` or `|`. A leading `'` before a formula character, which Export writes, is taken
off. Descriptions are read once (the first one counts). A row with a section and no `url` is an empty
section; a row with neither is skipped. Links with no collection go to "Imported". RFC 4180 quoting;
a malformed quote is refused rather than shifting later cells.

Cells are cut to what their columns hold: names and titles 255, a collection's description 2,000, a
section's 500, a note 280; tags normalized and capped as everywhere. Names from the file are plain
keys: a folder named `__proto__` or `constructor` is a folder.

Up to 5,000 rows a file, links and empty sections together (an empty section named twice, or one that
has links after all, counts once).

## Matching

A folder goes into the hub's collection titled exactly as it is, else into the one every word of the
folder starts a word of (a trailing "s" allowed: "Seeds" → "Seed starting indoors"), else into a new
collection named after it. A subfolder goes into the collection's section of the same name, else a
new section at the end. Review can move any link to another collection or a new one by name, and to
another section, a new one, or above the sections. A collection an import makes is "Only people with
access" when the hub's owner has the plan, "Anyone with the link" otherwise; it is never listed until
the person chooses. No read setting is asked during import.

## Rows and statuses

A link's status is worked out when it is read, never stored:

| Status | Meaning |
| --- | --- |
| Checking | Its page is being looked up. |
| Ready | It will be added. |
| Needs attention | It won't be added until it is changed; the reason says why. |
| Imported | Added (it holds its resource's ID). |
| Left out | Left out by the person; Undo or restore puts it back. |

| Reason | What to do |
| --- | --- |
| `invalid_address` | Not a public web link; it can only be left out. |
| `unreachable` | The page couldn't be reached: Retry, or Use the file's title. |
| `no_collection` | Choose a collection. |
| `collection_unavailable`, `section_unavailable` | The collection or section is gone, or can no longer be written into: choose another. |
| `already_saved` | Already in that collection: it is skipped unless another is chosen. |
| `duplicate` | Earlier in this file for the same collection: skipped unless another is chosen. |

Titles come from the page, as for any save; Use the file's title keeps the file's when the page
can't be reached. Page lookups share link metadata and run in the worker, outside the write lock,
against a budget of 15,000 a day per person, counted before the import is made, so a refused file
leaves nothing.

## Jobs and Undo

**Import** and **Undo** are worker jobs on the import (`job`), one batch of 100 links a second, each
under the authority lock in a savepoint. A batch that throws rolls back and is tried again; after
three attempts the job stops (`failedJob`) and the import waits as it was.

- **Import** adds a batch of ready links to their collections: new collections and sections first
  (recorded on the import, and found again by name in later batches while they can still be written
  into), then each link at the end of its section or above the sections, with its note, tags and
  the file's title if chosen. A batch that adds nothing ends the job. Then the file's empty sections,
  100 a batch, only in collections this import's links from that folder went into; then Done,
  audited `import.complete` with its source and counts (links added, the collections they went
  into, collections and sections made, links still needing attention), with the `import_done`
  notification.
- **Undo** removes this import's links still present, by resource ID, edited or not; then the
  sections it made that have nothing under them, and the collections it made that are empty and
  that nobody else may have found: not the hub's only collection, never announced, with no share,
  invitation, save, comment or reference. Audited `import.undo` with the links it took out (counted
  across its batches, `undone_links`) and the collections it removed and kept; the import returns
  to Review.

Undo stays while Done can be reached: until the import expires or the person starts their next
import in that hub, which ends it.

## Limits and lifetime

- Up to 3 unfinished imports a person in a hub; a fourth file is refused (409, `imports_waiting`).
  An import is unfinished while it isn't done, a job runs, or links are neither added nor left out.
- An import expires 30 days after its last change; the worker deletes up to 100 expired ones a
  minute. Deleting or expiring an import never removes what it added.
- When an import's lookups are done, the worker sends `import_ready` once ("Your import is ready to
  review: N ready, N need attention"), which opens it.

## API

- `POST /imports` (multipart: `hubId`, `file`) → the import (`ImportView`). Errors:
  `import_no_links` (400), `import_too_many_links` or `payload_too_large` (413), `imports_waiting`
  (409), `too_many_requests` (429), `invalid_import` (400).
- `GET /imports/current?hubId=` → the newest waiting import in that hub, or null.
- `GET /imports/:id` → stage, counts, what was found, job state, Done's summary.
- `GET /imports/:id/rows?status=&cursor=&limit=` → a status's rows in the file's order, 100 at most.
- `POST /imports/:id/rows { version, rowIds, action, collectionId?, newCollection?, sectionId?,
  newSection? }`: `collection`, `section`, `retry`, `file_title`, `leave_out`, `restore`.
- `POST /imports/:id/review`, `/commit`, `/undo { version }`; `DELETE /imports/:id { version }`.

Every change carries the import's `version`; an old one is 409 (`version_conflict`), shown as "This
import changed".

## Paid or free

Bookmarks and CSV import are free (ADR-0028). File and lookup budgets are operational limits, not a
payment requirement. [Document imports and assisted curation](ai-curation.md) are paid and would
reuse this review.
