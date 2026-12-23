import type { HubCard as HubCardData } from "@ntumie/types";
import type { ReactNode } from "react";
import { HubCard } from "./hub-card";

// Discover's pieces shared by its lists and its search results (prototype discover.js).

/** Hub cards, or a line when there are none. */
export function HubCards({ hubs, returnTo }: { hubs: HubCardData[]; returnTo: string }) {
  return hubs.length ? (
    <ul className="picks d-hubs">
      {hubs.map((hub) => (
        <HubCard key={hub.id} hub={hub} returnTo={returnTo} />
      ))}
    </ul>
  ) : (
    <p className="empty">No hub has a public collection yet.</p>
  );
}

/** A titled list with its "See all" at the right of the title. */
export function Section({
  id,
  title,
  more,
  children,
}: {
  id: string;
  title: string;
  more?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="d-sec" aria-labelledby={`d-${id}`}>
      <div className="d-sec-head">
        <h2 id={`d-${id}`}>{title}</h2>
        {more && <span className="d-more">{more}</span>}
      </div>
      {children}
    </section>
  );
}
