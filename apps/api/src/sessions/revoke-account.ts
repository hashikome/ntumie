import type { Prisma } from "../generated/prisma/client";
import { cancelCollectionInvitationsFrom } from "../modules/collections/share-mail";
import { cancelHubInvitationsFrom } from "../modules/hubs/hub-invitations";
import { invalidateAccountInvitations } from "../operations/invitations";

/**
 * Takes away everything a person could still do here: their sessions, their place on the team, and
 * the invitations they were sent. The caller holds the authority lock. Their session at auth is left
 * to expire: a person without access gets no session here again.
 *
 * What they sent goes too when the team takes their access away (`withdrawSent`); someone who leaves
 * keeps theirs standing, as they can cancel their leaving within 30 days.
 */
export async function revokeAccountAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  address: string,
  secret: string,
  { withdrawSent }: { withdrawSent: boolean },
) {
  await tx.userSession.deleteMany({ where: { userId } });
  await tx.teamMember.deleteMany({ where: { userId } });
  await invalidateAccountInvitations(tx, userId, address, { withdrawSent });
  if (!withdrawSent) return;
  await cancelHubInvitationsFrom(tx, userId, secret);
  await cancelCollectionInvitationsFrom(tx, userId, secret);
}
