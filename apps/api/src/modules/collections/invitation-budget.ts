import { appError } from "../../common/errors/app-exception";
import { requestBudgetKey } from "../../common/middleware/request-budget";
import { readSecret } from "../../config/secret";
import type { Prisma } from "../../generated/prisma/client";

// Sharing emails (invitations, new shares and role changes) per account per UTC day: the 3-person
// cap is per collection, so on its own it doesn't bound sending, and every product shares one mail
// budget. Past the limit nothing is queued and the popup says to try again tomorrow.
const DAILY_SHARING_EMAILS = 10;

// Spends `emails` from today's allowance inside the transaction that queues them, so a refused batch
// queues nothing and counts nothing. The day's row outlives its day by one day.
export async function spendSharingEmails(
  tx: Prisma.TransactionClient,
  userId: string,
  emails: number,
) {
  if (emails <= 0) return;
  const secret = readSecret("BETTER_AUTH_SECRET") ?? "dev-better-auth-secret";
  const day = new Date().toISOString().slice(0, 10);
  const key = requestBudgetKey("invitation-emails", `${userId}:${day}`, secret).slice(0, 80);
  const [row] = await tx.$queryRaw<{ count: number }[]>`
    INSERT INTO request_budgets (key, count, expires_at)
    VALUES (${key}, ${emails}, date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '2 days')
    ON CONFLICT (key) DO UPDATE SET count = request_budgets.count + ${emails}
    RETURNING count`;
  if ((row?.count ?? 0) > DAILY_SHARING_EMAILS) throw appError("invitation_limit");
}
