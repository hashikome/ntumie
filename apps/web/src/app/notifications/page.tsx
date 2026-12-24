import type { NotificationView } from "@ntumie/types";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Avatar } from "../../components/avatar";
import { HubMark } from "../../components/hub-mark";
import { Icon, type IconName } from "../../components/icon";
import { LocalTime, Updated } from "../../components/local-time";
import { MarkNotificationsSeen } from "../../components/mark-seen";
import { queryValue } from "../../lib/http";
import { needAttention } from "../../lib/import-words";
import { serverRead } from "../../lib/server-api";
import { requireSession } from "../../lib/session";
export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

const team = <b>The Ntumie team</b>;
const replyTarget = {
  your_question: "your question",
  your_comment: "your comment",
  a_discussion: "a discussion you're in",
} as const satisfies Record<NonNullable<NotificationView["repliedTo"]>, string>;
const reportEnds = {
  dismissed: "they found no rule broken",
  hidden: "the comment is hidden",
  held: "it's held",
} as const;

/** One sentence per notice, and the place it opens; drawn from what the recipient may see now. */
function line(n: NotificationView): [ReactNode, string | null] {
  const who = n.actor ? <b>{n.actor.username}</b> : null;
  const title = <i>{n.collection?.title || "a collection"}</i>;
  const hub = <i>{n.hub?.name ?? "a hub"}</i>;
  const reason = n.reason ? ` · ${n.reason}` : "";
  const collection = n.collection ? `/c/${n.collection.id}` : null;
  const thread = collection && n.threadId ? `${collection}#comment-${n.threadId}` : collection;
  const hubPage = n.hub ? `/h/${n.hub.id}` : null;
  // A hold or a release opens its entry in the Audit log (prototype).
  const audited = n.auditEventId ? `/manage/audit/${n.auditEventId}` : collection;
  const until = n.until ? <LocalTime at={n.until} variant="day" /> : "its 30th day";
  switch (n.kind) {
    case "question":
      return [
        <>
          {who} asked a question on {title}
        </>,
        thread,
      ];
    case "comment":
      return [
        <>
          {who} commented on {title}
        </>,
        thread,
      ];
    case "reply":
      return [
        <>
          {who} replied to {replyTarget[n.repliedTo ?? "a_discussion"]} on {title}
        </>,
        thread,
      ];
    case "share":
      return [
        <>
          {who} shared {title} with you · {n.role === "contributor" ? "Contributor" : "Reader"}
        </>,
        collection,
      ];
    case "publish":
      return [
        <>
          <b>{n.hub?.name ?? "A hub"}</b> published {title}
        </>,
        collection,
      ];
    case "subscriber":
      return [
        <>
          {who} subscribed to {hub}
        </>,
        "/home",
      ];
    case "import_ready":
      return [
        `Your import is ready to review: ${n.imported?.ready ?? 0} ready, ${needAttention(n.imported?.attention ?? 0)}`,
        n.imported?.importId ? `/manage/import/${n.imported.importId}` : "/manage/import",
      ];
    case "import_done":
      return ["Your import is done", "/manage/import"];
    case "collection_held":
      return [
        <>
          {team} held {title}: only its hub's people can open it until it's released{reason}
        </>,
        audited,
      ];
    case "collection_released":
      return [
        <>
          {team} released {title}: it's public again{reason}
        </>,
        audited,
      ];
    case "hub_held":
      return [
        <>
          {team} held your hub {hub}: it's hidden from everyone outside it until it's released
          {reason}
        </>,
        "/home",
      ];
    case "hub_released":
      return [
        <>
          {team} released your hub {hub}: it's back as it was
        </>,
        "/home",
      ];
    case "hub_handed":
      return [
        <>
          {team} handed {hub} to {n.handedTo ?? "its new owner"}
          {reason}
        </>,
        hubPage,
      ];
    case "hub_closed":
      return [
        <>
          {team} closed {hub}: it's deleted on {until} unless it's reopened{reason}
        </>,
        hubPage,
      ];
    case "hub_reopened":
      return [
        <>
          {team} reopened {hub}; it stays held until it's released{reason}
        </>,
        hubPage,
      ];
    case "hub_hidden":
      return [
        <>
          {who} hid {hub}: only its people can open it and its collections until it's shown again
        </>,
        "/home",
      ];
    case "hub_deleting":
      return [
        <>
          {who} is deleting {hub}: it and its collections go on {until}
        </>,
        "/home",
      ];
    case "report_closed": {
      const r = n.report;
      const what = r?.title ? <i>{r.title}</i> : `the ${r?.kind ?? "collection"} you reported`;
      const target =
        r?.targetId && r.title
          ? r.kind === "hub"
            ? `/h/${r.targetId}`
            : `/c/${r.targetId}`
          : null;
      return [
        <>
          {team} looked at your report on {what}: {reportEnds[r?.status ?? "dismissed"]}. Thank you.
        </>,
        target,
      ];
    }
    case "account_restored":
      return [
        <>
          {team}{" "}
          {n.restored === "reactivated"
            ? "reactivated your account"
            : "lifted your account's suspension"}
          {reason}
        </>,
        null,
      ];
  }
}

