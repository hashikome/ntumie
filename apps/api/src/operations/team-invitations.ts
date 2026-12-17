import type { InvitationPreview, TeamRole } from "@ntumie/types";
import { appError } from "../common/errors/app-exception";
import type { PrismaService } from "../database/prisma.service";
import type { Prisma, ServiceInvitation } from "../generated/prisma/client";
import { cancelInvitations, invitationDigest } from "./invitations";
import { outranks, teamRoleOf } from "./team-policy";

type Db = Prisma.TransactionClient;

/**
 * An open team invitation for this token, or null: pending and unexpired, for an address whose
 * account (if it has one) is active and is the one invited, and still backed by the authority that
 * sent it (the unclaimed bootstrap for the admin's; for a manager's or moderator's, an inviter still
 * above that role).
 */
async function openInvitation(db: Db, token: string) {
  const row = await db.serviceInvitation.findUnique({
    where: { tokenHash: invitationDigest(token) },
  });
  if (row?.state !== "pending" || row.expiresAt <= new Date()) return null;
  const account = await db.user.findUnique({
    where: { email: row.email },
    select: { id: true, accountState: true },
  });
  if (
    (account && account.accountState !== "active") ||
    (row.inviteeUserId && row.inviteeUserId !== account?.id)
  )
    return null;
  return (await backed(db, row)) ? { row, account } : null;
}

async function backed(db: Db, row: ServiceInvitation) {
  if (row.role === "admin") {
    // Only the current startup (or recovery) invitation, unclaimed: it goes only to the ntumie.
    // account's address, or, by recovery, to one an operator typed with no active admin.
    const bootstrap = await db.adminBootstrap.findUnique({ where: { id: 1 } });
    return bootstrap?.invitationId === row.id && !bootstrap.claimedAt;
  }
  // A manager's or moderator's: its inviter is still on the team and above that role.
  return Boolean(
    row.invitedById && outranks(await teamRoleOf(db, row.invitedById), row.role as TeamRole),
  );
}

/** What a team invitation's card shows; null for any token that isn't an open one. */
export async function previewTeamInvitation(
  prisma: PrismaService,
  token: string,
): Promise<InvitationPreview | null> {
  const open = await openInvitation(prisma, token);
  if (!open) return null;
  const inviter = open.row.invitedById
    ? await prisma.user.findUnique({ where: { id: open.row.invitedById }, select: { name: true } })
    : null;
  return {
    kind: "team",
    email: open.row.email,
    role: open.row.role,
    invitedBy: inviter?.name || null,
    hub: null,
    account: Boolean(open.account),
  };
}

/**
 * The invited address's own verified session accepts, and Ntumie gives the role: the admin's
 * startup invitation claims the bootstrap; each gives its role on the team. Any other token, or
 * another account, is not found; someone already on the team is a conflict.
 */
export async function acceptTeamInvitation(prisma: PrismaService, userId: string, token: string) {
  return prisma.withAuthority(() =>
    prisma.$transaction(async (tx) => {
      // The row is locked first, so of two accepts of one token the second finds it spent.
      await tx.$queryRaw`
        SELECT id FROM service_invitations WHERE token_hash = ${invitationDigest(token)} FOR UPDATE`;
      const open = await openInvitation(tx, token);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { email: true, emailVerified: true },
      });
      if (!open || !user.emailVerified || open.row.email !== user.email.toLowerCase())
        throw appError("not_found");
      const { row } = open;
      if (await tx.teamMember.findUnique({ where: { userId } })) throw appError("conflict");
      // There is one admin.
      if (row.role === "admin" && (await tx.teamMember.count({ where: { role: "admin" } })))
        throw appError("conflict");
      await tx.teamMember.create({ data: { userId, role: row.role, invitationId: row.id } });
      if (row.role === "admin")
        await tx.adminBootstrap.update({
          where: { id: 1 },
          data: { claimedById: userId, claimedAt: new Date() },
        });
      await tx.user.update({
        where: { id: userId },
        data: { operationsVersion: { increment: 1 } },
      });
      // Its email, if still queued, never goes; then the invitation is spent.
      await cancelInvitations(tx, { id: row.id });
      await tx.serviceInvitation.update({
        where: { id: row.id },
        data: { state: "accepted", acceptedById: userId, inviteeUserId: userId },
      });
      await tx.auditLog.create({
        data: {
          category: "operation",
          actorKind: "user",
          actorUserId: userId,
          invitationId: row.id,
          targetUserId: userId,
          action: "invitation.accepted",
          beforeState: "pending",
          afterState: "accepted",
          resultVersion: row.version + 1,
          outcome: "success",
        },
      });
      return { role: row.role as TeamRole };
    }),
  );
}
