import { readSecret } from "../config/secret";
import type { Prisma } from "../generated/prisma/client";
import { appError } from "./errors/app-exception";
import { requestBudgetKey } from "./middleware/request-budget";

// Spends `amount` from one account's allowance for the UTC day, inside the transaction that does the
// work, so a refused request counts nothing. Past `limit` it throws `refusal`. The day's row outlives
// its day by one day.
export async function spendDailyBudget(
  tx: Prisma.TransactionClient,
  scope: string,
  userId: string,
  amount: number,
  limit: number,
  refusal: "invitation_limit" | "hub_limit",
) {
  if (amount <= 0) return;
  const secret = readSecret("BETTER_AUTH_SECRET") ?? "dev-better-auth-secret";
  const day = new Date().toISOString().slice(0, 10);
  const key = requestBudgetKey(scope, `${userId}:${day}`, secret).slice(0, 80);
  const [row] = await tx.$queryRaw<{ count: number }[]>`
    INSERT INTO request_budgets (key, count, expires_at)
    VALUES (${key}, ${amount}, date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '2 days')
    ON CONFLICT (key) DO UPDATE SET count = request_budgets.count + ${amount}
    RETURNING count`;
  if ((row?.count ?? 0) > limit) throw appError(refusal);
}
