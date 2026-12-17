import { createHash, randomBytes } from "node:crypto";
import { publicOrigins } from "@ntumie/config/public-origins";
import { renderServiceInvitation } from "@ntumie/email";
import type { TeamRole } from "@ntumie/types";
import { isEmail } from "class-validator";
import { appError } from "../common/errors/app-exception";
import type { PrismaService } from "../database/prisma.service";
import { emailConfig } from "../email/config";
import { enqueueRenderedEmail } from "../email/outbox";
import type { Prisma, ServiceInvitation } from "../generated/prisma/client";

/** The team's invitations last 3 days (Decision Log, 16 December 2026). */
export const invitationLifetime = 3 * 86400_000;

/** An invitation still open past its expiry reads as expired; others keep their state. */
export function invitationState(row: Pick<ServiceInvitation, "state" | "expiresAt">) {
  return row.state === "pending" && row.expiresAt <= new Date() ? "expired" : row.state;
}
export function normalizedEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !isEmail(email)) throw appError("bad_request");
  return email;
}
export async function queueInvitation(tx: Prisma.TransactionClient, invite: ServiceInvitation) {
  const token = randomBytes(32).toString("base64url");
  await tx.serviceInvitation.update({
    where: { id: invite.id },
    data: { tokenHash: invitationDigest(token) },
  });
  const config = emailConfig();
  const origin = new URL(publicOrigins(process.env).webOrigin);
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password)
    throw appError("service_unavailable");
  const inviter = invite.invitedById
    ? await tx.user.findUnique({ where: { id: invite.invitedById }, select: { name: true } })
    : null;
  const rendered = await renderServiceInvitation({
    role: invite.role as TeamRole,
    inviterName: inviter?.name,
    invitationUrl: new URL(`/invitations/accept#token=${token}`, origin).href,
    supportUrl: config.supportUrl,
    recipient: invite.email,
  });
  const mail = await enqueueRenderedEmail(tx, {
    secret: config.secret,
    suppressionSecret: config.suppressionSecret,
    to: invite.email,
    identifier: `service-invitation:${invite.id}`,
    rendered,
    expiresAt: invite.expiresAt,
  });
  return tx.serviceInvitation.update({ where: { id: invite.id }, data: { deliveryId: mail.id } });
}
export async function cancelInvitations(
  tx: Prisma.TransactionClient,
  where: Prisma.ServiceInvitationWhereInput,
) {
  const pending = await tx.serviceInvitation.findMany({
    where: { AND: [{ state: "pending" }, where] },
    select: { id: true, deliveryId: true },
  });
  if (!pending.length) return;
  await tx.emailOutbox.updateMany({
    where: {
      id: { in: pending.flatMap((i) => (i.deliveryId ? [i.deliveryId] : [])) },
      state: "pending",
    },
    data: { state: "cancelled", payload: null },
  });
  await tx.serviceInvitation.updateMany({
    where: { id: { in: pending.map((i) => i.id) } },
    data: { state: "cancelled", version: { increment: 1 } },
  });
}
export async function invalidateAccountInvitations(
  tx: Prisma.TransactionClient,
  userId: string,
  email: string,
) {
  await cancelInvitations(tx, {
    OR: [{ inviteeUserId: userId }, { email }, { invitedById: userId }],
  });
}

// Startup prepares the admin's invitation to the ntumie. account's address; it never creates users
// or role grants. It sends nothing while that account is an admin or its invitation waits, so a
// restart doesn't re-send; one that lapsed unaccepted, or a bootstrap left from another address,
// is replaced. Recovery (an operator's command, to any address) needs no active admin at all.
export async function prepareAdminInvitation(
  prisma: PrismaService,
  address: string,
  recovery = false,
  authority = "startup",
) {
  const email = normalizedEmail(address);
  return prisma.withAuthority(() =>
    prisma.$transaction(async (tx) => {
      // Replicas start together: one prepares it, the next sees what it did.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-bootstrap'))`;
      const bootstrap = await tx.adminBootstrap.findUnique({ where: { id: 1 } });
      if (recovery) {
        if (
          await tx.teamMember.count({ where: { role: "admin", user: { accountState: "active" } } })
        )
          throw appError("conflict");
      } else {
        if (await tx.teamMember.count({ where: { role: "admin", user: { email } } }))
          return { created: false, id: bootstrap?.invitationId ?? null };
        const sent =
          bootstrap &&
          !bootstrap.claimedAt &&
          (await tx.serviceInvitation.findUnique({
            where: { id: bootstrap.invitationId },
            select: { email: true, state: true, expiresAt: true },
          }));
        if (sent && sent.email === email && invitationState(sent) === "pending")
          return { created: false, id: bootstrap.invitationId };
      }
      const user = await tx.user.findUnique({ where: { email } });
      if (user && user.accountState !== "active") throw appError("forbidden");
      await cancelInvitations(tx, { OR: [{ role: "admin" }, { email }] });
      const invite = await tx.serviceInvitation.create({
        data: {
          role: "admin",
          email,
          inviteeUserId: user?.id,
          expiresAt: new Date(Date.now() + invitationLifetime),
        },
      });
      await queueInvitation(tx, invite);
      await tx.adminBootstrap.upsert({
        where: { id: 1 },
        create: { id: 1, invitationId: invite.id },
        update: { invitationId: invite.id, claimedById: null, claimedAt: null },
      });
      await tx.auditLog.create({
        data: {
          category: "operation",
          actorKind: "deployment",
          authority,
          action: recovery ? "admin.recovery_invited" : "admin.bootstrap_invited",
          invitationId: invite.id,
          targetUserId: user?.id,
          reason: "access_administration",
          outcome: "success",
        },
      });
      return { created: true, id: invite.id };
    }),
  );
}

export const invitationDigest = (token: string) =>
  createHash("sha256").update(`service-invitation:v1:${token}`).digest("hex");
