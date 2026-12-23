# Slice 7: Finding and moving

This ExecPlan is a living document. Maintain it according to `PLANS.md`.
Keep `Progress`, `Surprises & Discoveries`, `Decision Log`, and
`Outcomes & Retrospective` current as work proceeds.

It is the detailed plan for row 7 of `build-redesign-in-slices.md` (the slice plan this one defers to
for the ground rules: local branch `slice-7`, each step deleting what it replaces, `bun run verify` and
a commit per step, finish-work at the end, no push until Paul's word for the complete version).

## Purpose / Big Picture

People find collections and hubs on Discover, bring their links in from a browser or a CSV, take their
collections out in the formats other tools read, and take a copy of everything that is theirs. After
this slice:

- **Discover** has the board's layout: the search in the bar with suggestions as you type, a row of
  topics with an Order select, For you, Save on collection cards, hubs ordered by subscribers or age,
  and search that also matches the titles of the links inside a collection, saying why each matched.
- **Import** is one flow in Manage › Tools: Start, What we found, Review, Done. Folders go into the
  collection whose title matches, or into a new one; Done lists where the links went and offers Undo.
- **Export** in Manage › Tools takes many collections at once as Excel, browser bookmarks, Markdown or
  CSV. Big exports are prepared, emailed and kept 7 days under Recent exports.
- **Download your data** in Settings › Account prepares one zip of everything that is the person's,
  emailed, kept 7 days, only for them.
- With slice 7 the redesign is a complete version: the design audit over slices 1 to 7 runs at its
  finish-work, and `main` is pushed only on Paul's word.

Observe it: run the app (`docs/runbooks/local-development.md`), open `/discover`, type in the bar's
search; as a hub owner open Manage › Tools › Import with a bookmarks file, then Export; open Settings ›
Account › Download your data.

## Progress

- [x] (2026-12-23) Gap map (`ref/slice-7-gap-map.md`, disposable) and Paul's answers to its 15
  questions (all as recommended; Decision Log).
- [x] (2026-12-23) Step 0: the prototype amended (Q3, Q7, Q11); journey `checks/slice7-answers`.
- [x] (2026-12-23) Step 1: Discover API (`DiscoverService`, For you in the overview, search's
  `why` and link titles, readers' saves, `viewer` on listings; `test/discover.e2e.spec.ts`).
- [x] (2026-12-23) Step 2: Discover screens (search in the bar with suggestions, topic row and
  Order, For you, the board's collection and hub cards with Save/Saved/Yours, signed-out Save
  through sign-in, results with why, the empty states, hub search's "Search Discover").
- [x] (2026-12-23) Step 3: Export API and prepared files (`POST exports` for a collection's
  document, `POST exports/hub` with xlsx, bookmarks, Markdown and CSV, `export_jobs` prepared by the
  worker with its email, `GET exports`, `GET exports/:id[/file]`, the purge; dated names).
- [x] (2026-12-23) Step 4: Manage › Tools › Export (`GET exports/hub?hubId=` replaces `GET exports`:
  the hub's collections with links and references, and Recent exports; `/manage/export` with the
  chips chooser, a checkbox list without a script; `/forms/hub-export`; `/exports/<id>` and its
  file; the Tools group (Import, Export); Delete hub's "Export first to keep a copy.").
- [x] (2026-12-23) Step 5: Import model (`import_drafts` per hub with stage, job and receipts,
  `import_rows` with each link's target; `import_folders` removed; the parser reads Export's
  bookmarks and CSV back; `POST imports` with the hub, `GET imports/current`, rows by status,
  `POST :id/rows` with six actions, review, commit and undo as worker jobs in batches of 100 with
  three attempts, Cancel; `import.complete` and `import.undo` audited).
- [x] (2026-12-23) Step 6: Import screens (`/manage/import` Start with sources, how-to, the drop area
  and the CSV template; `/manage/import/<id>` What we found, Review with Ready and Needs attention,
  selection and Load more, Done with Undo; Overview's line and the notices lead to them; the old
  `/manage/import-export` pages, review table and their styles removed).
- [x] (2026-12-23) Step 7: Download your data (`GET`/`POST exports/data`, kind `data` on
  `export_jobs` prepared by the worker as `ntumie-data-<username>-<date>.zip` with its seven files;
  one kept at a time, two a day; Settings › Account's Your data row; the fake door, its interest key
  and notice removed).
- [x] (2026-12-23) Step 8: Docs and close-out. ADR-0084 replaces ADR-0012, ADR-0074 amended,
  `bulk-import.md` and `exports.md` rewritten, PRODUCT, RELIABILITY, SECURITY, Help, the guides
  and the privacy page brought to the build. Finish-work: the code review's P2 (Undo forgot the
  collections it kept, so importing again made a duplicate) fixed with an e2e test; the security
  review found nothing. The design audit over slices 1 to 7 at 1440 and 390, light and dark, fixed
  Manage's comment rows on a phone (a P1, sideways scrolling), What we found's rows, two wording
  slips; two findings went to the tech-debt tracker for Paul. The board's What we found now draws
  an unmatched folder as a new collection, Ready, as built.

## Surprises & Discoveries

- Observation: Discover search matches no link titles, although ADR-0074 lists them.
  Evidence: `apps/api/src/modules/search/search.service.ts` `discover` searches title, description
  and tags only.
- Observation: Discover listings count every save, keepers' included.
  Evidence: `collections.service.ts` `toListings` counts `_count.saves` with no `by_keeper` filter.
- Observation: the tech-debt tracker's `search` fake-door entry is already untrue (search is built).
- Observation: the board's journeys run at `http://localhost:8700/h-document/`; at the host's address
  the screens sit in a frame and 24 of 25 fail for that reason alone.
  Evidence: 26 of 26 pass at `/h-document/` (23 December 2026).
- Observation: a plain `GET /api/v1/discover` must stay "every public collection, newest first";
  several tests (and the old Newest list) read it that way. Popular is asked for with `order=popular`
  and, untagged, lists only what readers saved in the last 30 days.
- Observation: hub search can't name its hub in the API's answer: an unknown hub and one with nothing
  readable must answer alike. The dialog passes the name it already has; the no-script page says
  "this hub".
- Observation: Escape in a search field clears its words natively before anything else; with the
  suggestions open, Discover's field takes Escape to close them and keep the words.
- Observation: search results no longer narrow by tag (the board has no tag chip on results), so the
  API's `tag` parameter on `discover/search` went with it.
- Observation: `audit_logs` checks its content actions in SQL (`audit_content_check`), so a new
  action needs the constraint widened in its migration; without it the write fails with a 500.
- Observation: the collection's own document export makes 13 reads (tags and who added each link come
  in the one row query; the size check and the person's zone are one each), the same for one reference
  as for twenty; a hub export of one batch makes 18, or 24 with references.
- Observation: run in a scope with the worker's 256 MiB limit and no swap, a prepared workbook made
  whole in memory finished at 10,000 short links and was killed for memory at 20,000 (the journal's
  `oom-kill`); an out-of-memory kill takes the email sender down with it. Written a batch at a time,
  the same limit made every format at 80,000 links and a workbook of 200,000 in 38 s, with no kill.
  A single collection written whole fit at 10,000 links and was killed at 20,000, so the per-collection
  limit of 5,000 keeps half the room. Storing the file is the other bound: PostgreSQL's write takes
  several times a value's size, and a 15 MB value was stored where a 25 MB one was killed.
- Observation: Prisma's `findMany` with tags and who added each link failed on a collection of 70,000
  links (most likely its includes send every row ID as a bind parameter, past PostgreSQL's limit), so
  the export's rows come from one SQL query with the collections as an array parameter.

## Decision Log

Paul, 23 December 2026, answering the gap map's questions ("proceed for all as you recommended"):

- Decision (Q1): an import's folder goes into the collection whose title matches it: exactly first,
  else when every word of the folder starts a word of the title (plurals allowed); otherwise a new
  collection named after the folder. What we found shows every match and Review changes it per row.
  This replaces ADR-0012 (drafts committed one collection at a time; existing collections never
  matched) with a new record.
- Decision (Q2): two levels, as drawn: a folder is a collection, its subfolder a section. Deeper
  folders fold into their section and What we found names them. Browser wrappers ("Bookmarks bar",
  "Other bookmarks") are still stripped. Nested folders no longer become collections joined by
  references.
- Decision (Q3): a collection an import makes is "Only people with access" when the hub's owner has
  the plan, "Anyone with the link" otherwise; never listed until the person chooses. Done says which
  in one line. No read setting is asked during import. The board is amended.
- Decision (Q4): the CSV is the 8 columns Export writes (`collection, collection description, section,
  section description, url, title, tags, note`), matched by name; only `url` is required; unknown
  columns are ignored; tags separated by `;` or `|`; notes kept. Help's `imports` topic and the
  ntumie. guides are rewritten for the built flow (Chrome, Edge, Firefox, Safari and CSV; no Pocket).
- Decision (Q5): TXT files are no longer read; a list of links is a CSV with a `url` header.
- Decision (Q6): up to 3 unfinished imports. Start shows the newest waiting one; a fourth file is
  refused in the drop area's error line.
- Decision (Q7): an import fills the current hub's collections only, for those who run it. The board's
  wider candidates (collections elsewhere the person contributes to) are amended away.
- Decision (Q8): Undo stays while Done can be reached: until the import expires (30 days after its
  last change) or the person starts the next one. It removes this import's links still present (by
  resource ID), even if edited since; then the sections and collections the import made, only if they
  are now empty. A hub's only collection, or one already Public and announced, stays, emptied. Audited
  `import.undo`. The commit records what it made.
- Decision (Q9): up to 1,000 links download at once; a larger export is prepared: kept compressed in
  PostgreSQL (`export_jobs`, at most 50 MB a file), deleted after 7 days. The emailed link opens
  `/exports/<id>` only for the person who asked, signed in; after 7 days it says the export expired and
  offers Export again. Owners and managers export the current hub, with no ID cap. PRODUCT's "exports
  are never stored" is amended.
- Decision (Q10): Download your data holds the collections in hubs the person owns plus collections
  they made elsewhere, their comments and replies still shown, their saves and subscriptions,
  `account.json` with every hub and their role in it, and their own audit events. Same job, email and
  7-day owner-only link as prepared exports; one ready file at a time, at most 2 prepared a day.
- Decision (Q11): Discover search adds link titles; matching stays word-start prefix without stemming
  ("seed" already finds "seeds"). Up to 3 hubs show, with "See all hubs" when more match (a small
  addition to the board).
- Decision (Q12): Popular this month and every ranking count readers' saves only (`readerSave`).
  Newest collections sort by `published_at`. Hubs: Most subscribed is `subscriber_count`, Newest is
  `created_at`. For you ranks by shared tags, then readers' saves. Cards show exact save counts as
  drawn (public collections' totals; whose save it is is fixed when saved).
- Decision (Q13): a collection's own Export dates its file name, in the person's time zone, as every
  other download does.
- Decision (Q14): one design-audit pass at slice 7's finish-work over every screen from slices 1 to 7,
  at 1440 and 390, light and dark; P0 and P1 fixed before the complete version is pushed, the rest to
  the tech-debt tracker.
- Decision (Q15): "Your export is ready" and "Your data is ready to download" are one plain email each
  in the existing layout: what was prepared, Download (opens signed in), "Works until <date>, only for
  you", and a line saying it can be ignored if the person didn't ask. Paul reviews the wording at the
  step that adds them.
- Decision: slice 7 has its own ExecPlan (this file) rather than a section of the slice plan.
  Rationale: four journeys, two new models and a rebuilt one; too big to read as one section.
  Date/Author: 2026-12-23 / Paul and the session.
- Decision (step 3): two export requests. `POST exports` is one collection as a document (PDF, Word,
  Markdown) for its keepers, read-only, outside the lock; `expand`, several IDs and their zip go (the
  board's popup has only Format). `POST exports/hub` is Manage's: the current hub's collections for
  its owner and managers (all, or chosen IDs, every one in the hub), as xlsx, bookmarks, Markdown or
  CSV, with one level of references if asked; at most 1,000 links (references included) download at
  once, a bigger one is a prepared job (202). Only hub exports are audited (`collections.export`),
  as the board audits only Manage's.
  Rationale: one widened request would mix a reader's document with a hub's bulk copy and their rules.
- Decision (step 3): the date in a file's name is in the person's time-zone setting; with Automatic,
  the form sends the browser's zone (validated as Settings does), and without a script it is UTC. A
  prepared file's name is fixed when it is asked for.
- Decision (step 3): exports leave out sections with no links, as ADR-0076 says (the board's CSV row
  for a section with no links stays, for a section holding only collection references). A CSV cell
  starting `=`, `+`, `-` or `@` is written with a leading `'` so a spreadsheet never runs it; step 5's
  parser strips that one `'`. xlsx cells are inline strings, never formulas.
- Decision (step 3, constants Paul may change with the email wording): one prepared export waits at a
  time per person, at most 10 a day; a job that fails 3 times or passes 50 MB is `failed` (no email);
  a prepared file downloads only while its owner still runs the hub it came from.
- Decision (step 3, after review): `POST exports/hub` and `GET exports` name the hub (`hubId`), the one
  Manage shows, rather than reading the person's current hub, so a tab left open on another hub never
  exports a hub the page didn't show; the role is checked on that hub. The file is read and made outside
  the authority lock; only the audit entry and the job are written under it, with the session and the
  role checked again there. "At once" is 1,000 links and 3,000 rows in all (sections and references
  count). Excel's limits are kept: no sheet called History, no link address over 2,079 characters (that
  one stays as text); a reference opens its collection's sheet when that collection is in the workbook.
- Decision (step 3, Paul chose rendering one collection at a time, 23 December 2026): an export is
  written a batch of collections at a time (up to 5,000 rows and 1,000,000 bytes of text in a batch),
  each batch loaded, written into the file's compressed stream and dropped before the next, so memory
  follows the largest collection, not the export. The request and the worker use the one writer (in
  memory for a download, into its gzip copy for a prepared file, stopped past 50 MB, or past 12 MiB
  stored compressed: text compresses well, so only a workbook or a zip of nearly 300,000 links reaches
  that). Only a single collection beyond a batch is refused (413), a collection's own document
  included. Download your data (step 7) writes with it too.
- Decision (Paul, 23 December 2026): the 5,000-row limit for one collection stays for now (writing a
  collection across batches can lift it later); the export email's wording and the constants stand
  (one prepared export waiting, 10 a day, 3 attempts, 1,000 links at once). A prepared file is not
  re-checked collection by collection at download; it stays like a file already downloaded.
- Decision (step 4, states the board doesn't draw): a prepared export that failed shows the pill
  "Couldn't be made" in Recent exports, and its `/exports/<id>` page says "This export couldn't be
  made" with Export again; one still preparing says "Your export is being prepared". A hub with no
  collections shows "This hub has no collections to export yet." instead of the form. To confirm at
  the design audit.
- Decision (Paul, 23 December 2026): the import model's migration deletes every unfinished import
  draft, production's included when slice 7 is pushed (drafts expire after 30 days; imported links
  are untouched).
- Decision (step 5): steps 5 and 6 land as one commit. The old web import (pages, review, forms,
  presentation) and five browser tests are built on the routes and types step 5 replaces, so step 5
  can't pass verify alone without keeping the old API alive.
- Decision (step 6, states the board doesn't draw): while pages are looked up, What we found and
  Review say "Checking N links: their titles and descriptions come from each page." and refresh; a
  commit or undo running says so ("Adding N links. This page updates when they're in.") and hides the
  step's buttons; one that gave up after three attempts says what to do. Undo import shows only while it can still be undone (the next import ends it). An import that is
  gone says "This import is no longer here". To confirm at the design audit.
- Decision (Paul, 23 December 2026, Q1 against the board): a folder with no match becomes a new collection named
  after it and is ready, so What we found lists it as `“Recipes” → New collection “Recipes”` rather
  than the board's red "No matching collection", a folder's count includes links still being
  checked, and Start's first line reads "Folders go into your collections when their names match;
  the rest become new collections. You can change any of them." The prototype's What we found is
  brought to match at the design audit.
- Decision (step 6): an import fills the hub it names, one its person runs (Paul, Q-answers), so an
  upload into a deleted hub, or by someone without a hub, is refused and makes no hub; the old
  behaviour (a hubless draft, a fallback hub) and its tests went.
- Decision (step 7, what the board leaves open): the email's Download for a copy of the person's
  data opens Settings › Account, whose row downloads it while it works and offers Prepare once it
  has expired (`/exports/<id>` of a data copy goes there too). A copy that couldn't be made says "We
  couldn't make your last copy. Prepare it again." Its collections are those in hubs the person owns
  and those they made elsewhere that they can still open; a collection, save or comment in one they
  can no longer open keeps only what is theirs, without its title. The audit log is their own content
  and sign-in events, never the team's records. Times are UTC; handles in the CSVs go without "@",
  which a spreadsheet would take for a formula. A collection with no links keeps a row of its own in
  every CSV export (Import skips such a row). A collection of more than 5,000 rows fails the copy, as
  it fails a hub export (the accepted limit). To confirm at the design audit.
- Open (step 4, for Paul): the board's audit entry for an export names its format, collections and
  delivery, but `recordAudit` holds only bounded effect states, never free text; the export is
  audited without those facts until he decides whether the audit takes them. The same holds for
  `import.complete` and `import.undo` (the board's file, where links went, what was made).

## Outcomes & Retrospective

Slice 7 is built: Discover with search, For you and readers' saves; Manage › Tools › Import (one
review, Import and Undo as jobs) and Export (four formats, prepared past 1,000 links); a
collection's own document export; Download your data. Its lasting design is in
`docs/design-docs/bulk-import.md` and `exports.md`, its decisions in ADR-0084 and ADR-0074.
What it taught: an undo that keeps part of what it made must keep it recorded (the e2e now imports
again after Undo); a screen tour that measures overflow on every route at 390 found a P1 the
per-feature browser tests passed; a tour through the real stack must reset its own rate limits.

## Context And Orientation

Paths are under `apps/api/src/` (API, NestJS) and `apps/web/src/` (web, Next.js) unless said.

- **The board** is the locked prototype `prototypes/ntumie-redesign/h-document/` (git-ignored, served
  with the prototype skill): `discover.js` (Discover), `transfer.js` (Import and Export, Download your
  data's zip), `settings.js` (Settings › Account › Your data, Delete hub's Export link), `manage.js`
  (the Tools group). Its `AMENDMENTS.md` entries "Discover, YouTube's layout", "Import in steps" to
  "Cancel beside Import" and the Export entries of 6 December 2026 are the latest word.
- **Search** is in PostgreSQL (ADR-0074): `modules/search/` (`search.service.ts`, `search-query.ts`),
  routes `GET /api/v1/discover/search` and `GET /api/v1/hubs/:hubId/search`. Search words stay in the
  query string (`/discover?q=`), never the path: analytics keeps paths (`lib/analytics-privacy.ts`
  keeps only `tab`, `tag` and `helpful` from a query).
- **Discover's feed** is `collections/discover.controller.ts` and `collections.service.ts`
  (`discover*`, `toListings`); the web page is `app/discover/page.tsx` with
  `components/discover-search.tsx`, `collection-card.tsx`, `hub-card.tsx`, and the bar `bar.tsx`.
- **Readers' saves** are `collection_saves` rows with `by_keeper = false`
  (`modules/analytics/reading-counts.ts`, `readerSave`, `readerSaves`).
- **Imports** are `modules/imports/` (drafts, folders, rows, a worker job, `notifyReadyDrafts`), the
  parser `import-parser.ts`, the web under `app/manage/import-export/`, `components/import-review.tsx`,
  `lib/import-forms.ts`; the design is `docs/design-docs/bulk-import.md`, the decision ADR-0012.
- **Exports** are `modules/exports/` (`POST /api/v1/exports`, synchronous, Markdown/PDF/Word, a zip
  through `fflate`), the reader's `components/export-collection.tsx`; design `docs/design-docs/exports.md`.
- **The worker** (`email/worker.ts`) runs the outbox and jobs; the maintenance tick purges old rows.
- **Download your data** is a fake door (`FakeDoor feature="data_download"` in
  `app/settings/account/page.tsx`).

## Plan Of Work

Each step deletes what it replaces and ends with `bun run verify` and a commit; the browser suite
(`bun tooling/verify-browser.ts`) runs at steps 2, 4 and 6.

0. **The board amended** (prototype skill, `amend`): Q3's one line on Done and no read setting; Q7's
   candidates (the current hub's collections only); Q11's "See all hubs". Logged in `AMENDMENTS.md`.
1. **Discover API.**
   - `discover/hubs?order=subscribers|newest` (subscribers: `subscriber_count`, then public
     collections; newest: `created_at`), replacing `order=popular`.
   - The overview leaves out the viewer's own hubs (optional auth) and returns 3 newest, by
     `published_at`.
   - `GET discover?tag&order=popular|newest`.
   - For you, in the overview (signed in): public collections not saved, outside the viewer's hubs,
     sharing a tag with their saves; ranked by shared tags, then readers' saves; 3, each with the save
     that led to it.
   - Listings tell a signed-in viewer which they saved and which are theirs (`viewer`), for Save,
     Saved and Yours on cards.
   - Discover's feed moves out of `collections.service.ts` into `discover.service.ts`.
   - Popular this month and listings' `saveCount` count readers' saves only.
   - Search matches link titles (`link_metadata.title` or the resource's title override) and returns
     `why` (title, tag, description or link, with the matched text); hubs capped at 3 with a total, so
     "See all hubs" can show; `limit` for suggestions.
   - No migration.
2. **Discover screens.**
   - The bar's search on `/discover` (`/` focuses; on phones it fills the bar), a combobox of
     suggestions (3 hubs, 5 collections with why, "See all results"), plain GET submit without a script.
   - The visible band and h1 go (an h1 for screen readers only); the topic row (All, Hubs, 12 tags, ‹ ›)
     with the Order select as GET forms.
   - For you, the 4-hub row without the viewer's own hubs, 3 newest; tag pages with their Order.
   - Collection cards: "N links · N saves · Updated X", the hub, and Save/Saved or "Yours" (signed out
     through `PendingAction`, as the reader's Save).
   - Results: "N hubs for “q”" (3, See all hubs), "N collections for “q”", the empty card with 6 tags.
   - Hub search's empty state gains Search Discover.
   - Removes: `discover-tabs`; the band, its h1, lead and tag row; `TagFilter`; "Best match"; "No
     collections for"; `SearchBox` as a band form; `discover/hubs?order=popular` and "Most saved this
     month"; `scope=hubs` and "Show more hubs"; "sections · resources" on Discover cards.
3. **Export API and prepared files.**
   - Renderers: xlsx (OOXML through `fflate`: an Overview sheet, a sheet per collection, sections
     bold), bookmarks HTML (`<DD>` descriptions, `TAGS`, `NOTE`), CSV (the 8 columns, shared with
     Import's template and Download your data); Markdown links files within one zip.
   - `refs`: referenced collections the person can read, one level, as their own files or sheets;
     replaces `expand` for bulk export.
   - Dated names in the person's time zone, a collection's own Export included (Q13).
   - Scope: the current hub's collections for its owner and managers, no ID cap; the reader's single
     collection Export stays.
   - Migration `export_jobs` (owner, hub, kind `export|data`, what, format, state, file `bytea`
     compressed, size, made, expires); a worker job; the outbox email (Q15); `GET exports` (7 days),
     `GET exports/:id/file` (its owner, signed in, unexpired); the purge on the maintenance tick.
   - Audit `collections.export`.
4. **Manage › Tools › Export.**
   - The Tools group in Manage's side list (Import, Export), `manage-sections.ts`.
   - `/manage/export` as drawn: What to export, Format, Export N collections, Include N referenced
     collections, Recent exports; without a script the chooser is a checkbox list.
   - `/exports/<id>`: the download, or "This export has expired" with Export again.
   - Delete hub's "Export first to keep a copy." link.
5. **Import model.**
   - Migration (reviewed): rows gain the file's title, note, source section, the chosen collection and
     section (or a new name), left out, use-the-file's-title; drafts gain a stage and the descriptions;
     what the commit made (resources, sections, collections) for Undo; folder `mode`, `referenceId`,
     `visibility` and `jobState` reshaped or dropped. Local drafts may be dropped; production drafts
     only with Paul's go at the time.
   - Parser: the 8-column CSV by name; HTML with descriptions, `TAGS`, `NOTE` and the file's title;
     two levels; TXT removed.
   - Matching (Q1), candidates (Q7), duplicates (a URL already in a candidate collection needs
     attention), read setting of new collections (Q3).
   - Routes: `POST imports`, `GET imports/current`, `GET imports/:id`, `GET imports/:id/rows`,
     `POST imports/:id/rows` (collection, section, retry, file title, leave out, restore),
     `POST imports/:id/review`, `POST imports/:id/commit` (worker, in batches), `POST imports/:id/undo`,
     `DELETE imports/:id`; each carries `version`.
   - Audit `import.complete` and `import.undo` replace `items.imported`; notices `import_ready` opens
     the waiting import, `import_done` opens `/manage/import`.
   - Kept: hub binding, 5,000 links and 10 MB, 30-day expiry, the lookup budget, 3 open imports.
6. **Import screens.**
   - `/manage/import` (Start: the waiting notice, sources, the drop area) and `/manage/import/<id>`
     (What we found, Review with the selection bar, Done with Undo and "Adding N links…" while the
     worker runs), as drawn; plain forms without a script.
   - Overview's waiting line and the notices' links.
   - Removes: `app/manage/import-export/` (the page, `[id]`, `?tab=review`), the row pages
     `[id]/rows/[rowId]`, `/forms/import-publication`, `lib/import-forms.ts`'s per-collection, row-edit
     and publication branches, `import-review.tsx` as it is, `import-refresh.tsx` if Done replaces it,
     the Import group and `import-review` key, the `import-export` entries in `lib/http.ts`, the removed
     routes (`imports/:id/rows/:rowId`, `imports/:id/collections/:collectionId[/commit]`,
     `imports/:id/destination`, `revalidate`, `drop-failed`), the TXT source kind, the 4-header CSV
     rule, nested folders as referenced collections.
7. **Download your data.**
   - Settings › Account › Your data: Prepare, Preparing, Ready until X with Download and Prepare a new
     one.
   - The zip `ntumie-data-<username>-<date>.zip`: `collections.csv`, `comments.csv`, `saved.csv`,
     `subscriptions.csv`, `account.json`, `audit-log.csv`, `README.txt` (Q10), on `export_jobs` kind
     `data`; its email (Q15).
   - Removes: `FakeDoor feature="data_download"`, `"data_download"` in `interestFeatures`, the
     `soon-data_download` notice.
8. **Docs and close-out.**
   - An ADR replacing ADR-0012 (imports match collections, one review, Undo); ADR-0074 amended (link
     titles); `bulk-import.md`, `exports.md`, `manage-workspace.md`, `web-product-experience.md`,
     `hub-home-and-following.md`, PRODUCT (§1.2, §1.6, §1.10, Download your data, exports stored 7
     days), RELIABILITY (jobs, purge, Undo), SECURITY (owner-only files), the privacy page, Help and the
     guides, the tech-debt tracker (the stale `search` entry removed), CHANGELOG.
   - finish-work with the design audit over slices 1 to 7 (Q14); merge ff-only into `main`; the
     complete version waits for Paul's word.

## Concrete Steps

From the repository root:

    bun run infra:up                       # PostgreSQL for tests
    bun run check                          # Biome autofix
    (set -o pipefail; bun run verify)      # the gate, after each step
    cd apps/api && bun ../../tooling/verify-api-tests.ts e2e test/<file>.e2e.spec.ts
    bun tooling/verify-browser.ts --test-name-pattern '<name>'   # steps 2, 4, 6 (the full suite too)

Migrations: `cd apps/api && bunx prisma migrate dev --create-only --name <name>`, reviewed by hand
(`docs/runbooks/migrations.md`), then a drift check against a fresh database.

## Validation And Acceptance

- Discover: typing "comp" in the bar's search shows suggestions with why each matched; Enter opens
  `/discover?q=comp`; a collection whose only match is a link title is found and says "Has <title>".
  Hubs order by subscribers; your own hubs are not suggested to you. Save on a card saves.
- Import: a Chrome bookmarks file with folders "Seeds" and "Tools/Hand tools" shows What we found with
  "Seeds" → an existing "Seed starting indoors" and "Tools" as a new collection with section "Hand
  tools"; Review lets a row change collection; Import adds the links; Done lists them; Undo removes
  exactly them and the new, now empty, collection.
- Export: All your collections as Excel downloads `ntumie-collections-<date>.xlsx`; a bigger export
  says it is being prepared, an email arrives, Recent exports lists it; its link refuses anyone else
  and expires after 7 days.
- Download your data: Prepare, the email, the zip's seven files; one ready file at a time.
- API e2e tests for each route and rule above; browser tests for each journey; `bun run verify` green.

## Idempotence And Recovery

- Each step is a commit on `slice-7`; a failed step is redone from its commit.
- Migrations are additive or reviewed reshapes; local data is disposable, production drafts are dropped
  only with Paul's go at the time.
- Jobs (export, data, import commit, undo) are idempotent by their row's state and `version`; a worker
  restart resumes from the state stored.

## Artifacts And Notes

- The gap map `ref/slice-7-gap-map.md` (disposable) holds the board-by-screen comparison; this plan
  holds everything that must outlast it.

## Interfaces And Dependencies

- Clients never import Prisma or API internals; new wire types live in `packages/types`.
- Search words never enter a path or an analytics event.
- `fflate` (already a dependency) writes zips and xlsx; no new dependency is planned.
- The outbox (`email/`) sends the two new emails; the policy service authorises every collection an
  export or a data download includes.
