# ADR-0084: Imports match a hub's collections, are reviewed once, and can be undone

**Status:** accepted 23 December 2026 (the owner's answers to slice 7's questions, Q1 to Q8); built
in slice 7 of the redesign ([build plan](../exec-plans/active/build-redesign-in-slices.md)).
**Replaces:** ADR-0012 (bulk import through reviewed drafts). Read settings follow
[ADR-0075](0075-three-read-settings-and-derived-link-keys.md), private collections
[ADR-0028](0028-free-public-curation-paid-private-sharing.md), hubs
[ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md). Journey, statuses and limits are the
[bulk import design](../design-docs/bulk-import.md)'s.

## Context

People bring years of bookmarks, mostly into a hub that already has collections. The previous
import never matched them: every folder became a new collection, nested folders became collections
joined by references, each collection was reviewed and committed on its own, and nothing could be
taken back. The redesign's board (Manage › Tools › Import) draws one flow instead: Start, What we
found, Review, Done, with Undo. Export now writes bookmarks and a CSV that should import back.

## Options considered

- **Keep reviewed drafts per collection (ADR-0012).** Proven, but a 40-folder file means 40 reviews,
  an existing "Seed starting indoors" is never found for a "Seeds" folder, and a mistake is cleaned up
  link by link.
- **Import straight into matched collections, no review.** Fast, but a loose match would put links
  where nobody chose, with no chance to see it first.
- **Match, review once, import in the background, undo while Done can be reached (chosen).**

## Decision

- **Where.** An import fills the hub it names, for those who run it (owner and managers); editors and
  contributors have none. Its collections are the hub's that the person can still write into.
  Someone without a hub, or naming a deleted one, is refused: nothing is made.
- **Matching.** A folder goes into the collection titled exactly as it is, else the one every word of
  the folder starts a word of (plurals allowed), else a new collection named after the folder. Two
  levels: a folder is a collection, its subfolder a section, deeper folders fold into their section
  and are named. Browser wrappers are stripped.
- **Files.** Browser bookmarks, and Export's CSV (eight columns, matched by name, only `url`
  required, tags by `;` or `|`, the formula guard undone). Text files aren't read. Up to 5,000 rows a
  file, empty sections included.
- **One review.** Every link is Ready or Needs attention, with its reason; six actions on a
  selection: change collection, change section, Retry, Use the file's title, Leave out, restore.
  Nothing reaches a collection before the person presses Import.
- **Background jobs.** Import and Undo run in the worker in batches of 100 under the authority lock,
  each batch rolled back on failure and tried three times before the job stops with the import as it
  was. Every batch checks again that the account is active, the person still runs the hub and each
  collection can still be written into.
- **Undo.** It removes this import's links still present, by resource ID, edited or not; then the
  sections and collections the import made, only when they are empty and nobody else may have found
  them: never the hub's only collection, one that was announced, or one with a share, an invitation, a
  save, a comment or a reference. It lasts while Done can be reached: until the import expires (30
  days after its last change) or the person starts their next import in that hub.
- **Read settings.** A collection an import makes is "Only people with access" when the hub's owner
  has the plan, "Anyone with the link" otherwise; never listed until the person chooses. No read
  setting is asked during import.
- **Limits.** Up to 3 unfinished imports a person in a hub; page lookups against a daily budget.

## Trade-offs

Matching can pick a collection the person didn't mean; What we found shows every match before Review
and any link can be moved. Undo is bounded by the next import so it never has to reason about two
imports' links in one collection. A collection that grew a share or a save keeps what was added to it
after the import's links go, at the cost of an empty collection the person removes themselves.

## Constraints to preserve

- No import accepts a title the person types; titles come from the page, or the file's when the page
  can't be reached and the person chooses it.
- Nothing reaches a collection before Import; every write goes through the collection policy and the
  authority lock, idempotent per row (a row holds its resource once added).
- An import is private to its person and expires; it holds what the rows need, never page content.
- Undo removes only what this import added and made.

## Links

- [bulk-import.md](../design-docs/bulk-import.md), [exports.md](../design-docs/exports.md)
- [ADR-0007](0007-resolved-titles-read-only-items.md)
