# ADR-0013: Permission roles are stable; display labels are chosen per surface

**Status:** accepted; the collection-role rename to `viewer` / `contributor`
is recorded in
[PRODUCT.md](../../PRODUCT.md#5-delivery), implemented on 2026-10-09; collections are not transferred ([ADR-0077](0077-collections-stay-in-their-hub-and-comments-are-always-on.md));
hub roles added 14 December 2026 ([ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md)).
**Date:** 2026-10-08

## Context

The discussion labelled the owner's replies "Curator" and editors' replies
"Editor", and renaming the `editor` role to "Curator" was proposed. A role name
is used in the API, the database, policy code, tests and every client; a label
is what a person reads in one place, and the best word differs by place.

## Options considered

- Rename the permission role whenever the wording changes.
- Keep permission roles as stable identifiers and choose display labels per
  surface.

## Decision

Permission roles are stable identifiers that describe capability, in three
separate scopes: per hub (`owner`, `manager`, `editor`), per collection (`viewer`,
`contributor`) and site-wide service management (`operator`, `admin`). They are not renamed for wording;
each surface chooses the label that serves its reader. Role scopes and current
labels: [tenancy-and-access.md](../design-docs/tenancy-and-access.md#roles-and-labels).

## Rationale

- Contracts and stored data stay stable; wording can improve freely.
- Precise identifiers keep authorization readable; plain labels keep the
  interface readable. A job title as a permission would be vague (can a
  "curator" publish or share? no).
- Mirrors ADR-0002: stable identity underneath, human-facing values on top.

## Constraints to preserve

- Changing a label is a client change (and a changelog entry), never an API or
  schema rename.
- Labels never imply a capability the role doesn't have; the API remains the
  authority on what each role may do.
- A new role is a new identifier, an engineering decision, and a policy change.
- The collection's **creator** is a record, not a role: set once, used for
  attribution, and consulted for access only where ADR-0079 lets an editor delete
  the collections they made.

## Links

- [tenancy-and-access.md](../design-docs/tenancy-and-access.md)
- [ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md) (hub roles: owner, manager, editor), [ADR-0002](0002-immutable-identities.md)

## Implementation amendment — 2026-10-09

The explicitly accepted collection-role rename now uses `viewer` / `contributor`
throughout grants, comments and bounded audit states. An additive migration
preserves existing grants and evidence; old API identifiers are rejected under
ADR-0006. This applies the accepted product vocabulary without changing any
capability or the rule that future display-only wording changes do not rename roles.
