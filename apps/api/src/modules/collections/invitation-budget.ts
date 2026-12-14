import { spendDailyBudget } from "../../common/daily-budget";
import type { Prisma } from "../../generated/prisma/client";

// Sharing emails (invitations, new shares and role changes) per account per UTC day: nothing else
// bounds how many people one account invites, and every product shares one mail budget. Past the
// limit nothing is queued and the popup says to try again tomorrow.
const DAILY_SHARING_EMAILS = 10;

// Spends `emails` from today's allowance inside the transaction that queues them, so a refused batch
// queues nothing and counts nothing.
export function spendSharingEmails(tx: Prisma.TransactionClient, userId: string, emails: number) {
  return spendDailyBudget(
    tx,
    "invitation-emails",
    userId,
    emails,
    DAILY_SHARING_EMAILS,
    "invitation_limit",
  );
}
