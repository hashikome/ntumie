# Exports

Status: one collection's Export is built in the reader; exporting several from Manage is planned.

## Rendering and authorization

Export one or more collections as Markdown, PDF, or Word — synchronously.
`POST /exports { format, collectionIds[], expand? }` authorizes every id up
front, for its owner or a contributor (a reader gets 403, someone who can't read it 404), and
responds with the file itself (a zip when several collections are selected, one document per
collection). A file is named after its collection's title (`starting-a-kitchen-garden.pdf`); a
title with no letters or digits, or one repeated in the same zip, takes the collection's ID, so
archive entries never overwrite each other. By default (`expand: false`), references
stay immutable `/c/<id>` hyperlinks using the configured web origin. The title
is H1 with its description below, and ordered heading resources become H2 with their
descriptions; a section that holds no link is left out, as readers never see it (ADR-0076). Each
link is a list item with its page's stored description after a dash and the curator's note under
it (`- [Title](url) — what the page is about`, then `Note: …`).
Explicit `expand: true` includes readable referenced collections as H2 sections;
headings inside them become H3. Their references, and self references, stay links.
Every destination is individually authorized without propagating source tokens.
Unreadable or deleted targets produce a generic unavailable notice, not private
metadata or silent omission. External links remain hyperlinks without fetched content.

Root collection authorization is batched. Within each exported document, target
resolution and authorization are batched per reference level; expansion loads
the permitted target items together. The second level is rendered as links only.
This bounds query counts independently of the number of references while keeping
the same ownership, visibility, ordering and one-level expansion rules.

All three renderers are programmatic (markdown string-building, `pdfkit`,
`docx`), so no format uses a job queue, no artifacts are stored server-side, and there is nothing to retain or
clean up. BullMQ/Redis dispatch email delivery from the PostgreSQL outbox to a
separate worker; exports do not use that queue.

## In the reader

The keeper's toolbar (owner and contributors, a read-only private collection included) has **Export**: a popup asking for PDF (the
default), Word or Markdown, each with what it is for. It is a plain form posted to
`/forms/collection-export`, whose handler passes the API's file straight through as a download,
so it works without JavaScript; a failure returns to the collection with a notice. Exporting
several collections at once is planned for Manage.
