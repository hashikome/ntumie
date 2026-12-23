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
    <li className="pick dh">
      <div className="dh-head">
        <span className="dh-mark">
          <HubMark hubId={hub.id} seed={hub.pictureSeed} size={44} />
        </span>
        <div>
          <a className="pick-t" href={`/h/${hub.id}`}>
            {hub.name}
          </a>
          <p className="pick-m">@{hub.handle}</p>
        </div>
      </div>
      <p className="pick-d">{hub.description}</p>
      <div className="dh-foot">
        <p className="pick-m">
          {plural(hub.subscriberCount, "subscriber")} ·{" "}
          {plural(hub.publicCollectionCount, "collection")}
        </p>
        {own ? (
          <span className="pick-m">Your hub</span>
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
