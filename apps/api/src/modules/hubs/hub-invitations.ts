import type { HubMemberRole, HubRole } from "@ntumie/types";
import { recordAudit } from "../../common/audit";
import { emailConfig } from "../../email/config";
import { cancelQueuedEmails } from "../../email/outbox";
import type { Prisma } from "../../generated/prisma/client";
import { memberRole, runsHub } from "./current-hub";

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

// The owner invites anyone; a manager invites (and resends or revokes) editors only.
export const mayInvite = (actor: HubRole, role: HubMemberRole) =>
  actor === "owner" || (runsHub(actor) && role === "editor");

/** Withdraw an invitation the actor may revoke: its link stops working, an unsent email is
 * cancelled, and it is audited. */
export async function revokeHubInvitation(
  tx: Prisma.TransactionClient,
  hubId: string,
  actorUserId: string,
  invitation: { id: string; role: string },
) {
  await tx.hubInvitation.delete({ where: { id: invitation.id } });
  await cancelQueuedEmails(tx, emailConfig().secret, [hubInvitationMail(invitation.id)]);
  await recordAudit(tx, {
    hubId,
    actorUserId,
    action: "hub.member_invitation_revoked",
    role: memberRole(invitation.role),
  });
}
