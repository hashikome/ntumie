# Exports

Status: built. A collection's own Export (the reader), Manage › Tools › Export (a hub's
collections, many at once) and Download your data (Settings › Account). Code:
`apps/api/src/modules/exports/`, the web's `lib/export-forms.ts`, `app/manage/export/`,
`app/exports/[id]/` and `app/settings/account/`.

## A collection's own Export

The keeper's toolbar (owner, managers, editors and contributors, a read-only private collection
included) has **Export**: a popup asking for PDF (the default), Word or Markdown, each with what it is
for. It is a plain form posted to `/forms/collection-export`, whose handler passes the API's file
straight through as a download, so it works without JavaScript; a failure returns to the collection
with a notice.

`POST /exports { collectionId, format, timeZone? }` answers with the file. Someone who can't read the
collection gets 404, a reader who doesn't keep it 403. The file is made in the request, outside the
authority lock, so a collection over one batch (5,000 rows, or 1,000,000 bytes of text) is refused
(413). It is named after the collection's title and dated by the day, in the person's time zone (their
setting, else the browser's zone the form sends, else UTC): `starting-a-kitchen-garden-2026-12-23.pdf`.
A title with no letters or digits takes the collection's ID.

The title is the H1 with its description below; sections are H2 with their descriptions; a section
that holds no link is left out, as readers never see it (ADR-0076). Each link is a list item with its
page's stored description after a dash and the curator's note under it:
`- [Title](url) — what the page is about`, then `Note: …`. A reference is a link to the collection on Ntumie (`/c/<id>` on the
web origin); one the person can't open reads "A collection that isn't available to you." All three
renderers are programmatic (string-building, `pdfkit`, `docx`).

## Manage › Tools › Export

For a hub's owner and managers (`runsHub`), over the hub Manage shows. `GET /exports/hub?hubId=`
gives the collections to choose from (each with its link count and the hub's collections it
references that the person can open) and Recent exports: the person's prepared exports of that hub
while they work, newest first, at most 20. The page chooses All your collections or some (a search
field with chips, a checkbox list without a script), one of four formats, and, when the choice
references other collections, **Include N referenced collections** (one level).

| Format | File |
| --- | --- |
| Excel workbook | `ntumie-collections-<date>.xlsx`: an Overview sheet linking to a sheet per collection; sections as bold rows with their descriptions, then each link's title, link, tags, note, who added it and the day. Every cell is a string or a number, never a formula. |
| Browser bookmarks | `ntumie-bookmarks-<date>.html`, Netscape's format: a folder per collection, a folder per section, descriptions as `<DD>`, tags and notes as `TAGS` and `NOTE`. |
| Markdown | One collection's `.md`, or `ntumie-documents-<date>.zip` with a document per collection, a reference linking to its file when that collection is in the export. |
| CSV | `ntumie-links-<date>.csv`, Import's own columns (`collection, collection description, section, section description, url, title, tags, note`). |

Bookmarks and CSV import back (bulk-import.md). In the CSV a cell a spreadsheet would run as a formula
(starting with `= + - @`, a tab or a return) starts with `'`, which Import takes off again;
descriptions sit on their first row only; a section with no links keeps a row without a URL, and so
does a collection with neither. References don't travel in bookmarks or CSV: they are Ntumie's own.

`POST /exports/hub { hubId, format, collectionIds?, refs?, timeZone? }`. Up to 1,000 links and 3,000
rows (links, sections, references) the answer is the file (200), made outside the authority lock;
only the audit entry (`collections.export`, with its format, all or chosen, how it was delivered and
its counts of collections, referenced collections and links) is written under it, with the session
and the role checked again. A bigger export is **prepared** (202, an `ExportJob`): one waits at a time and ten a day (429
beyond). A collection over one batch refuses the whole export (413). The form posts to
`/forms/hub-export`; a prepared one returns to the page with "Preparing your export. We'll email you
a link when it's ready."

## Download your data

Settings › Account › Your data: everything that is the person's, as they can see it now, in one zip.
`GET /exports/data` gives the copy kept for them, or null; `POST /exports/data { timeZone? }` asks for
a new one (202). One is kept at a time: asking again deletes the last; asked while one is being
prepared, it answers with that one. Two a day (`request_budgets`, scope `data-export`; 429 beyond).
The row shows Prepare; "Preparing. We'll email you when it's ready."; "Ready until <date>, only for
you." with **Download** and **Prepare a new one**; or "We couldn't make your last copy. Prepare it
again." It is a plain form posted to `/forms/data-export`.

`ntumie-data-<username>-<date>.zip` holds:

| File | What |
| --- | --- |
| `collections.csv` | The collections in hubs the person owns, and those they made in other hubs, that they can still open, in Export's CSV. |
| `comments.csv` | Their comments and replies still shown (`collection, kind, when, text`). |
| `saved.csv` | Their saves (`collection, hub, link, saved`). |
| `subscriptions.csv` | The live hubs they subscribe to (`hub, handle, muted, since`). |
| `account.json` | Name, username, email, time zone, when they joined, and every hub they own, manage or edit, with their role. |
| `audit-log.csv` | Their own content and sign-in events (`when, action, hub, collection`); never the team's records. |
| `README.txt` | What each file is. |

A save, comment or event in a collection the person can no longer open keeps only what is theirs: the
collection's title is left out (a save keeps the title they last saw). Times are UTC. Handles in the
CSVs go without "@", which a spreadsheet would take for a formula. Comments and events are read a
thousand at a time; a collection over one batch fails the copy, as it fails a hub export.

## Prepared files

`export_jobs` holds both kinds: `export` (a hub's) and `data`. The worker (`export-jobs.ts`) takes one
waiting job at a time under a 10-minute lease, up to 3 attempts; a worker that stops mid-way leaves it
to be taken again once the lease ends, and a job whose attempts are spent has failed. It makes the file
with no transaction open, as its owner would see it now (a hub export only while they still run the
hub, and only the collections they can still read; a data copy only while the account is active),
written a batch of collections at a time straight into its gzip copy. A file is at most 50 MB, stored
in at most 12 MB compressed (PostgreSQL's write takes several times a value's size: under the
worker's 256 MB a 15 MB value was stored and a 25 MB one killed the process). Then, in one
transaction, it stores the file and queues its email ("Your export is ready" or "Your data is ready to
download", `@ntumie/email` `file-ready`): what was prepared, Download, "It works until <date>, only
for you", and a line saying it can be ignored.

A prepared file works 7 days, then the maintenance tick deletes it. `GET /exports/:id` and
`GET /exports/:id/file` answer only its owner while it works, and a hub export only while they still
run its hub; anything else, someone else's or an expired one, is the same 404. The email's Download
opens `/exports/<id>` (signed in): "Your export is ready" with Download, "Your export is being
prepared", "This export couldn't be made", or "This export has expired" with Export again. A data copy
downloads from Settings › Account, which the email and `/exports/<id>` of a copy lead to.
