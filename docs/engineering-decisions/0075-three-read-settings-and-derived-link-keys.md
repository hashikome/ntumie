# ADR-0075: Three read settings and derived link keys

**Status:** accepted; the free private allowance is replaced by [ADR-0078](0078-private-collections-are-premium.md) (private is premium)

**Date:** 2026-12-13

## Context

A collection was readable through three independent switches: `published`, link sharing (a hashed,
show-once token in `?s=`) and direct shares, with signed-in people who opened a link remembered as
link shares. The locked redesign prototype has one setting with three values, chosen when a collection
starts and changed from Share. It shows a link-only collection's full address to anyone who may read
it, every time, and Undo after a change restores the same link. A show-once hashed token can do neither.
Paul accepted the prototype's model on 13 December 2026 ("proceed as recommended").

## Decision

- **One setting, three values:** `collections.visibility` is `public` (anyone can find and read it, on
  Discover and the hub), `link` (anyone with its address `/c/<id>?k=<key>`; never listed) or `private`
  (only the owner and people added). Labels: Public, Anyone with the link, Only people with access.
  The setting is changed with `PATCH /collections/:id {visibility, version}` and audited as
  `collection.visibility_changed` with the before and after values.
- **Access** resolves owner → direct share → a valid key while the setting is `link` → `public`, in the
  one policy service. Opening a link never creates a share: Shared with me lists only people added.
  A link reader who wasn't added reads and saves but doesn't comment. A held collection can be made
  private, never opened wider.
- **The link key is derived, not stored:** `base64url(HMAC-SHA256(server secret,
  "collection-link-key:v1" ∥ id ∥ link_nonce))`, its first 22 characters (132 bits). The nonce is random
  per collection. Reset link (`POST /collections/:id/link/reset`, audited `link.reset`) makes a new nonce
  and the old link stops working at once; changing the setting keeps the nonce, so Undo restores the same
  link. A presented key is compared in constant time and only while the setting is `link`. The API
  returns the key only to callers who may read a link-only collection.
- **A private collection is free for up to 3 people, the owner included**; more is a paid plan (the
  prototype's Upgrade fake door). There is no limit on how many private collections a person keeps; the
  free private allowance is gone. Making a collection with more people private is refused
  (`private_people_limit`) until people are removed.
- **The hub counts public collections** (`hubs.public_collection_count`, kept by the
  `collections_hub_counts` trigger); a hub opens for visitors with or without one (ADR-0079). Visitors' search
  indexes cover `visibility = 'public'` only.

## Options considered

1. **Store the key encrypted beside its hash** (re-displayable, verified by hash). Rejected: two secrets
   to keep in step, and a stored ciphertext beside the data it protects.
2. **Derive the key** (chosen): nothing re-displayable is stored, a database copy alone yields no key,
   and Reset is one column. Trade-off: rotating the server secret (`BETTER_AUTH_SECRET`) retires every
   link-only address at once; that is accepted and is the documented way to revoke them all.
3. **Keep the hashed show-once token.** Rejected: the prototype shows the link again and restores it on
   Undo.

## Consequences

- Old `?s=` addresses stop working; the migration (`20261213180000_three_read_settings`) maps published →
  public, link sharing on → link (with a new nonce), the rest → private, and deletes remembered link
  shares. `users.new_collection_published` becomes `new_collection_visibility`; import folders take a
  visibility.
- The key leaves the page only where the person sends it: analytics and the edge cache keep allowlisted
  query parameters only (`k` is never one), and the referrer policy is `strict-origin`.
- Replaces ADR-0028's free private allowance and owner-only private collections, and ADR-0025's "explicit
  private access URLs retain their collection token" (both amended to point here).
