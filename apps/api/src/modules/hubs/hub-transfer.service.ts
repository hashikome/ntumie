import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { publicOrigins } from "@ntumie/config/public-origins";
import { renderHubTransfer } from "@ntumie/email";
import type { AcceptHubInvitationResult } from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { emailConfig } from "../../email/config";
import { enqueueRenderedEmail } from "../../email/outbox";
import type { Prisma } from "../../generated/prisma/client";
import { spendSharingEmails } from "../collections/invitation-budget";
import { hubRole } from "./current-hub";
import { endTransfer, hashTransferToken, transferMail } from "./hub-transfer";

type Tx = Prisma.TransactionClient;

/** A manager can be given the hub once they have been one this long (prototype WEEK_OK). */
const transferAfterDays = 7;
// The email's link goes to the accept page that serves hub invitations (decision: one accept page).
const acceptUrl = (token: string) =>
  new URL(`/invitations/accept#token=${token}`, publicOrigins(process.env).webOrigin).href;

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
      const hub = await this.lockAsOwner(tx, hubId, userId);
      if (hub.deletedAt) throw appError("conflict");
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
      const token = randomBytes(32).toString("base64url");
      await tx.hubTransfer.create({
        data: { hubId, fromUserId: userId, toUserId, tokenHash: hashTransferToken(token) },
      });
      const [owner, hasPrivate] = await Promise.all([
        tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, email: true } }),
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
          acceptUrl: acceptUrl(token),
          supportUrl: config.supportUrl,
          recipient: member.user.email,
        }),
        // The transfer itself waits with no expiry; an email not delivered in 30 days is dropped.
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
        replyTo: owner.email,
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
      await this.lockAsOwner(tx, hubId, userId);
      await endTransfer(tx, hubId, userId);
      return { hubId, cancelled: true };
    });
  }

  /** Whether a token is a waiting transfer's, to send the accept page down the transfer's path. */
  async isTransferToken(token: string) {
    return Boolean(
      await this.prisma.hubTransfer.findUnique({
        where: { tokenHash: hashTransferToken(token) },
        select: { hubId: true },
      }),
    );
  }

  /**
   * The manager it names accepts with their own session: they become the owner (their manager row
   * goes), and the old owner becomes a manager from today. A token for someone else, a cancelled,
   * replaced or used one, and a transfer that lapsed all answer not found. The hub becomes the new
   * owner's current hub.
   */
  async accept(userId: string, token: string): Promise<AcceptHubInvitationResult> {
    return this.prisma.$transaction(async (tx) => {
      // The hub is found by the token, then locked, then the transfer read again under the lock (the
      // order every change to the hub's people takes).
      const found = await tx.hubTransfer.findUnique({
        where: { tokenHash: hashTransferToken(token) },
        select: { hubId: true },
      });
      if (!found) throw appError("not_found");
      const hubId = found.hubId;
      await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${hubId}::uuid FOR UPDATE`;
      const transfer = await tx.hubTransfer.findUnique({ where: { hubId } });
      const hub = await tx.hub.findUniqueOrThrow({ where: { id: hubId } });
      if (
        !transfer ||
        transfer.tokenHash !== hashTransferToken(token) ||
        transfer.toUserId !== userId ||
        transfer.fromUserId !== hub.ownerUserId ||
        hub.deletedAt ||
        // A transfer ends when its manager stops being one; this holds if one ever outlived that.
        (await hubRole(tx, userId, hubId)) !== "manager"
      )
        throw appError("not_found");
      await tx.hubTransfer.delete({ where: { hubId } });
      await tx.hubMember.delete({ where: { hubId_userId: { hubId, userId } } });
      await tx.hub.update({ where: { id: hubId }, data: { ownerUserId: userId } });
      await tx.hubMember.create({
        data: { hubId, userId: transfer.fromUserId, role: "manager", since: new Date() },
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

  private async lockAsOwner(tx: Tx, hubId: string, userId: string) {
    await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${hubId}::uuid FOR UPDATE`;
    if ((await hubRole(tx, userId, hubId)) !== "owner") throw appError("forbidden");
    return tx.hub.findUniqueOrThrow({ where: { id: hubId } });
  }
}
