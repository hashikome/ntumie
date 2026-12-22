# Notifications

Status: implemented at `/notifications`, with preferences in Settings › Notifications.
Decision: [ADR-0082](../engineering-decisions/0082-notifications-are-stored-events.md).
Subscriptions and blocking follow [hub home and subscriptions](hub-home-and-following.md).

Notifications are one inbox for what happened that concerns you. Each is a row in
`notifications` holding ids and a small detail (recipient, kind, actor, hub, collection,
comment, report or audit row), never text: the sentence is drawn when it is read, from what the
reader may see then.

## Kinds

| Kind | Who is told | Group in Settings |
| --- | --- | --- |
| `question` | Whoever keeps the collection: its hub's owner and managers, and its contributors | Questions and comments |
| `reply` | Everyone who wrote earlier in the discussion; its author reads "your question" | Questions and comments |
| `share` | The person added to a collection | Shared with you |
| `publish` | The hub's subscribers who haven't muted it, once per collection: the first time it is Public while it and its hub are open (`collections.published_at`) | New from hubs you subscribe to |
| `subscriber` | The hub's owner and managers | New subscribers |
| `import_ready`, `import_done` | The person who imported (ready to review once a draft's lookups settle; done once committed) | Imports |
| `collection_held`, `collection_released`, `hub_held`, `hub_released`, `hub_handed`, `hub_closed`, `hub_reopened` | The hub's owner and managers (a hand-over, the owner until then too), as "The Ntumie team", with the team's reason | Always on |
| `hub_hidden`, `hub_deleting` | The hub's managers and editors | Always on |
| `report_closed` | The person who reported, with what came of it | Always on |
| `account_restored` | The person whose suspension was lifted or account reactivated | Always on |

The actor is never told of their own act. Recipients are fixed when the event happens, in its
own transaction, so a later change of role doesn't rewrite who was told; a `publish` reaches every
subscriber in one statement. New kinds are added to `notificationKinds` and
`notificationGroupOf` in `@ntumie/types`, and here.

## Reading

The page lists **New** (since the page was last opened) and **Earlier**, newest first, each row with the actor's avatar
or the hub's picture and a dot while new; opening the page marks them seen. The badge counts
the same rows the page shows. A notice about something its reader can no longer read (a
collection, a discussion, a hub out of sight) drops out of the list; an outcome (a report's,
the team's acts) never does, and names "a hub" or "a collection" once what it was about is gone.
The gear opens Settings › Notifications. Notices are kept 90 days (the maintenance tick).

## Settings

**Settings › Notifications** owns the preferences; there is no other settings page.

- One switch per group a person can receive: Questions and comments, Shared with you, New from
  hubs you subscribe to, and for those who run a hub New subscribers and Imports. The always-on
  row (what the Ntumie team did to what is yours, a hub you help run hidden or deleted, what came
  of your report) has no switch. Off groups are kept in `users.notifications_off` and filtered
  when read, from the list and the badge.
- **Hubs you subscribe to**, each with its own switch: the same mute as the bell on Your home's
  Subscriptions.

A switch saves as it changes; without a script, each card has Save.

## Email

Notifications are in-app only. Email carries invitations and Support messages
([transactional email](transactional-email.md)); sign-in mail is the sign-in service's. A weekly
digest may follow as a per-group opt-in, if people ask for it.

## Link-health updates (planned)

Paid [link-health monitoring](link-health.md) informs the owner of confirmed
unavailability, recovery and redirects awaiting review. Group repeated observations
into an issue; avoid an alert on every check. Monitoring never changes the saved
URL. The owner approves or dismisses redirects in the authorized review workflow.
Channels, digest cadence and reminder policy remain to be set; audience-wide
updates are not implied. Notification preferences apply to them.
