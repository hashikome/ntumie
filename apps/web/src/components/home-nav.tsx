import { Icon, type IconName } from "./icon";
import { ScrollRow } from "./scroll-row";

export type HomeSection =
  | "hub"
  | "recent"
  | "new"
  | "shared"
  | "saved"
  | "subscriptions"
  | "communities";

// Your home's left list (prototype home.js nav): with a current hub, its page, Recent and What's
// new first; then what's the person's own (Shared with me, Saved, Subscriptions, Communities); then
// Manage for the hub. A phone shows it as a row of tabs that scrolls sideways.
export function HomeNav({
  hubName,
  current,
  shared,
  saved,
  subscriptions,
}: {
  hubName: string | null;
  current: HomeSection;
  shared: number | null;
  saved: number | null;
  subscriptions: number | null;
}) {
  const items: [HomeSection, string, string, IconName, number | null][] = [
    ...(hubName
      ? ([
          ["hub", "/home", hubName, "grid", null],
          ["recent", "/home/recent", "Recent", "stack", null],
          ["new", "/home/new", "What's new", "bell", null],
        ] satisfies typeof items)
      : []),
    ["shared", "/home/shared", "Shared with me", "people", shared],
    ["saved", "/home/saved", "Saved", "bookmark", saved],
    ["subscriptions", "/home/subscriptions", "Subscriptions", "bell", subscriptions],
    ["communities", "/home/communities", "Communities", "hash", null],
  ];
  return (
    <ScrollRow className="home-list">
      <nav className="home-nav" aria-label="Home" data-row>
        {items.map(([key, href, label, icon, count]) => (
          <a key={key} href={href} aria-current={key === current ? "page" : undefined}>
            <Icon name={icon} />
            <span>{label}</span>
            {count !== null && <span className="home-c">{count}</span>}
          </a>
        ))}
        {hubName && (
          <a href="/manage">
            <Icon name="gear" />
            <span>Manage</span>
          </a>
        )}
      </nav>
    </ScrollRow>
  );
}
