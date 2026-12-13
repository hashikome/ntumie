import type { Prisma } from "../generated/prisma/client";

// Ntumie's mail other than codes shares one daily allowance (EMAIL_DAILY_SHARE) of the provider budget
// every product and the sign-in service draw on (workspace backlog/messaging-delivery.md). Contact
// support and feedback keep a reserve of it: they never wait behind invitations, and past the reserve
// they are refused, so nothing can spend the allowance that sign-in codes depend on.
export const SUPPORT_DAILY_RESERVE = 5;

// The UTC day's counter for one kind of mail; the row outlives its day by one day.
export async function spendToday(
  tx: Prisma.TransactionClient,
  kind: "mail" | "support",
): Promise<number> {
  const key = `email-daily-${kind}:${new Date().toISOString().slice(0, 10)}`;
  const [row] = await tx.$queryRaw<{ count: number }[]>`
    INSERT INTO request_budgets (key, count, expires_at)
    VALUES (${key}, 1, date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' + interval '2 days')
    ON CONFLICT (key) DO UPDATE SET count = request_budgets.count + 1
    RETURNING count`;
  return row?.count ?? 0;
}
