# Hub home, saved collections and subscriptions

Status: the hub page, subscriptions, and Your home (the hub's page, What's new, Recent,
Subscriptions, Shared with me, Saved, Communities as a fake door) are implemented. Identity
follows [people and hubs](people-and-hubs.md).

## Public hub page

At `/@handle` and `/h/<id>`, the public page shows the hub name, handle,
description and public collections; it never names its owner. Its banner shows its
**subscribers** (`hubs.subscriber_count`, kept by a trigger) with **Subscribe** or
**Subscribed**, as do Discover's hub cards. Collection saves measure readers keeping curated
collections to return to; individual resource copies through Add to my collection are separate
and never combined with them. Every count and ranking (the hub's saves, Discover's Popular this
month and For you, guides worth following) counts readers' saves only, never its keepers'
([ADR-0083](../engineering-decisions/0083-first-party-reading-counts.md)). Public counts never
reveal private or unavailable collections.

Hubs, collections and the site use the implemented [Share popup](sharing.md);
site sharing lives on About Ntumie (`/about`).

## Your home

Your home (`/home`, the logo's address) is the person's, Google-Drive style. Its
left list, with a current hub (chosen in the account menu's Your hubs):

- **The hub's name** — its page exactly as visitors see it, with Share only.
- **Recent** — "Pick up where you left off": up to 9 cards of what you keep (the
  current hub's collections), contribute to and saved, most recently updated first.
- **What's new** — up to six things to act on, each one link: questions waiting for an
  answer on the hub's collections and those you contribute to (not your own; up to 5, first),
  then, newest first, people who subscribed this week (for its owner and managers; someone
  subscribing again counts once), collections your unmuted subscriptions first published this
  week (up to 4), and this week's readers' saves of the hub's collections (not its people's or contributors'; up
  to 2, each from five saves). `GET /api/v1/me/whats-new` works them out when asked.
- **Shared with me** — collections people added you to in hubs you have no role
  in; opening a link never puts a collection here.
- **Saved** — collections you saved, from anything you could read, like saved
  documents in Google Drive. One you can no longer read keeps its place labelled
  "Currently unavailable", showing only its title as you last saw it and when you
  saved it, and opens again once you can read it.
- **Subscriptions** — the hubs you subscribe to, each with its bell (mute: no notices, still
  subscribed), and "Latest from your subscriptions", their newest public collections.
- **Communities** — a fake door that records interest.
- **Manage** — the hub's [Manage](manage-workspace.md).

Each list has Find and the Last updated / Name sort. With no hub, Your home is the
person's own banner (picture, name, @username, Start a collection), up to 3 cards
to pick up with What's new as a card beside them, and the same lists (`/home/new` then opens
`/home`).

## Subscriptions

Subscribing to a hub is like subscribing to a YouTube channel: the hub joins your Subscriptions,
its new public collections your feed, and you are told when it first makes one public. Each
subscription has a bell (on by default): muted, you stay subscribed without the notices. A
subscription (`hub_subscriptions`) is keyed by the hub's id, so it survives handle and name
changes, until you unsubscribe, are removed, or join the hub (its own people don't subscribe).

Subscribe is offered on the hub page and Discover's hub cards; signed out, it signs you in and
then subscribes. It is refused for the hub's own people, a blocked account and a hub out of
sight, and limited by a daily budget. The hub's owner and managers see their subscribers in
Manage › Access, newest first, and can remove or block one
([blocking](manage-workspace.md#blocking-someone-from-a-hub)); they are told of each new
subscriber. Subscriber counts show on the hub's banner, Overview, the team's Hubs and Delete
hub's warning; `hub_daily_subscribers` keeps each day's gained and lost for Analytics. The
switches live with the rest of the [notification settings](notifications.md).
