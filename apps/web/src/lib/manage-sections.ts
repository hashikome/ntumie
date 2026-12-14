import type { HubRole, SessionView } from "@ntumie/types";
import type { IconName } from "../components/icon";

/** A page of Manage. */
export type ManagePage =
  | "overview"
  | "content"
  | "comments"
  | "access"
  | "people"
  | "profile"
  | "import"
  | "import-review"
  | "accounts"
  | "review"
  | "team"
  | "invitations"
  | "analytics"
  | "audit";

export type ManageLink = { page: ManagePage; href: string; label: string; icon?: IconName };
/** A side-list item: a page, or a chevron item that opens its pages (never a heading). */
export type ManageItem =
  | ManageLink
  | { group: string; label: string; icon: IconName; pages: ManageLink[] };

// The hub's part of Manage for each role (prototype manage.js SECTIONS). Owners and managers run the
// hub: its everyday pages, then Hub › (Access, People, Profile), then Import. Editors work on its
// collections: Collections, People (read only, with Leave) and the Audit log (decision Q6).
const runnerPages = [
  "overview",
  "content",
  "comments",
  "access",
  "people",
  "profile",
  "import",
  "import-review",
  "audit",
] as const;
const hubPages: Record<HubRole, readonly ManagePage[]> = {
  owner: runnerPages,
  manager: runnerPages,
  editor: ["content", "people", "audit"],
};

const page = {
  overview: { href: "/manage", label: "Overview", icon: "home" },
  content: { href: "/manage/content", label: "Collections", icon: "stack" },
  comments: { href: "/manage/comments", label: "Comments", icon: "comment" },
  access: { href: "/manage/access", label: "Access" },
  people: { href: "/manage/people", label: "People" },
  profile: { href: "/manage/hub", label: "Profile" },
  import: { href: "/manage/import-export", label: "New import" },
  "import-review": { href: "/manage/import-export?tab=review", label: "Review" },
  accounts: { href: "/manage/accounts", label: "Accounts", icon: "person" },
  review: { href: "/manage/collections", label: "Collection review", icon: "flag" },
  team: { href: "/manage/team", label: "Team", icon: "people" },
  invitations: { href: "/manage/invitations", label: "Invitations", icon: "email" },
  analytics: { href: "/manage/analytics", label: "Analytics", icon: "chart" },
  audit: { href: "/manage/audit", label: "Audit log", icon: "list" },
} satisfies Record<ManagePage, Omit<ManageLink, "page">>;

/** Whether the role runs the hub (its access, people, profile and every collection). */
export const runsHub = (role: HubRole | null) => role === "owner" || role === "manager";

/** The person's role in the hub they are in, or null without one. */
export function currentRole(session: SessionView): HubRole | null {
  return session.hubs.find((hub) => hub.id === session.currentHubId)?.role ?? null;
}

/**
 * Whether private is premium for a new collection here: its hub is the current hub, whose owner's
 * plan decides (Q1); with no hub yet, the first one will be the person's own.
 */
export function currentHubFree(session: SessionView | null): boolean {
  const hub = session?.hubs.find((row) => row.id === session.currentHubId);
  return hub ? !hub.premium : session?.plan !== "premium";
}

/** Every page of Manage this person may open: their hub role's, then the team's. */
export function managePages(session: SessionView): Set<ManagePage> {
  const role = currentRole(session);
  const pages = new Set<ManagePage>(role ? hubPages[role] : []);
  if (session.operator)
    for (const key of ["accounts", "review", "analytics", "audit"] as const) pages.add(key);
  if (session.admin) for (const key of ["team", "invitations"] as const) pages.add(key);
  return pages;
}

/**
 * The side list (prototype manage.js render): the hub's everyday pages, then the Hub item with its
 * pages, Import with its steps, the team's pages as they are until slice 5, and the Audit log last.
 * A group with one page is that page.
 */
export function manageItems(session: SessionView): ManageItem[] {
  const pages = managePages(session);
  const link = (key: ManagePage): ManageLink[] =>
    pages.has(key) ? [{ page: key, ...page[key] }] : [];
  const group = (key: string, label: string, icon: IconName, keys: ManagePage[]): ManageItem[] => {
    const inside = keys.flatMap(link);
    // Alone (an editor's People), a page keeps its own icon (prototype SECTIONS).
    if (inside.length < 2)
      return inside.map((item) => ({ ...item, icon: item.page === "people" ? "person" : icon }));
    return [{ group: key, label, icon, pages: inside }];
  };
  return [
    ...link("overview"),
    ...link("content"),
    ...link("comments"),
    ...group("hub", "Hub", "grid", ["access", "people", "profile"]),
    ...group("import", "Import", "stack", ["import", "import-review"]),
    ...link("accounts"),
    ...link("review"),
    ...link("team"),
    ...link("invitations"),
    ...link("analytics"),
    ...link("audit"),
  ];
}
