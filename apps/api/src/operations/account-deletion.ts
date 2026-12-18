import { emitEvent } from "../common/observability/telemetry";
import { serverSecret } from "../config/secret";
import { authorityContext } from "../database/authority-context";
import type { PrismaService } from "../database/prisma.service";
import type { Prisma } from "../generated/prisma/client";
import { revokeAccountAccess } from "../sessions/revoke-account";
import type { SignInClient, Visitor } from "../signin/client";

/**
 * How long Leave Ntumie and the admin's Deactivate wait before the person's data is deleted: within
 * it the person cancels Leave by signing in, or the admin reactivates them.
 */
export const deletionWaitMs = 30 * 24 * 60 * 60 * 1000;

/** The job's own calls to auth, which have no visitor behind them. */
const maintenance: Visitor = { ip: "127.0.0.1", agent: "account-maintenance" };
/** Retries of a removal at auth wait longer each time, up to a day. */
const retryAfterMs = (attempts: number) => Math.min(2 ** attempts * 60_000, 86_400_000);

/**
 * A person's comments go with them: their words are theirs. As when they delete one themselves, a
 * question others answered stays as a "[deleted]" placeholder for the replies (no longer the team's
 * hidden comment, which the placeholder replaces); the rest are deleted.
 */
async function eraseComments(tx: Prisma.TransactionClient, userId: string) {
  await tx.collectionComment.deleteMany({
    where: { authorUserId: userId, parentId: { not: null } },
  });
  await tx.collectionComment.updateMany({
    where: { authorUserId: userId, replies: { some: {} } },
    data: {
      state: "deleted",
      body: "[deleted]",
      hiddenByTeam: false,
      accepted: false,
      pinnedAt: null,
      version: { increment: 1 },
    },
  });
  await tx.collectionComment.deleteMany({ where: { authorUserId: userId, replies: { none: {} } } });
}

/**
 * The deletion job: accounts whose 30 days after Leave or Deactivate are over are deleted. At most 25
 * a run, each in its own authority transaction that locks the person and checks again, so a
 * reactivation or a cancelled Leave that won the race keeps them. Their access goes first (sessions,
 * the team, every invitation they sent or were sent), then their comments (`eraseComments`), then the
 * person, whose foreign keys remove what is theirs (their profile, settings, hubs and collections)
 * and leave what they added to others' hubs (links, sections, collections) without a name. Their account at auth is queued in `pending_removals`, in the same
 * transaction, for `retryRemovals`. Each deletion is recorded as a deployment operation.
 */
export async function deleteDueAccounts(prisma: PrismaService, at = new Date()) {
  const due = await prisma.user.findMany({
    where: { accountState: "inactive", deletionScheduledFor: { lte: at } },
    select: { id: true },
    orderBy: [{ deletionScheduledFor: "asc" }, { id: "asc" }],
    take: 25,
  });
  let deleted = 0;
  let failed = 0;
  // One account that fails to delete never stops the others, nor the rest of the maintenance run.
  for (const { id } of due) await deleteOne(id).catch(() => failed++);
  if (deleted) emitEvent("accounts.deleted", { "rows.count": deleted });
  if (failed) emitEvent("accounts.deletion_failed", { "rows.count": failed }, "warn");
  return deleted;

  function deleteOne(id: string) {
    return prisma.withAuthority(async () => {
      const tx = authorityContext.getStore();
      if (!tx) throw new Error("Missing authority transaction");
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${id}::uuid FOR UPDATE`;
      const person = await tx.user.findUnique({
        where: { id },
        select: {
          email: true,
          authSubject: true,
          accountState: true,
          selfDeactivated: true,
          deletionScheduledFor: true,
        },
      });
      if (
        person?.accountState !== "inactive" ||
        !person.deletionScheduledFor ||
        person.deletionScheduledFor > at
      )
        return;
      await revokeAccountAccess(tx, id, person.email, serverSecret(), { withdrawSent: true });
      if (person.authSubject)
        await tx.pendingRemoval.upsert({
          where: { authSubject: person.authSubject },
          create: { authSubject: person.authSubject },
          update: {},
        });
      await eraseComments(tx, id);
      await tx.user.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          category: "operation",
          actorKind: "deployment",
          authority: "account-maintenance",
          targetUserId: id,
          action: "account.deleted",
          outcome: "success",
          beforeState: person.selfDeactivated ? "leaving" : "deactivated",
          afterState: "deleted",
        },
      });
      deleted++;
    });
  }
}

/**
 * Removes at auth the accounts deleted here, retried with a growing wait until auth answers: it
 * answers the same for an account already gone, so a retry is safe. Until then a sign-in with that
 * account is refused (sign-in.service.ts), so nobody comes back as a new, empty person. Without a
 * sign-in service configured the queue waits.
 */
export async function retryRemovals(
  prisma: PrismaService,
  client: SignInClient | null,
  at = new Date(),
) {
  if (!client) return 0;
  const due = await prisma.pendingRemoval.findMany({
    where: { nextAttemptAt: { lte: at } },
    orderBy: [{ nextAttemptAt: "asc" }, { authSubject: "asc" }],
    take: 25,
  });
  let removed = 0;
  for (const { authSubject, attempts } of due) {
    try {
      await client.removePerson(maintenance, authSubject);
    } catch {
      await prisma.pendingRemoval.update({
        where: { authSubject },
        data: {
          attempts: attempts + 1,
          nextAttemptAt: new Date(at.getTime() + retryAfterMs(attempts + 1)),
        },
      });
      emitEvent("accounts.removal_retried", { "rows.count": attempts + 1 }, "warn");
      continue;
    }
    await prisma.pendingRemoval.delete({ where: { authSubject } });
    removed++;
  }
  return removed;
}
