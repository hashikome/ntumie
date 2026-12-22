# ADR-0083: Reading counts are first-party daily totals, never who

**Status:** accepted 22 December 2026, saves rule settled 23 December 2026 (the owner's answers to
slice 6's questions); built in slice 6 of the redesign
([build plan](../exec-plans/active/build-redesign-in-slices.md)). **Amends:**
[ADR-0070](0070-product-analytics-and-fake-doors.md) (PostHog stays for product analytics; what
owners see of their own collections is Ntumie's own).

## Context

Owners and managers want to know how their hub's collections are read: views, the links opened,
saves and subscribers, and where readers come from. PostHog (ADR-0070) runs only when its token is
set, holds sessions rather than per-collection totals, and sends data abroad; owners' numbers have
to be exact, private and Ntumie's to keep.

## Options considered

- **Read owners' numbers from PostHog.** Nothing to build, but the numbers depend on an optional
  third party and on cookieless sampling, and owners would see another service's model of a reader.
- **Log every view and click** with its time and reader. Flexible, but it keeps who read what.
- **Daily totals in PostgreSQL, counted from beacons (chosen).**

## Decision

- A **view** is one beacon from a collection page shown to a reader, counted by day (UTC) and source
  category: discover, search, hub, shared, other (`collection_daily_views`); the referrer itself is
  never kept. A **click** is one opened external link (`resource_daily_clicks`); the link stays
  direct and the click is sent as the reader leaves. Each beacon carries a random event id kept two
  days (`reading_events`), so a retry counts once. No reader, address, browser or link key is kept.
- The policy decides what counts: a reader who may read the collection, including by link key; not
  the hub's own people or the collection's contributors. **Saves** are readers' saves, from
  `collection_saves`, leaving out saves made by someone who kept the collection then (a hub role
  or a direct contributor; `collection_saves.by_keeper`, fixed when saved). Deciding it at save
  time matters: a role the owner gives or takes later would otherwise move an exact count and
  reveal whether that person saved. Subscribers come from `hub_daily_subscribers`.
- Owners and managers read them through `GET /api/v1/hubs/:hubId/analytics`, for 7, 28 or 90 days
  with the period before. Views, clicks and subscribers are exact. A count of saves from 1 to 4 reads
  "fewer than 5" (the API's `few`) wherever it is shown, and a change involving one is not shown.
  This is what the pages show, not a guarantee: a day's few saves can be worked back from a total.
- Daily rows are kept 180 days by the maintenance tick.

## Consequences

- Owners' numbers work with PostHog off; PostHog remains for trends across the product.
- Counting adds a write per view and click; the daily row is one upsert, and the request budget
  bounds how fast one client can add to a count. Counts are a guide, not an audit: a determined
  client can still inflate them within its budget.
- A new source or measure is a new category or table, decided here first; keeping anything that
  identifies a reader is a new decision with the privacy notice first.
