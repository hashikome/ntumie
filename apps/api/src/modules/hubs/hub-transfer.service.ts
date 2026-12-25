import { Injectable } from "@nestjs/common";
import { renderHubTransfer } from "@ntumie/email";
import type { AcceptHubInvitationResult, InvitationPreview } from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { spendSharingEmails } from "../../common/sharing-emails";
import { emailConfig } from "../../email/config";
import { enqueueRenderedEmail } from "../../email/outbox";
import { officialIds } from "../../operations/official-guides";
import { hubRole, lockHubAs, ownsHub } from "./current-hub";
import { hashHubToken, hubAcceptUrl, newHubToken } from "./hub-email-link";
import { endTransfer, transferMail } from "./hub-transfer";
import { readOnlyCollection } from "./plan";

/** A manager can be given the hub once they have been one this long (prototype WEEK_OK). */
const transferAfterDays = 7;

/**
 * Handing a hub to one of its managers (ADR-0079): only its owner starts or cancels a transfer, to a
 * manager of at least 7 days, who accepts it from the email with their own session. At most one
 * waits per hub, with no expiry; it lapses when the target stops being a manager (HubPeopleService
 * ends it under the same lock). Accepting swaps owner and manager in one transaction.
 */
@Injectable()
export class HubTransferService {
  constructor(private readonly prisma: PrismaService) {}

  /** Start (or replace) the hub's transfer; the manager gets the email. */
  async start(hubId: string, userId: string, toUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { hub } = await lockHubAs(tx, hubId, userId, ownsHub);
      if (hub.deletedAt) throw appError("conflict");
      // The ntumie. hub goes with the admin's account, moved only at a terminal (transfer-admin).
      if (hub.id === officialIds.hub) throw appError("forbidden");
      const member = await tx.hubMember.findUnique({
        where: { hubId_userId: { hubId, userId: toUserId } },
        include: { user: { select: { email: true, accountState: true } } },
      });
      if (
        member?.role !== "manager" ||
        member.user.accountState !== "active" ||
        member.since.getTime() > Date.now() - transferAfterDays * 86_400_000
      )
        throw appError("transfer_unavailable");
      await endTransfer(tx, hubId, userId);
      await spendSharingEmails(tx, userId, 1);
      const token = newHubToken();
      await tx.hubTransfer.create({
        data: { hubId, fromUserId: userId, toUserId, tokenHash: hashHubToken(token) },
      });
      const [owner, hasPrivate] = await Promise.all([
        tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
        tx.collection.count({ where: { hubId, visibility: "private" } }),
      ]);
      const config = emailConfig();
      await enqueueRenderedEmail(tx, {
        secret: config.secret,
        suppressionSecret: config.suppressionSecret,
        to: member.user.email,
        identifier: transferMail(hubId),
        rendered: await renderHubTransfer({
          ownerName: owner.name,
          hubName: hub.name,
          hasPrivate: hasPrivate > 0,
          acceptUrl: hubAcceptUrl(token),
          supportUrl: config.supportUrl,
          recipient: member.user.email,
        }),
        // The transfer itself waits with no expiry; an email not delivered in 30 days is dropped.
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
      });
      await recordAudit(tx, {
        hubId,
        actorUserId: userId,
        targetUserId: toUserId,
        action: "hub.transfer_started",
      });
      return { hubId, toUserId };
    });
  }

  /** Cancel the waiting transfer: its link stops working and the owner stays the owner. */
  async cancel(hubId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockHubAs(tx, hubId, userId, ownsHub);
      await endTransfer(tx, hubId, userId);
      return { hubId, cancelled: true };
    });
  }

  /** What a transfer's card shows: only one its manager could still accept answers; else null. */
  async preview(token: string): Promise<InvitationPreview | null> {
    const transfer = await this.prisma.hubTransfer.findUnique({
      where: { tokenHash: hashHubToken(token) },
      include: {
        hub: {
          select: {
            name: true,
            ownerUserId: true,
            deletedAt: true,
            owner: { select: { accountState: true } },
          },
        },
        from: { select: { name: true } },
        to: { select: { email: true, plan: true } },
      },
    });
    if (
      !transfer ||
      transfer.fromUserId !== transfer.hub.ownerUserId ||
      transfer.hub.deletedAt ||
      transfer.hub.owner.accountState !== "active" ||
      (await hubRole(this.prisma, transfer.toUserId, transfer.hubId)) !== "manager"
    )
      return null;
    return {
      kind: "transfer",
      email: transfer.to.email,
      role: "owner",
      invitedBy: transfer.from.name || null,
      hub: transfer.hub.name,
      account: true,
      locksPrivate:
        readOnlyCollection("private", transfer.to.plan) &&
        (await this.prisma.collection.count({
          where: { hubId: transfer.hubId, visibility: "private" },
        })) > 0,
    };
  }

  /**
   * The manager it names accepts with their own session: they become the owner (their manager row
   * goes), and the old owner becomes a manager from today. A token for someone else, a cancelled,
   * replaced or used one, and a transfer that lapsed all answer not found, and so does one whose owner
   * isn't active: it would open a hub the team has closed. That one keeps waiting. The hub becomes the
   * new owner's current hub.
   */
  async accept(userId: string, token: string): Promise<AcceptHubInvitationResult> {
    return this.prisma.$transaction(async (tx) => {
      // The hub is found by the token, then locked, then the transfer read again under the lock (the
      // order every change to the hub's people takes).
      const found = await tx.hubTransfer.findUnique({
        where: { tokenHash: hashHubToken(token) },
        select: { hubId: true },
      });
      if (!found) throw appError("not_found");
      const hubId = found.hubId;
      await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${hubId}::uuid FOR UPDATE`;
      const transfer = await tx.hubTransfer.findUnique({ where: { hubId } });
      const hub = await tx.hub.findUniqueOrThrow({
        where: { id: hubId },
        include: { owner: { select: { accountState: true } } },
      });
      if (
        !transfer ||
        transfer.tokenHash !== hashHubToken(token) ||
        transfer.toUserId !== userId ||
        transfer.fromUserId !== hub.ownerUserId ||
        hub.deletedAt ||
        hub.owner.accountState !== "active" ||
        // A transfer ends when its manager stops being one; this holds if one ever outlived that.
        (await hubRole(tx, userId, hubId)) !== "manager"
      )
        throw appError("not_found");
      await tx.hubTransfer.delete({ where: { hubId } });
      // Its link is kept as accepted (it works once).
      await tx.acceptedInvitation.create({
        data: { tokenHash: transfer.tokenHash, kind: "hub_transfer", hubId, acceptedById: userId },
      });
      await tx.hubMember.delete({ where: { hubId_userId: { hubId, userId } } });
      await tx.hub.update({
        where: { id: hubId },
        data: { ownerUserId: userId, ownerSince: new Date() },
      });
      await tx.hubMember.create({
        data: {
          hubId,
          userId: transfer.fromUserId,
          role: "manager",
          since: new Date(),
          // In the hub since it began: a hold placed while they owned it doesn't shut them out.
          createdAt: hub.createdAt,
        },
      });
      await tx.user.update({ where: { id: userId }, data: { currentHubId: hubId } });
      await recordAudit(tx, {
        hubId,
        actorUserId: userId,
        targetUserId: transfer.fromUserId,
        action: "hub.transfer_accepted",
      });
      return { hubId };
    });
  }
}
