import { cancelQueuedEmails } from "../../email/outbox";
import type { Prisma } from "../../generated/prisma/client";

/** The outbox identifier of a hub invitation's email: sending it again replaces one still waiting. */
export const hubInvitationMail = (invitationId: string) => `hub-invitation:${invitationId}`;

/**
 * Cancel every waiting hub invitation this account sent last, and its unsent email: its access is
 * being revoked, and an invitation it could no longer send must not bring anyone in.
 */
export async function cancelHubInvitationsFrom(
  tx: Prisma.TransactionClient,
  userId: string,
  secret: string,
) {
  const sent = await tx.hubInvitation.findMany({
    where: { invitedById: userId },
    select: { id: true },
  });
  const ids = sent.map((invitation) => invitation.id);
  await tx.hubInvitation.deleteMany({ where: { id: { in: ids } } });
  await cancelQueuedEmails(tx, secret, ids.map(hubInvitationMail));
}
