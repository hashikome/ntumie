import { Injectable } from "@nestjs/common";
import type { HubBlockedView } from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import type { Prisma } from "../../generated/prisma/client";
import { hubRole, memberRole, runsHub } from "./current-hub";
import { mayInvite, revokeHubInvitation } from "./hub-invitations";

type Db = Pick<Prisma.TransactionClient, "hubBlock">;

/** Access' Blocked card lists the most recent. */
const BLOCKED_SHOWN = 100;

/**
 * Whether this account is blocked in this hub. A blocked account can't subscribe to the hub,
 * comment in it, or be given access to it or invited into it; each refusal is the neutral one the
 * action already has, since blocking is private and the person is never told.
 */
export async function blockedIn(db: Db, hubId: string, userId: string): Promise<boolean> {
  return Boolean(
    await db.hubBlock.findUnique({
      where: { hubId_userId: { hubId, userId } },
      select: { userId: true },
    }),
  );
}

/**
 * Blocking in a hub, by its owner and managers, from a subscriber's row. Blocking ends the
 * person's subscription, their direct shares in the hub's collections and the invitations to them
 * there that the blocker may revoke; the hub's public and link-only collections stay readable.
 * Unblocking restores nothing.
 */
@Injectable()
export class HubBlocksService {
  constructor(private readonly prisma: PrismaService) {}

  async block(hubId: string, actorId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const actor = await hubRole(tx, actorId, hubId);
      if (!actor || !runsHub(actor)) throw appError("forbidden");
      // The hub's own people are removed from it first, never blocked.
      if (await hubRole(tx, userId, hubId)) throw appError("forbidden");
      const person = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (!person) throw appError("not_found");
      if (await blockedIn(tx, hubId, userId)) return { hubId, userId, blocked: true };
      const { count: subscribed } = await tx.hubSubscription.deleteMany({
        where: { hubId, userId },
      });
      await tx.hubBlock.create({ data: { hubId, userId, blockedByUserId: actorId } });
      const email = person.email.toLowerCase();
      await tx.collectionShare.deleteMany({ where: { userId, collection: { hubId } } });
      await tx.collectionInvitation.deleteMany({ where: { email, collection: { hubId } } });
      // Only invitations the blocker could revoke themselves go, as a revoke does; one they can't
      // (a manager's, sent by the owner) stays, and a blocked account can't accept it.
      const invitations = await tx.hubInvitation.findMany({
        where: { hubId, email, revokedAt: null },
        select: { id: true, role: true },
      });
      for (const invitation of invitations)
        if (mayInvite(actor, memberRole(invitation.role)))
          await revokeHubInvitation(tx, hubId, actorId, invitation);
      await recordAudit(tx, {
        hubId,
        actorUserId: actorId,
        targetUserId: userId,
        action: "hub.block",
        effect: {
          beforeState: subscribed ? "subscribed" : "not_subscribed",
          afterState: "blocked",
          outcome: "success",
        },
      });
      return { hubId, userId, blocked: true };
    });
  }

  async unblock(hubId: string, actorId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      if (!runsHub(await hubRole(tx, actorId, hubId))) throw appError("forbidden");
      const { count } = await tx.hubBlock.deleteMany({ where: { hubId, userId } });
      if (!count) throw appError("not_found");
      await recordAudit(tx, {
        hubId,
        actorUserId: actorId,
        targetUserId: userId,
        action: "hub.unblock",
        effect: { beforeState: "blocked", afterState: "not_blocked", outcome: "success" },
      });
      return { hubId, userId, blocked: false };
    });
  }

  /** Access' Blocked: the most recent, for the hub's owner and managers. */
  async blocked(hubId: string, actorId: string): Promise<HubBlockedView[]> {
    if (!runsHub(await hubRole(this.prisma, actorId, hubId))) throw appError("forbidden");
    const rows = await this.prisma.hubBlock.findMany({
      where: { hubId },
      orderBy: [{ createdAt: "desc" }, { userId: "desc" }],
      take: BLOCKED_SHOWN,
      select: { createdAt: true, user: { select: { id: true, name: true, username: true } } },
    });
    return rows.map((row) => ({
      userId: row.user.id,
      name: row.user.name,
      username: row.user.username,
      blockedAt: row.createdAt.toISOString(),
    }));
  }
}
