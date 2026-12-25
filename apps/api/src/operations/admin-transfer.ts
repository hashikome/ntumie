import type { PrismaService } from "../database/prisma.service";
import { cancelInvitations } from "./invitations";
import { officialIds } from "./official-guides";

export type AdminTransfer = { from: string; to: string } | null;

/** Why transfer-admin refused, in words the command prints as they are. */
export class AdminTransferRefused extends Error {}

/**
 * transfer-admin EMAIL, at the server only: the admin role and the ntumie. hub move to someone
 * already on the team (a manager or moderator) whose sign-in is set up. The old admin keeps their
 * own hubs, stays on the team as a manager, and is signed out everywhere. Null when that person is
 * already the admin. Audited as the deployment's act.
 */
export async function transferAdmin(
  prisma: PrismaService,
  address: string,
  authority: string,
): Promise<AdminTransfer> {
  const email = address.trim().toLowerCase();
  return prisma.withAuthority(() =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-bootstrap'))`;
      const admin = await tx.teamMember.findFirst({ where: { role: "admin" } });
      if (!admin)
        throw new AdminTransferRefused("Ntumie has no admin yet: run bootstrap-admin EMAIL.");
      const to = await tx.user.findUnique({
        where: { email },
        select: { id: true, accountState: true, authSubject: true, teamMember: true },
      });
      if (!to) throw new AdminTransferRefused(`No account uses ${email}.`);
      if (!to.teamMember)
        throw new AdminTransferRefused(
          `${email} isn't on the team: invite them in Manage › Team first.`,
        );
      if (to.accountState !== "active")
        throw new AdminTransferRefused(`${email}'s account isn't active.`);
      if (!to.authSubject)
        throw new AdminTransferRefused(`${email} hasn't set up their sign-in yet.`);
      if (to.id === admin.userId) return null;
      // One admin at a time (team_members_one_admin): the old one steps down first.
      await tx.teamMember.update({ where: { userId: admin.userId }, data: { role: "manager" } });
      await tx.teamMember.update({ where: { userId: to.id }, data: { role: "admin" } });
      for (const userId of [admin.userId, to.id])
        await tx.user.update({
          where: { id: userId },
          data: { operationsVersion: { increment: 1 } },
        });
      await tx.userSession.deleteMany({ where: { userId: admin.userId } });
      // The old admin's invitations stand: they had the role when they sent them, and the new
      // admin withdraws any they don't want.
      await cancelInvitations(tx, { role: "admin" });
      // The ntumie. hub goes with the role; the new owner is no longer one of its members, nor a
      // subscriber (a hub's own people don't subscribe to it).
      const hub = await tx.hub.findUnique({ where: { id: officialIds.hub }, select: { id: true } });
      if (hub) {
        await tx.hubTransfer.deleteMany({ where: { hubId: hub.id } });
        await tx.hubMember.deleteMany({ where: { hubId: hub.id, userId: to.id } });
        await tx.hubSubscription.deleteMany({ where: { hubId: hub.id, userId: to.id } });
        await tx.hub.update({
          where: { id: hub.id },
          data: { ownerUserId: to.id, ownerSince: new Date() },
        });
      }
      await tx.auditLog.create({
        data: {
          category: "operation",
          actorKind: "deployment",
          authority,
          action: "admin.transferred",
          targetUserId: to.id,
          beforeState: admin.userId,
          afterState: to.id,
          outcome: "success",
        },
      });
      return { from: admin.userId, to: to.id };
    }),
  );
}
