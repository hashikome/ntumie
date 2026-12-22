import { Injectable } from "@nestjs/common";
import type { HubSubscribers } from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { spendDailyBudget } from "../../common/daily-budget";
import { appError } from "../../common/errors/app-exception";
import type { Prisma } from "../../generated/prisma/client";
import { notify } from "../notifications/notify";
import { openHub } from "./availability";
import { hubRole, runsHub } from "./current-hub";
import { blockedIn } from "./hub-blocks.service";
import { hubRunners } from "./hub-people";

/** Subscriptions one account may start in a UTC day. */
const DAILY_SUBSCRIBES = 100;
/** Access lists the most recent subscribers. */
const SUBSCRIBERS_SHOWN = 100;

/**
 * Following a hub. Anyone signed in follows a hub open to everyone, except its own people (joining
 * ends a subscription, in SQL). Muting keeps the subscription and its count, and stops its new
 * collections notifying. The hub's owner and managers see who subscribes and may remove them.
 */
@Injectable()
export class HubSubscriptionsService {
  constructor(private readonly prisma: PrismaService) {}

  async subscribe(hubId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const hub = await tx.hub.findFirst({
        where: { id: hubId, ...openHub },
        select: { id: true },
      });
      if (!hub) throw appError("not_found");
      if ((await hubRole(tx, userId, hubId)) || (await blockedIn(tx, hubId, userId)))
        throw appError("forbidden");
      const existing = await tx.hubSubscription.findUnique({
        where: { hubId_userId: { hubId, userId } },
        select: { muted: true },
      });
      if (!existing) {
        await spendDailyBudget(tx, "subscribes", userId, 1, DAILY_SUBSCRIBES, "subscribe_limit");
        await tx.hubSubscription.createMany({ data: { hubId, userId }, skipDuplicates: true });
        // Those who run the hub hear of each subscriber once, however often they come back.
        await notify(tx, await hubRunners(tx, hubId), {
          kind: "subscriber",
          actorUserId: userId,
          hubId,
          dedupeKey: `subscriber:${hubId}:${userId}`,
        });
      }
      return this.state(tx, hubId, true);
    });
  }

  async unsubscribe(hubId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.hubSubscription.deleteMany({ where: { hubId, userId } });
      return this.state(tx, hubId, false);
    });
  }

  /** Mute or turn on a hub's updates; the subscription stays. */
  async setMuted(hubId: string, userId: string, muted: boolean) {
    const { count } = await this.prisma.hubSubscription.updateMany({
      where: { hubId, userId },
      data: { muted },
    });
    if (!count) throw appError("not_found");
    return { hubId, muted };
  }

  /** Access' Subscribers: the most recent, for the hub's owner and managers. */
  async subscribers(hubId: string, userId: string): Promise<HubSubscribers> {
    if (!runsHub(await hubRole(this.prisma, userId, hubId))) throw appError("forbidden");
    const [hub, rows] = await Promise.all([
      this.prisma.hub.findUniqueOrThrow({
        where: { id: hubId },
        select: { subscriberCount: true },
      }),
      this.prisma.hubSubscription.findMany({
        where: { hubId },
        orderBy: [{ createdAt: "desc" }, { userId: "desc" }],
        take: SUBSCRIBERS_SHOWN,
        select: { createdAt: true, user: { select: { id: true, name: true, username: true } } },
      }),
    ]);
    return {
      count: hub.subscriberCount,
      recent: rows.map((row) => ({
        userId: row.user.id,
        name: row.user.name,
        username: row.user.username,
        subscribedAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** Remove: ends someone's subscription; they may subscribe again (Block keeps them out). */
  async remove(hubId: string, userId: string, subscriberId: string) {
    if (!runsHub(await hubRole(this.prisma, userId, hubId))) throw appError("forbidden");
    await this.prisma.hubSubscription.deleteMany({ where: { hubId, userId: subscriberId } });
    return { hubId, userId: subscriberId, removed: true };
  }

  private async state(
    tx: Pick<Prisma.TransactionClient, "hub">,
    hubId: string,
    subscribed: boolean,
  ): Promise<{ hubId: string; subscribed: boolean; subscriberCount: number }> {
    const hub = await tx.hub.findUnique({
      where: { id: hubId },
      select: { subscriberCount: true },
    });
    return { hubId, subscribed, subscriberCount: hub?.subscriberCount ?? 0 };
  }
}
