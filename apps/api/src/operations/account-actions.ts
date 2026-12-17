import type { AccountOperationAction, OperatorAccount, TeamRole } from "@ntumie/types";
import { holds, outranks } from "./team-policy";

type Actor = { userId: string; role: TeamRole | null };

/**
 * Whether this team member has the authority for this action on this account, whatever its state:
 * managers and the admin, only below their own role (on themselves, only signing out); deleting is
 * the admin's.
 */
export function mayActOn(
  actor: Actor,
  account: Pick<OperatorAccount, "id" | "teamRole">,
  action: AccountOperationAction,
): boolean {
  if (!holds(actor.role, "accounts")) return false;
  if (account.id === actor.userId) return action === "sessions.revoke";
  if (!outranks(actor.role, account.teamRole)) return false;
  return action !== "account.delete" || holds(actor.role, "admin");
}

/** What this team member may do to this account now. */
export function availableAccountActions(
  account: Pick<OperatorAccount, "id" | "state" | "sessions" | "teamRole">,
  actor?: Actor,
): AccountOperationAction[] {
  if (!actor) return [];
  const byState: AccountOperationAction[] = [
    ...(account.sessions > 0 ? (["sessions.revoke"] as const) : []),
    ...(account.state === "active"
      ? (["account.deactivate", "account.suspend"] as const)
      : account.state === "inactive"
        ? (["account.reactivate", "account.suspend"] as const)
        : (["account.reactivate"] as const)),
    "account.delete",
  ];
  return byState.filter((action) => mayActOn(actor, account, action));
}
