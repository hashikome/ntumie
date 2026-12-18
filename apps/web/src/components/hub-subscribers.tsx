import type { HubSubscriberView } from "@ntumie/types";
import { Avatar } from "./avatar";
import { Updated } from "./local-time";

// Manage › Access › Subscribers (prototype manage.js access), for the hub's owner and managers: the
// most recent, each with Remove (it ends their subscription; they may subscribe again). Plain forms.
export function HubSubscribers({
  hubId,
  count,
  subscribers,
  returnTo,
}: {
  hubId: string;
  count: number;
  subscribers: HubSubscriberView[];
  returnTo: string;
}) {
  return (
    <section className="mg-card" aria-labelledby="sb-h">
      <h2 id="sb-h">
        Subscribers <span className="mg-count">{count.toLocaleString("en")}</span>
      </h2>
      <p className="set-hint">
        The most recent. Removing someone ends their subscription; blocking also keeps them from
        subscribing, commenting or being added again.
      </p>
      {subscribers.length > 0 && (
        <ul className="mg-rows">
          {subscribers.map((s) => (
            <li key={s.userId} className="mg-row">
              <div className="mg-face">
                <Avatar userId={s.userId} />
                <span className="mg-who">
                  <b>{s.name}</b>
                  <small>
                    @{s.username} · Subscribed <Updated at={s.subscribedAt} />
                  </small>
                </span>
              </div>
              <div className="mg-acts">
                <form action="/forms/hub-subscriber" method="post" className="inline-form">
                  <input type="hidden" name="hubId" value={hubId} />
                  <input type="hidden" name="userId" value={s.userId} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <button className="btn sm quiet" type="submit">
                    Remove
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
