import { Icon } from "./icon";

/**
 * Subscribe and Subscribed (prototype home.js visitorView): a plain form, so it works before the
 * page's script. Signed out, it signs in first and then subscribes.
 */
export function SubscribeButton({
  hubId,
  hubName,
  subscribed,
  returnTo,
  small = false,
}: {
  hubId: string;
  hubName: string;
  subscribed: boolean;
  returnTo: string;
  /** A hub card's smaller button. */
  small?: boolean;
}) {
  return (
    <form action="/forms/hub-subscribe" method="post" className="inline-form">
      <input type="hidden" name="hubId" value={hubId} />
      <input type="hidden" name="op" value={subscribed ? "unsubscribe" : "subscribe"} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <button
        className={`btn pill${small ? " sm" : ""}${subscribed ? "" : " primary"}`}
        type="submit"
        aria-pressed={subscribed}
        aria-label={subscribed ? `Subscribed to ${hubName}` : `Subscribe to ${hubName}`}
      >
        {subscribed ? (
          <>
            <Icon name="check" />
            Subscribed
          </>
        ) : (
          "Subscribe"
        )}
      </button>
    </form>
  );
}
