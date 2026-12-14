import { renderCollectionInvitation } from "@ntumie/email";
import { emailConfig } from "../../email/config";
import { emailKey, enqueueRenderedEmail } from "../../email/outbox";
import type { Prisma } from "../../generated/prisma/client";

// The email that tells a person a collection was shared with them: an account gets the collection's
// address, an invitation its link with the token (the only place the token travels).

export const invitationMail = (invitationId: string) => `collection-invitation:${invitationId}`;

export async function queueShareMail(
  tx: Prisma.TransactionClient,
  input: {
    to: string;
    /** `collection-share:<collection>:<user>`, or an invitation's own. */
    identifier: string;
    collectionUrl: string;
    collectionTitle: string;
    role: "viewer" | "contributor";
    message?: string | null;
    inviter: { name: string; email: string };
    expiresAt: Date;
  },
) {
  const config = emailConfig();
  const rendered = await renderCollectionInvitation({
    inviterName: input.inviter.name,
    collectionTitle: input.collectionTitle,
    role: input.role,
    message: input.message,
    collectionUrl: input.collectionUrl,
    supportUrl: config.supportUrl,
    recipient: input.to,
  });
  return enqueueRenderedEmail(tx, {
    secret: config.secret,
    suppressionSecret: config.suppressionSecret,
    to: input.to,
    identifier: input.identifier,
    rendered,
    expiresAt: input.expiresAt,
    replyTo: input.inviter.email,
  });
}

/** Cancels the unsent emails of these invitations; returns how many there were. */
export async function cancelInvitationMail(tx: Prisma.TransactionClient, invitationIds: string[]) {
  if (!invitationIds.length) return 0;
  const { secret } = emailConfig();
  const cancelled = await tx.emailOutbox.updateMany({
    where: {
      challengeKey: {
        in: invitationIds.map((id) => emailKey(secret, "challenge", invitationMail(id))),
      },
      state: "pending",
    },
    data: { state: "cancelled", payload: null },
  });
  return cancelled.count;
}
