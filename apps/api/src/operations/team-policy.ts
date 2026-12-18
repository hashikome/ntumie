import type { TeamRole } from "@ntumie/types";
import type { Prisma } from "../generated/prisma/client";

type Db = Prisma.TransactionClient;

/**
 * The service's team and what each role may do (docs/design-docs/service-operations.md). One admin,
 * set at the server; managers who run accounts, hubs and moderators for the admin; and moderators
 * who keep public content within the rules. Nobody acts on someone at or above their own role.
 */
const teamRank: Record<TeamRole, number> = { moderator: 1, manager: 2, admin: 3 };

/** The team's pages and powers, each with the roles that hold it. */
const powers = {
  /** Reports, Holds, the service's analytics and the team's Audit log. */
  content: ["admin", "manager", "moderator"],
  /** Accounts, Hubs and Team. */
  accounts: ["admin", "manager"],
  /** What only the admin does: inviting managers, changing roles, deactivating accounts, handing over, closing and reopening hubs. */
  admin: ["admin"],
} as const satisfies Record<string, readonly TeamRole[]>;
export type TeamPower = keyof typeof powers;

export const holds = (role: TeamRole | null, power: TeamPower): boolean =>
  role !== null && (powers[power] as readonly TeamRole[]).includes(role);

/** Whether `actor` may act on someone whose team role is `target` (null: not on the team). */
export const outranks = (actor: TeamRole | null, target: TeamRole | null): boolean =>
  actor !== null && teamRank[actor] > (target ? teamRank[target] : 0);

/**
 * A person's role on the team, read in the caller's transaction on each request (a role changed or
 * removed counts at once); null when they're not on the team or their account isn't active.
 */
export async function teamRoleOf(db: Db, userId: string): Promise<TeamRole | null> {
  const member = await db.teamMember.findFirst({
    where: { userId, user: { accountState: "active" } },
    select: { role: true },
  });
  return (member?.role as TeamRole | undefined) ?? null;
}
