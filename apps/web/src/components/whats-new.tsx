import type { WhatsNewItem } from "@ntumie/types";
import type { ReactNode } from "react";
import { Avatar } from "./avatar";
import { HubMark } from "./hub-mark";
import { Icon } from "./icon";
import { Updated } from "./local-time";

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/** One item: one link to the thing it names (a question opens on its thread), no action words. */
function line(item: WhatsNewItem): [string, ReactNode, ReactNode, ReactNode] {
  switch (item.kind) {
    case "question":
      return [
        `/c/${item.collection.id}#comment-${item.threadId}`,
        <Avatar key="a" userId={item.author.userId} />,
        `${item.author.username} asked: “${item.body}”`,
        <>
          {item.collection.title} · <Updated at={item.at} />
        </>,
      ];
    case "subscribers":
      return [
        "/home",
        <Icon key="i" name="bell" />,
        `${item.count} new ${item.count === 1 ? "subscriber" : "subscribers"} to ${item.hub.name}`,
        "This week",
      ];
    case "published":
      return [
        `/c/${item.collection.id}`,
        <HubMark key="h" hubId={item.hub.id} seed={item.hub.pictureSeed} size={32} />,
        item.collection.title,
        <>
          New from {item.hub.name} · <Updated at={item.at} />
        </>,
      ];
    case "saves":
      return [
        `/c/${item.collection.id}`,
        <Icon key="i" name="bookmark" />,
        `${people(item.count)} saved ${item.collection.title}`,
        "This week",
      ];
  }
}

// Your home's What's new (prototype home.js): true now and worth attention, never a list of events.
export function WhatsNewList({ items, card = false }: { items: WhatsNewItem[]; card?: boolean }) {
  if (!items.length) return <p className="home-empty">Nothing new yet.</p>;
  return (
    <ul className={`needs${card ? " card" : ""}`}>
      {items.map((item) => {
        const [href, icon, title, detail] = line(item);
        return (
          <li className="need" key={`${item.kind}:${href}:${item.at}`}>
            <a className="need-row" href={href}>
              <span className={`need-ic${item.kind === "published" ? " hubdot" : ""}`}>{icon}</span>
              <span className="need-txt">
                <span className="need-t">{title}</span>
                <span className="need-d">{detail}</span>
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
