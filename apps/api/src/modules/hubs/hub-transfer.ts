import { createHash } from "node:crypto";
import { recordAudit } from "../../common/audit";
import { emailConfig } from "../../email/config";
import { emailKey } from "../../email/outbox";
import type { Prisma } from "../../generated/prisma/client";

type Tx = Prisma.TransactionClient;

export const hashTransferToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
/** The outbox identifier of a hub's transfer email: a new transfer replaces one still waiting. */
export const transferMail = (hubId: string) => `hub-transfer:${hubId}`;

/**
 * End the hub's waiting transfer, if there is one (and, given `onlyTo`, only if it goes to that
 * person): its link stops working, an email still waiting to go is cancelled, and it is audited as
 * cancelled by the actor. Called under the hub's row lock: Cancel, deleting the hub, and the target
 * no longer being a manager (a role change, removal or leaving: the transfer lapses).
 */
export async function endTransfer(tx: Tx, hubId: string, actorUserId: string, onlyTo?: string) {
  const transfer = await tx.hubTransfer.findUnique({ where: { hubId } });
  if (!transfer || (onlyTo && transfer.toUserId !== onlyTo)) return null;
  await tx.hubTransfer.delete({ where: { hubId } });
  const { secret } = emailConfig();
  await tx.emailOutbox.updateMany({
    where: { challengeKey: emailKey(secret, "challenge", transferMail(hubId)), state: "pending" },
    data: { state: "cancelled", payload: null },
  });
  await recordAudit(tx, {
    hubId,
    actorUserId,
    targetUserId: transfer.toUserId,
    action: "hub.transfer_cancelled",
  });
  return transfer;
}
