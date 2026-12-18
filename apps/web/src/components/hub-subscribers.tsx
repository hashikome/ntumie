import type { HubBlockedView, HubSubscriberView } from "@ntumie/types";
import { Avatar } from "./avatar";
import { Updated } from "./local-time";

type Row = { userId: string; name: string; username: string; at: string };

// Manage › Access › Subscribers and Blocked (prototype manage.js access), for the hub's owner and
// managers. A subscriber's row has Remove (they may subscribe again) and Block (hub-wide: they
// can't subscribe, comment or be given access); a blocked one has Unblock, which doesn't subscribe
// them again. Plain forms, each acting at once, as drawn.
export function HubSubscribers({
  hubId,
  count,
  subscribers,
  blocked,
  returnTo,
}: {
  hubId: string;
  count: number;
  subscribers: HubSubscriberView[];
  blocked: HubBlockedView[];
  returnTo: string;
}) {
  const action = (
    userId: string,
    op: "remove" | "block" | "unblock",
    label: string,
    cls: string,
  ) => (
    <form action="/forms/hub-subscriber" method="post" className="inline-form">
      <input type="hidden" name="hubId" value={hubId} />
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="op" value={op} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <button className={cls} type="submit">
        {label}
      </button>
    </form>
  );
  const face = (row: Row, verb: string) => (
    <div className="mg-face">
      <Avatar userId={row.userId} />
      <span className="mg-who">
        <b>{row.name}</b>
        <small>
          @{row.username} · {verb} <Updated at={row.at} />
        </small>
      </span>
    </div>
  );
  return (
    <>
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
                {face({ ...s, at: s.subscribedAt }, "Subscribed")}
                <div className="mg-acts">
                  {action(s.userId, "remove", "Remove", "btn sm quiet")}
                  {action(s.userId, "block", "Block", "btn sm quiet mg-danger")}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="mg-card" aria-labelledby="bl-h">
        <h2 id="bl-h">Blocked</h2>
        {blocked.length ? (
          <ul className="mg-rows">
            {blocked.map((b) => (
              <li key={b.userId} className="mg-row">
                {face({ ...b, at: b.blockedAt }, "Blocked")}
                <div className="mg-acts">{action(b.userId, "unblock", "Unblock", "btn sm")}</div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="set-hint">
            No one. Blocked accounts can still read your public collections, but can't comment,
            subscribe or be given access.
          </p>
        )}
      </section>
    </>
  );
}
