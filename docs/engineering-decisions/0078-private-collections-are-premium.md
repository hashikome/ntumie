# ADR-0078: Private collections are premium

**Status:** accepted; amended 14 December 2026 by [ADR-0079](0079-hubs-run-by-owners-managers-and-editors.md):
the plan that counts is the hub owner's, whoever in the hub chooses Private ("the owner pays")

**Date:** 2026-12-14

**Amends:** [ADR-0075](0075-three-read-settings-and-derived-link-keys.md) (its free private allowance of
3 people).

## Context

ADR-0075 made a private collection ("Only people with access") free for up to 3 people, the owner
included, with an Upgrade fake door past that. The owner set the paid line differently on 14 December
2026: there is no limit to how many public collections someone makes, and private collections are a
premium feature with no free minimum. Link-only collections ("Anyone with the link") stay free. No plans
are sold yet.

## Options considered

- A free allowance per private collection (3 people), paid beyond it (ADR-0075).
- A free allowance of a number of private collections, paid beyond it.
- Private is premium with no free allowance; public and link-only free and unlimited (chosen).

## Decision

- An account has a plan, `free` or `premium` (`users.plan`). A collection can be private only in a
  hub whose owner is premium, whoever in the hub chooses it (ADR-0079); in a free owner's hub the choice
  of Private is refused by the API (`premium_required`) and offered in the interface as the Upgrade
  fake door, which records the interest. A remembered default of private falls back to Public there.
- A private collection in a free owner's hub (the plan ended, never began, or the hub was transferred
  to a free owner) stays private and becomes read-only: the people already added keep reading it;
  nobody edits its content or adds people (`collection_read_only`); those who run its hub may still
  delete it, remove people, change their roles, or make it public or link-only, which unlocks it.
  Nothing is ever made public or deleted for them.
- Premium private collections have no people limit for now; any limits per paid tier are decided with
  subscriptions. The 3-person cap and `private_people_limit` are removed.
- The Ntumie team's moderation is a hold, not a change of read setting, and works whatever the plan
  (the team's "Set to Only people with access" was removed in slice 5,
  [ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)).

## Rationale

- The paid line is restricting who can read, which is what private collaboration needs; being unlisted
  costs nothing to offer and stays free.
- Read-only rather than opened or deleted keeps the owner's data and their readers' access safe when a
  plan ends or never began.

## Constraints to preserve

- The plan check is the API's, in the policy service; the interface only explains it.
- No path opens a private collection wider, or deletes one, because of its owner's plan.

## Links

- [Monetization](../design-docs/monetization.md)
- [Tenancy and access](../design-docs/tenancy-and-access.md)
- [Paid services backlog](../backlog/curation-and-paid-services.md)
