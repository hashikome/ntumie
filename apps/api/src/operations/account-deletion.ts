import { readSecret } from "../config/secret";
import type { Prisma } from "../generated/prisma/client";
import { revokeAccountAccess } from "../sessions/revoke-account";

/**
 * Deletes a person's Ntumie data at once: their access first (sessions, grants, invitations), then
 * the person, whose foreign keys remove what they own (their hubs, collections and records) and set
 * null where they contributed to others' hubs, so no identity is kept. The caller holds the
 * authority lock, has checked that the person may go (no hub to hand over, not the admin), audits
 * it, and deletes their account at auth after this commits, with the ID at auth this returns.
 */
export async function deleteAccountData(tx: Prisma.TransactionClient, userId: string) {
  const account = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, authSubject: true, accountState: true, operationsVersion: true },
  });
  await revokeAccountAccess(
    tx,
    userId,
    account.email,
    readSecret("BETTER_AUTH_SECRET") ?? "dev-better-auth-secret",
  );
  await tx.user.delete({ where: { id: userId } });
  return account;
}
