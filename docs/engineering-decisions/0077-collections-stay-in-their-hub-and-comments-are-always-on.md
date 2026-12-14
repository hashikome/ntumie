# ADR-0077: Collections stay in their hub, and comments are always on

**Status:** accepted; widened 14 December 2026 by [ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md):
a hub's ownership may be transferred to one of its managers; collections still never move

**Date:** 2026-12-14

**Amends:** ADR-0018 and ADR-0069 (both since replaced by ADR-0079),
[ADR-0053](0053-id-only-collection-addresses.md) and
[ADR-0047](0047-owner-scoped-collection-references.md) (no collection transfer);
[ADR-0003](0003-backend-owns-the-rules.md)'s example field.

## Context

A collection could be transferred to one of its contributors' hubs (`POST collections/:id/transfer`),
reachable only from the `/c/<id>/actions` page, and its owner could turn comments off from the `/edit`
page. The locked redesign prototype edits a collection in the reader and keeps the owner's actions in
its toolbar (Manage access, Delete collection, Export); it has no per-collection transfer and no
comments switch. Its Manage › People transfers a whole hub's ownership to a manager, which
[ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md) decides. The owner approved slice 2's removals in the build plan.

## Options considered

- Keep both, moved into the toolbar's popups.
- Remove both: a collection stays in the hub it was made in, and every collection takes comments
  (chosen).

## Decision

- A collection is never moved to another hub on its own. It stays in the hub where it was made, its
  address (`/c/<id>`) unchanged; people collaborate on it through its hub's roles and Manage access.
  A whole hub, with every collection in it, may pass to one of its managers (ADR-0079); that moves no
  collection between hubs.
- Every collection takes comments from those who may comment (people added; not link readers); a
  held collection takes none. There is no per-collection switch (`collections.comments_enabled` and
  the `comments_disabled` answer are removed).
- Past audit rows of collection transfers stay readable; nothing writes new ones.

## Rationale

- One owner per collection for its life keeps attribution and references (same owner only) simple.
- Discussion is part of what a collection is in the redesign; moderation (pin, mark the answer,
  delete, report, hold) covers what the switch was for.

## Constraints to preserve

- No route moves a collection between hubs.
- Comment permission follows access alone, plus holds.

## Links

- [Tenancy and access](../design-docs/tenancy-and-access.md)
- [Discussion](../design-docs/discussion.md)
- [ADR-0076](0076-editing-in-place.md)
