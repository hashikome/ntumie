import { createHash, randomBytes } from "node:crypto";
import { publicOrigins } from "@ntumie/config/public-origins";
import { renderServiceInvitation } from "@ntumie/email";
import type { TeamRole } from "@ntumie/types";
import { isEmail } from "class-validator";
import { appError } from "../common/errors/app-exception";
import { invitationLifetime } from "../common/invitations";
import type { PrismaService } from "../database/prisma.service";
import { emailConfig } from "../email/config";
import { enqueueRenderedEmail } from "../email/outbox";
import type { Prisma, ServiceInvitation } from "../generated/prisma/client";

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
    ? await tx.user.findUnique({
        where: { id: invite.invitedById },
        select: { name: true, teamMember: { select: { role: true } } },
      })
    : null;
  const rendered = await renderServiceInvitation({
    role: invite.role as TeamRole,
    inviterName: inviter?.name,
    inviterIsManager: inviter?.teamMember?.role === "manager",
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
  { withdrawSent }: { withdrawSent: boolean },
) {
  await cancelInvitations(tx, {
    OR: [{ inviteeUserId: userId }, { email }, ...(withdrawSent ? [{ invitedById: userId }] : [])],
  });
}

// bootstrap-admin EMAIL, at the server, is the only way to the first admin: it invites that address
// while nobody is the admin, and refuses once someone is. It never creates users or role grants.
// The same address with its invitation still waiting gets it again, a new expiry; another address
// replaces it.
export async function prepareAdminInvitation(
  prisma: PrismaService,
  address: string,
  authority: string,
) {
  const email = normalizedEmail(address);
  return prisma.withAuthority(() =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-bootstrap'))`;
      if (await tx.teamMember.count({ where: { role: "admin" } })) throw appError("conflict");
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
      await tx.auditLog.create({
        data: {
          category: "operation",
          actorKind: "deployment",
          authority,
          action: "admin.bootstrap_invited",
          invitationId: invite.id,
          targetUserId: user?.id,
          outcome: "success",
        },
      });
      return { created: true, id: invite.id };
    }),
  );
}

export const invitationDigest = (token: string) =>
  createHash("sha256").update(`service-invitation:v1:${token}`).digest("hex");
