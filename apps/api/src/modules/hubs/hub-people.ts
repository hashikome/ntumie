import type { HubRole } from "@ntumie/types";
import type { Prisma } from "../../generated/prisma/client";
import { openHub } from "./availability";

type Db = Pick<Prisma.TransactionClient, "hub" | "hubMember">;

/** Who runs a hub: its owner and managers. */
export async function hubRunners(tx: Db, hubId: string): Promise<string[]> {
  const [hub, managers] = await Promise.all([
    tx.hub.findUnique({ where: { id: hubId }, select: { ownerUserId: true } }),
    tx.hubMember.findMany({ where: { hubId, role: "manager" }, select: { userId: true } }),
  ]);
  return [...(hub ? [hub.ownerUserId] : []), ...managers.map((row) => row.userId)];
}

/** A hub's people: its owner, managers and editors. */
export async function hubPeople(tx: Db, hubId: string): Promise<string[]> {
  const [hub, members] = await Promise.all([
    tx.hub.findUnique({ where: { id: hubId }, select: { ownerUserId: true } }),
    tx.hubMember.findMany({ where: { hubId }, select: { userId: true } }),
  ]);
  return [...(hub ? [hub.ownerUserId] : []), ...members.map((row) => row.userId)];
}

/** One of a hub's people, as collection screens show them. */
interface HubPersonRole {
  userId: string;
  name: string;
  username: string;
  email: string;
  role: HubRole;
  since: Date;
  active: boolean;
}

/**
 * Everyone with a role in a hub: its owner, then its managers, then its editors, each longest-serving
 * first. An inactive account keeps its role, so those who run the hub can see and remove it; what
 * everyone else sees is activeHubPeople. Hub roles come from hubRole's tables; this only lists them.
 */
export async function hubPeopleOf(db: Db, hubId: string): Promise<HubPersonRole[]> {
  const person = { id: true, name: true, username: true, email: true, accountState: true } as const;
  const [hub, members] = await Promise.all([
    db.hub.findUnique({
      where: { id: hubId },
      select: { createdAt: true, owner: { select: person } },
    }),
    db.hubMember.findMany({
      where: { hubId },
      select: { role: true, since: true, user: { select: person } },
      orderBy: [{ since: "asc" }, { userId: "asc" }],
    }),
  ]);
  if (!hub) return [];
  return [
    { ...view(hub.owner), role: "owner", since: hub.createdAt },
    ...members
      .filter((member) => member.role === "manager")
      .map((member) => ({ ...view(member.user), role: "manager" as const, since: member.since })),
    ...members
      .filter((member) => member.role === "editor")
      .map((member) => ({ ...view(member.user), role: "editor" as const, since: member.since })),
  ];
}

/** The hub's people whose account is active: whom the product shows as keeping its collections. */
export const activeHubPeople = async (db: Db, hubId: string) =>
  (await hubPeopleOf(db, hubId)).filter((person) => person.active);

const view = (user: {
  id: string;
  name: string;
  username: string;
  email: string;
  accountState: string;
}) => ({
  userId: user.id,
  name: user.name,
  username: user.username,
  email: user.email,
  active: user.accountState === "active",
});

/**
 * Where each person's name links: the oldest hub they own that is open to everyone (not
 * hidden or deleted, its owner active), never the hub they happen to be in.
 * People who own none have no link.
 */
export async function ownedHubLinks(
  db: Pick<Prisma.TransactionClient, "hub">,
  userIds: string[],
): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  if (!userIds.length) return links;
  const hubs = await db.hub.findMany({
    where: { ownerUserId: { in: userIds }, ...openHub },
    select: { id: true, ownerUserId: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  for (const hub of hubs) if (!links.has(hub.ownerUserId)) links.set(hub.ownerUserId, hub.id);
  return links;
}
