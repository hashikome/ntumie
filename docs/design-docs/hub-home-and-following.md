# Hub home, saved collections and subscriptions

Status: the hub page, and Your home (the hub's page, Recent, Shared with me, Saved,
Communities as a fake door), are implemented. Subscriptions, What's new and
subscriber counts are planned (slice 6). Identity follows
[people and hubs](people-and-hubs.md).

## Public hub page

At `/@handle` and `/h/<id>`, the public page shows the hub name, handle,
description and public collections; it never names its owner. **Subscribe** for
signed-in visitors is planned. Planned hub counts prioritize **subscribers** and **total collection saves**.
Collection saves measure readers keeping curated collections to return to;
individual resource copies through Add to my collection are separate and must
not be combined with this count. Show counts only from authoritative data once
the relevant slice implements them. Define aggregation and visibility rules in
that slice; public counts must not reveal private or unavailable collections.

Hubs, collections and the site use the implemented [Share popup](sharing.md);
site sharing lives on About Ntumie (`/about`). Hub subscriptions remain planned. The [backlog](../exec-plans/tech-debt-tracker.md#sharing-and-hub-engagement)
records the scope.

## Your home

Your home (`/home`, the logo's address) is the person's, Google-Drive style. Its
left list, with a current hub (chosen in the account menu's Your hubs):

- **The hub's name** — its page exactly as visitors see it, with Share only.
- **Recent** — "Pick up where you left off": up to 9 cards of what you keep (the
  current hub's collections), contribute to and saved, most recently updated first.
- **Shared with me** — collections people added you to in hubs you have no role
  in; opening a link never puts a collection here.
- **Saved** — collections you saved, from anything you could read, like saved
  documents in Google Drive. One you can no longer read keeps its place labelled
  "Currently unavailable", showing only its title as you last saw it and when you
  saved it, and opens again once you can read it.
- **Communities** — a fake door that records interest.
- **Manage** — the hub's [Manage](manage-workspace.md).

Each list has Find and the Last updated / Name sort. With no hub, Your home is the
person's own banner (picture, name, @username, Start a collection), up to 3 cards
to pick up, and the same lists. **Subscriptions** and **What's new** join the list
with subscriptions (planned).

## Subscriptions (planned)

Subscribing to a hub is like subscribing to a YouTube channel: it adds the hub to
your Subscriptions list, its new public collections to your feed, and sends you
a notification when it makes one public. Each subscribed hub has a notifications toggle
(on by default, like YouTube's bell), so you can keep subscribing without the
notices. A person’s subscription targets the hub: it is keyed by the hub’s
immutable id, so it survives handle and name changes, until the
subscriber unsubscribes. Settings live with the rest of the
[notification settings](notifications.md). Owners see
their subscribers in Manage › People; a blocked account cannot subscribe.
