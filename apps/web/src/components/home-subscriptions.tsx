import type { SubscriptionsView } from "@ntumie/types";
import { plural } from "../lib/words";
import { HubMark } from "./hub-mark";
import { Icon } from "./icon";
import { Updated } from "./local-time";

// Your home › Subscriptions (prototype home.js library, "subscriptions"): each hub followed, with
// its bell to mute or turn on its updates (it stays subscribed), then the latest public collections
// from them. A held, hidden or deleting hub leaves the list (the API's).
export function HomeSubscriptions({ data, path }: { data: SubscriptionsView; path: string }) {
  if (!data.hubs.length)
    return (
      <p className="home-empty">
        You don't subscribe to a hub yet. <a href="/discover?tab=hubs">Find hubs on Discover</a> to
        follow their new collections.
      </p>
    );
  return (
    <>
      <ul className="hlist subs">
        {data.hubs.map(({ hub, muted }) => (
          <li key={hub.id} className="hrow">
            <HubMark hubId={hub.id} seed={hub.pictureSeed} size={36} />
            <div className="hrow-main">
              <a className="hrow-t" href={`/h/${hub.id}`}>
                {hub.name}
              </a>
              <p className="hrow-d">
                @{hub.handle} · {plural(hub.subscriberCount, "subscriber")}
              </p>
            </div>
            <form action="/forms/hub-subscribe" method="post" className="inline-form">
              <input type="hidden" name="hubId" value={hub.id} />
              <input type="hidden" name="op" value={muted ? "unmute" : "mute"} />
              <input type="hidden" name="returnTo" value={path} />
              <button
                className="btn quiet icon"
                type="submit"
                aria-pressed={muted}
                aria-label={
                  muted ? `Turn on updates from ${hub.name}` : `Mute updates from ${hub.name}`
                }
                title={muted ? "Muted" : "Updates on"}
              >
                <Icon name={muted ? "bell-off" : "bell"} />
              </button>
            </form>
          </li>
        ))}
      </ul>
      {data.latest.length > 0 && (
        <>
          <h2 className="home-h2">Latest from your subscriptions</h2>
          <ul className="hlist cols-shared">
            {data.latest.map((c) => (
              <li key={c.id} className="hrow">
                <div className="hrow-main">
                  <a className="hrow-t" href={`/c/${c.id}`}>
                    {c.title}
                  </a>
                  {c.description && <p className="hrow-d">{c.description}</p>}
                </div>
                <div className="hrow-cols">
                  <span className="hcell">{c.hub?.name}</span>
                  <span className="hcell muted">
                    <Updated at={c.updatedAt} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
