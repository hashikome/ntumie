# ADR-0024: One audit log for every domain

**Status:** accepted; widened 2026-12-14 for hubs run by owners, managers and editors (ADR-0079,
decision Q7 of the slice 3 plan)  
**Date:** 2026-10-09

## Context

Separate content, operator and authentication audit models made one product's
history look like independent logs. The product owner explicitly requested one
AuditLog model, not merely a combined screen.

## Decision

`AuditLog` (`audit_logs`) is the only audit evidence model. Content, operation and
authentication writers use it inside their existing transactions. Category is an
event attribute for authorization and retention, not a separate model or UI tab.
The migration copies all original IDs, timestamps, state evidence and operation
replay fields before removing the three former tables; it never invents effects.
Unique replay keys, actor constraints and bounded content effects remain enforced.

`GET /api/v1/manage/audit` supplies one chronological, filtered, cursor-paginated
timeline, scoped to the reader's current hub with their role in it checked on every
read. Those who run the hub (its owner and managers) see every content event in it, by
anyone; an editor sees only their own events in it. Everyone sees their own sign-in and
security (authentication) records, never another person's. The Ntumie team additionally
sees the team's events by role, and the admin the team's sign-ins; anyone sees the team's
actions on what is theirs as "The Ntumie team"
([ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)). A team role grants no
access to foreign private hub history. A content event of the current hub carries the
title of its collection while that collection is still in the hub (its readers can open
it), and search matches that title; no other event's title is read, so search cannot
reveal one. Each event also names its kind (Sign-ins, Security, Access, Collections,
Hub, Import, and the team's Accounts, Holds and Team), which the Kind filter narrows by. Authorization
and filters run before pagination, so a foreign hub filter returns nothing
unauthorized; cursor timestamps preserve PostgreSQL microsecond precision. There is
no other audit route and no UI context switch: every client uses `/manage/audit` and
the one AuditLogEntry projection. Collection activity is a separate authorized
projection for attribution, not a second audit store. Which events a request sees
by default is [ADR-0072](0072-audit-log-leaves-reads-out.md)'s.

Retention stays 90 days for authentication, 2 years (730 days) for operations (widened from 365
days by the owner's decision of 17 December 2026, built in slice 5), and durable
for content attribution. Collection history reads only content-category records.
Targets remain immutable IDs without cascading foreign keys, so evidence survives
deletion. Request/replay fields are not returned by the timeline API.

## What it replaced

Separate audit storage for the service's operators (an early operator-authority record, since replaced by [ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)) and the Audit context split (ADR-0014, since replaced by ADR-0079), and briefly the
`/me/audit` and `/operations/audit` compatibility routes, which risked divergent filtering
and cursor precision. Their permission boundaries stand. ADR-0015's attribution source is
the content events here; ADR-0021's bounded evidence is unchanged.

## Consequences

One model and one screen serve all current writers. New audited domains extend
the event contract rather than adding an audit table. Search, ordering and ID
copying work consistently across event categories.
