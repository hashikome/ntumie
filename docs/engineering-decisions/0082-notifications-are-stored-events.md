# ADR-0082: Notifications are stored events, drawn when read

**Status:** accepted 19 December 2026 (the owner's answers to slice 6's questions); built in slice 6
of the redesign ([build plan](../exec-plans/active/build-redesign-in-slices.md)).

## Context

Until slice 6, the only notices were the team's service invitations, read straight from the
invitations table. The redesign tells people what concerns them: questions and replies, shares,
new collections from hubs they subscribe to, new subscribers, imports, and what the Ntumie team did
to what is theirs. A notice names collections, hubs and people that can later be renamed, made
private, held, hidden or deleted, and a reader can lose access to them.

## Options considered

- **Derive the inbox from other tables when read** (as the invitations were). Nothing to keep in
  step, but every kind needs its own query, "seen" and muting are hard, and an event that leaves no
  row of its own (a publish, a team action) can't be shown.
- **Store the rendered sentence.** Simple to read, but it freezes names and titles, and keeps
  showing what its reader may no longer see.
- **Store each event's ids, draw the sentence when read (chosen).**

## Decision

- A notice is a row in `notifications`: recipient, kind, actor, hub, collection, comment, report and
  audit ids and a small detail; never text. It is written in the event's own transaction, so the
  event and its notices commit together; recipients are fixed then, and the actor is never told of
  their own act. A collection's first publish reaches all its hub's unmuted subscribers in one
  statement (`collections.published_at` makes it once).
- When read, each row is resolved to what its reader may see now: a notice about something they can
  no longer read drops out; an outcome (a report's, the team's acts) never does, and names "a hub"
  or "a collection" once what it was about is gone. The team acts as "The Ntumie team", its reason
  read from the audit row ([ADR-0081](0081-the-ntumie-team-and-the-account-lifecycle.md)).
- Kinds belong to groups a person turns off in Settings › Notifications
  (`users.notifications_off`), filtered when read; a hub's notices are muted by its subscription's
  bell. What the team did to what is yours, a hub you help run being hidden or deleted, and what came
  of your report are always on. The badge counts what the list would show.
- Notices are in-app only and kept 90 days. Email stays for invitations and Support messages.

## Consequences

- A new kind is a value in `notificationKinds` and its group, a writer in its event's transaction,
  and a sentence in the web; never a migration of stored text.
- Renames and access changes need no rewrite of notices; reading costs a resolution per page of
  notices, bounded by the page size.
- An event's notices add to its transaction (a comment's query budget allows for them).
