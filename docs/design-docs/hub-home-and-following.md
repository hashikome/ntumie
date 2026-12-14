# Hub home, saved collections and subscriptions

Status: the public hub, and the owner's My collections, Shared with me and Saved,
are implemented. Subscriptions and subscriber counts are planned. Identity follows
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

What the owner sees at their own hub, Google-Drive style, switching between:

- **My collections** — every collection in the hub, private ones included.
- **Shared with me** — collections people added you to; opening a link never puts
  a collection here.
- **Saved** — collections you saved, from anything you could read, like saved
  documents in Google Drive. One you can no longer read keeps its place labelled
  "Currently unavailable", showing only its title as you last saw it and when you
  saved it, and opens again once you can read it.
- **Subscriptions** *(planned)* — hubs you subscribe to and their latest public
  collections, like YouTube subscriptions.

Settings’ "View your public hub" link shows the page as visitors see it. Managing the
hub happens in [Manage](manage-workspace.md), not here.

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
