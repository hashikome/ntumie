import type { AccountOperationAction, OperatorAccount, TeamRole } from "@ntumie/types";
import { holds, outranks } from "./team-policy";

type Actor = { userId: string; role: TeamRole | null };

/**
 * Whether this team member has the authority for this action on this account, whatever its state:
 * managers and the admin, never on themselves and only below their own role; deactivating and
 * reactivating are the admin's.
 */
export function mayActOn(
  actor: Actor,
  account: Pick<OperatorAccount, "id" | "teamRole">,
  action: AccountOperationAction,
): boolean {
  if (!holds(actor.role, "accounts") || account.id === actor.userId) return false;
  if (!outranks(actor.role, account.teamRole)) return false;
  return (
    !["account.deactivate", "account.reactivate"].includes(action) || holds(actor.role, "admin")
  );
}

/**
 * Verify identity: the admin only, never on themselves, for an account that can still sign in or is
 * suspended (someone leaving or deactivated has nothing to get back into). The one who checks is the
 * one who resets a sign-in in auth's console, and a manager never probes an account's records
 * through the count.
 */
export function mayVerifyIdentity(
  actor: Actor,
  account: Pick<OperatorAccount, "id" | "teamRole" | "state">,
): boolean {
  return (
    holds(actor.role, "admin") &&
    account.id !== actor.userId &&
    outranks(actor.role, account.teamRole) &&
    (account.state === "active" || account.state === "suspended")
  );
}

/** What each state allows, least to most severe: someone leaving is theirs alone to cancel. */
const byState: Record<OperatorAccount["state"], AccountOperationAction[]> = {
  active: ["sessions.revoke", "account.suspend", "account.deactivate"],
  suspended: ["account.unsuspend", "account.deactivate"],
  deactivated: ["account.reactivate"],
  leaving: [],
};

/**
 * What this team member may do to this account now. Deactivate is listed while hubs wait to be
 * handed over (`handOver` says which), and refused until they are.
 */
export function availableAccountActions(
  account: Pick<OperatorAccount, "id" | "state" | "sessions" | "teamRole">,
  actor: Actor,
): AccountOperationAction[] {
  return byState[account.state].filter(
    (action) =>
      (action !== "sessions.revoke" || account.sessions > 0) && mayActOn(actor, account, action),
  );
}
