import type { Prisma } from "../generated/prisma/client";
import { cancelCollectionInvitationsFrom } from "../modules/collections/share-mail";
import { cancelHubInvitationsFrom } from "../modules/hubs/hub-invitations";
import { invalidateAccountInvitations } from "../operations/invitations";

/**
 * Takes away everything a person could still do here: their sessions, their operator and admin
 * grants, and the invitations they sent or were sent. The caller holds the authority lock. Their
 * session at auth is left to expire: a person without access gets no session here again.
 */
export async function revokeAccountAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  address: string,
  secret: string,
) {
  await tx.userSession.deleteMany({ where: { userId } });
  await tx.operatorGrant.deleteMany({ where: { userId } });
  await tx.adminGrant.deleteMany({ where: { userId } });
  await invalidateAccountInvitations(tx, userId, address);
  await cancelHubInvitationsFrom(tx, userId, secret);
  await cancelCollectionInvitationsFrom(tx, userId, secret);
}