const teamKinds = new Set<NotificationView["kind"]>([
  "collection_held",
  "collection_released",
  "hub_held",
  "hub_released",
  "hub_handed",
  "hub_closed",
  "hub_reopened",
  "account_restored",
]);
function Lead({ n }: { n: NotificationView }) {
  if (n.actor) return <Avatar userId={n.actor.userId} />;
  if (n.hub && !teamKinds.has(n.kind) && n.kind !== "report_closed")
    return (
      <span className="n-hub" aria-hidden="true">
        <HubMark hubId={n.hub.id} seed={n.hub.pictureSeed} size={32} />
      </span>
    );
  const icon: IconName = teamKinds.has(n.kind)
    ? "eye"
    : n.kind === "report_closed"
      ? "flag"
      : "stack";
  return (
    <span className="n-sys" aria-hidden="true">
      <Icon name={icon} />
    </span>
  );
}

function Row({ n }: { n: NotificationView }) {
  const [text, href] = line(n);
  const inner = (
    <>
      <Lead n={n} />
      <span className="n-txt">
        <span className="n-t">{text}</span>
        <span className="n-d">
          <Updated at={n.createdAt} />
        </span>
      </span>
      {n.unread && <span className="n-dot" role="img" aria-label="New" />}
    </>
  );
  return (
    <li className={`n-item${n.unread ? " fresh" : ""}`}>
      {href ? (
        <a className="n-row" href={href}>
          {inner}
        </a>
      ) : (
        <div className="n-row">{inner}</div>
      )}
    </li>
  );
}

const List = ({ items }: { items: NotificationView[] }) => (
  <ul className="n-list">
    {items.map((n) => (
      <Row key={n.id} n={n} />
    ))}
  </ul>
);
const Group = ({ id, label, items }: { id: string; label: string; items: NotificationView[] }) => (
  <section aria-labelledby={id}>
    <h2 className="n-group" id={id}>
      {label}
    </h2>
    <List items={items} />
  </section>
);

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Signed out, it asks to sign in and comes back here ("Sign in to see your notifications.").
  await requireSession("/notifications");
  const cursor = queryValue((await searchParams).cursor, 200);
  const result = await serverRead<NotificationView[]>(
    `/api/v1/notifications${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
  );
  const items = result.ok ? result.data : [];
  const fresh = items.filter((n) => n.unread);
  const before = items.filter((n) => !n.unread);
  const next = result.ok
    ? (result.meta as { nextCursor?: string | null } | undefined)?.nextCursor
    : null;
  return (
    <div className="home3 notifs">
      <div className="home-main">
        <div className="n-head">
          <h1>Notifications</h1>
          <a
            className="btn quiet icon"
            href="/settings/notifications"
            aria-label="Notification settings"
            title="Notification settings"
          >
            <Icon name="gear" />
          </a>
        </div>
        {!result.ok ? (
          <section className="card n-empty">
            <h2>We couldn't load your notifications</h2>
            <p>
              <a href="/notifications">Try again</a>
            </p>
          </section>
        ) : !items.length ? (
          <section className="card n-empty">
            <h2>Nothing yet</h2>
            <p>
              When someone replies to you, shares a collection with you, or a hub you subscribe to
              publishes, it shows here.
            </p>
          </section>
        ) : (
          <>
            <MarkNotificationsSeen unread={fresh.length} />
            {fresh.length && before.length ? (
              <>
                <Group id="n-new" label="New" items={fresh} />
                <Group id="n-old" label="Earlier" items={before} />
              </>
            ) : (
              <List items={items} />
            )}
            {next && (
              <p className="n-more">
                <a className="btn quiet" href={`/notifications?cursor=${encodeURIComponent(next)}`}>
                  Show earlier
                </a>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
