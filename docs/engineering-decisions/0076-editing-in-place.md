# ADR-0076: Editing in place, with editable section titles and sections that may be empty

**Status:** accepted

**Date:** 2026-12-14

**Replaces:** ADR-0027 (section context and inline item details). **Amends:** [ADR-0007](0007-resolved-titles-read-only-items.md)
(a heading's text is editable) and [ADR-0047](0047-owner-scoped-collection-references.md) (no heading
cleanup).

## Context

Collections were changed on separate pages: `/edit` for the title, description and comments switch,
`/sections` for headings, `/reorder` for order. ADR-0027 required every section to hold at least one
link, so a section could only be made by wrapping links that were already there, and heading text was
fixed once saved. The locked redesign prototype edits the collection in the reader itself (Editing, a
third mode beside Compact and Detailed): every line edits as its kind, `/` adds the kinds that fit, a
new section starts empty and is named in place, a handle moves or removes a line, and every change
saves on its own. The owner chose, on 13 December 2026, that a section may be empty and that readers
don't see it until it holds a link, and that Editing needs JavaScript.

## Options considered

- Keep the separate pages and the nonempty rule, adding in-place editing on top.
- Edit in place; sections may be empty, hidden from readers until they hold a link; heading text
  editable (chosen).
- Edit in place but keep sections nonempty, so a new section needs a link at once.

## Decision

The collection stays a flat ordered list of items; a heading starts a section that holds every
following link or reference until the next heading. In Editing:

- A heading's text is editable (`PATCH` with `title`, headings only), like its description (plain
  text, 500 characters, trimmed; empty clears it). A link's address and resolved title and a
  reference's target stay fixed (ADR-0007).
- A section may be empty. The API creates a heading before a given item (immutable ID and expected
  version) or, without one, at the end; no write is refused for leaving a section empty. Readers,
  the outline and the side list show a section only once it holds a link; Editing and Save a link's
  destinations show every section. Removing a heading keeps its items, which join the section above.
- Moving a section carries its items; a link moved off a section's end joins the next or previous
  one. Moves are resolved against the current order in the backend and advance the versions of the
  rows they shift, so the editor reads the list again after every change of order.
- A link can be added at any place: the API makes room at the position it is given.
- Contributors change the collection's title and description; its read setting, its people and
  deleting it stay the owner's.
- Edits and moves are version-checked (removing a line takes no version); a stale one is refused
  and the editor reloads the list and says so. Editing needs JavaScript: without it the mode menu offers Compact and Detailed.

Deleting a collection removes references to it in the owner's other collections and keeps their
headings, even when that leaves a section empty.

## Rationale

- One place to read and change a collection: what you see is what you edit.
- Empty sections let a section be planned before its links exist, the way the prototype adds one.
- Hiding them from readers keeps a reader from meeting a heading with nothing under it.
- A heading is the curator's own words, unlike a link's title, which describes someone else's page.

## Constraints to preserve

- Heading titles and descriptions are the only item text people type; link titles never are.
- An empty section is never shown outside Editing and Save a link.
- Moves and section creation shift positions atomically under the unique (collection, position) rule.

## Links

- [Collections and resources](../design-docs/collections-and-resources.md)
- [PRODUCT.md](../../PRODUCT.md)
