import { publicOrigins } from "@ntumie/config/public-origins";
import type { InvitationPreview, TeamRole } from "@ntumie/types";
import { appError } from "../common/errors/app-exception";
import { emitEvent } from "../common/observability/telemetry";
import type { PrismaService } from "../database/prisma.service";
import type { Prisma, ServiceInvitation } from "../generated/prisma/client";
import { cancelInvitations, invitationDigest } from "./invitations";
import { ensureOfficialHub } from "./official-hub";
import { teamRoleOf } from "./team-policy";

type Db = Prisma.TransactionClient;

/**
 * An open team invitation for this token, or null: pending and unexpired, for an address whose
 * account (if it has one) is active and is the one invited, and still backed by the authority that
 * sent it (the unclaimed bootstrap for the admin's; for a manager's or moderator's, an inviter still
 * on the team).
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
    // bootstrap-admin sends it, each cancelling the earlier ones; it stands while nobody is the
    // admin.
    return !(await db.teamMember.count({
      where: { role: "admin", user: { accountState: "active" } },
    }));
  }
  // A manager's or moderator's: its inviter could send it when they did, so it stands while they're
  // still on the team, whatever their role since (the admin role moving on keeps it). Removing,
  // demoting or deactivating them withdraws what they sent.
  return Boolean(row.invitedById && (await teamRoleOf(db, row.invitedById)));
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
 * The invited address's own verified session accepts, and Ntumie gives the role: the first admin's
 * invitation also brings the ntumie. hub, made then if it's missing. Any other token, or another
 * account, is not found; someone already on the team is a conflict.
 */
export async function acceptTeamInvitation(prisma: PrismaService, userId: string, token: string) {
  const accepted = await prisma.withAuthority(() =>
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
  // The role is theirs either way; a hub that fails here is made at the next startup.
  if (accepted.role === "admin")
    await ensureOfficialHub(prisma, publicOrigins(process.env).webOrigin).then(
      (outcome) => emitEvent("official_hub.ensured", { outcome }),
      () => emitEvent("official_hub.failed", {}, "warn"),
    );
  return accepted;
}
