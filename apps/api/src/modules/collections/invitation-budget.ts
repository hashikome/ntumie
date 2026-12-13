import { appError } from "../../common/errors/app-exception";
import { requestBudgetKey } from "../../common/middleware/request-budget";
import { readSecret } from "../../config/secret";
import type { Prisma } from "../../generated/prisma/client";

// Invitation emails per account per day (Paul, 13 December 2026, via the workspace session): the
// 3-person cap is per collection, so on its own it doesn't bound sending, and every product shares
// one mail budget. Past the limit nothing is queued and the popup says to try again tomorrow.
const DAILY_INVITATION_EMAILS = 10;

// Spends `emails` from today's allowance inside the transaction that queues them, so a refused batch
// queues nothing and counts nothing.
export async function spendInvitationEmails(
  tx: Prisma.TransactionClient,
  userId: string,
  emails: number,
) {
  if (emails <= 0) return;
  const secret = readSecret("BETTER_AUTH_SECRET") ?? "dev-better-auth-secret";
  const key = requestBudgetKey("invitation-emails", userId, secret).slice(0, 80);
  const [row] = await tx.$queryRaw<{ count: number }[]>`
    INSERT INTO request_budgets (key, count, expires_at)
    VALUES (${key}, ${emails}, now() + interval '1 day')
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN request_budgets.expires_at <= now() THEN ${emails}
                   ELSE request_budgets.count + ${emails} END,
      expires_at = CASE WHEN request_budgets.expires_at <= now() THEN now() + interval '1 day'
                        ELSE request_budgets.expires_at END
    RETURNING count`;
  if ((row?.count ?? 0) > DAILY_INVITATION_EMAILS) throw appError("invitation_limit");
}
