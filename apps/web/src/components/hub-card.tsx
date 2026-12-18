import type { HubCard as HubCardData } from "@ntumie/types";
import { readSession } from "../lib/session";
import { mySubscriptions } from "../lib/subscriptions";
import { plural } from "../lib/words";
import { HubMark } from "./hub-mark";
import { SubscribeButton } from "./subscribe-button";

// A hub on Discover and in search (prototype discover.js): its subscribers and collections, and
// Subscribe; "Your hub" on one the viewer runs or works in.
export async function HubCard({ hub, returnTo }: { hub: HubCardData; returnTo: string }) {
  const [mine, session] = await Promise.all([mySubscriptions(), readSession()]);
  const own = session?.hubs.some((row) => row.id === hub.id) ?? false;
  return (
    <li className="hub-card">
      <div className="hub-card-head">
        <HubMark hubId={hub.id} seed={hub.pictureSeed} size={44} />
        <div>
          <h3>
            <a href={`/h/${hub.id}`}>{hub.name}</a>
          </h3>
          <span>@{hub.handle}</span>
        </div>
      </div>
      {hub.description && <p>{hub.description}</p>}
      <div className="hub-card-foot">
        <span className="hub-card-stats">
          {plural(hub.subscriberCount, "subscriber")} ·{" "}
          {plural(hub.publicCollectionCount, "collection")}
        </span>
        {own ? (
          <span className="hub-card-stats">Your hub</span>
        ) : (
          <SubscribeButton
            hubId={hub.id}
            hubName={hub.name}
            subscribed={mine?.hubs.some((row) => row.hub.id === hub.id) ?? false}
            returnTo={returnTo}
            small
          />
        )}
      </div>
    </li>
  );
}
