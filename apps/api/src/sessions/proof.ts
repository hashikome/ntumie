import { appError } from "../common/errors/app-exception";
import type { AuthUser } from "../common/interfaces/auth-user.interface";
import type { Prisma } from "../generated/prisma/client";
import { CHANGES_MS } from "./sessions";

/**
 * Whether a session proved its person within the last 10 minutes: a sign-in with a passkey or the
 * authenticator, a new account's set-up, or Confirm it's you (ADR-0080). A password alone never does.
 */
export const provedRecently = (verifiedAt: Date | null | undefined, now = Date.now()) =>
  verifiedAt != null && verifiedAt.getTime() > now - CHANGES_MS;

/**
 * Refuses with `confirm_required` unless the person's session proved them recently: the actions
 * that take something away or hand it over (a hub's people, hiding or deleting a hub, removing
 * someone's access, the team's actions) ask Confirm it's you first.
 */
export async function requireRecentProof(
  db: { userSession: Prisma.TransactionClient["userSession"] },
  actor: AuthUser,
) {
  const session = actor.sessionId
    ? await db.userSession.findFirst({
        where: { id: actor.sessionId, userId: actor.userId },
        select: { verifiedAt: true },
      })
    : null;
  if (!provedRecently(session?.verifiedAt)) throw appError("confirm_required");
}
