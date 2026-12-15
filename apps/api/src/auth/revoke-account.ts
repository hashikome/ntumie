import { cancelQueuedEmails } from "../email/outbox";
import type { Prisma } from "../generated/prisma/client";
import { cancelCollectionInvitationsFrom } from "../modules/collections/share-mail";
import { cancelHubInvitationsFrom } from "../modules/hubs/hub-invitations";
import { invalidateAccountInvitations } from "../operations/invitations";
import { handoverIdentifiers } from "./handover-proofs";
import { invalidateSecurityChallenges } from "./security-handler";

// Caller holds the auth authority lock. Proofs and delivery are revoked together.
export async function revokeAccountAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  address: string,
  secret: string,
) {
  await invalidateSecurityChallenges(tx, userId);
  const intent = await tx.emailChangeIntent.findUnique({ where: { userId } });
  const lifecycleProofs = await tx.verification.findMany({
    where: { identifier: { startsWith: `account-action:${userId}:` } },
    select: { identifier: true },
  });
  const identifiers = [
    ...lifecycleProofs.map((proof) => proof.identifier),
    `sign-in-otp-${address}`,
    `email-verification-otp-${address}`,
    ...(intent ? Object.values(handoverIdentifiers(secret, intent)) : []),
  ];
  await tx.verification.deleteMany({ where: { identifier: { in: identifiers } } });
  await cancelQueuedEmails(tx, secret, identifiers);
  await tx.emailChangeIntent.deleteMany({ where: { userId } });
  await tx.session.deleteMany({ where: { userId } });
  await tx.operatorGrant.deleteMany({ where: { userId } });
  await tx.adminGrant.deleteMany({ where: { userId } });
  await invalidateAccountInvitations(tx, userId, address);
  await cancelHubInvitationsFrom(tx, userId, secret);
  await cancelCollectionInvitationsFrom(tx, userId, secret);
}
