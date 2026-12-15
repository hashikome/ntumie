import { Controller, Get, Req, UseGuards } from "@nestjs/common";
import type { SessionView } from "@ntumie/types";
import { AuthGuard } from "../../common/guards/auth.guard";
import { apiOk } from "../../common/utils/response.util";
import { wireToken } from "../../common/utils/wire-token";
import { PrismaService } from "../../database/prisma.service";
import { visibilities } from "../collections/dto/visibility";
import { currentHub, hubForNewWork, hubsOf } from "../hubs/current-hub";
import { rememberedVisibility } from "../hubs/plan";
import { notificationScope } from "./notifications.controller";
import type { OperatorRequest } from "./operations.service";
@UseGuards(AuthGuard)
@Controller("api/v1/session")
export class SessionController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() async current(@Req() req: OperatorRequest) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: req.user.userId },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        emailVerified: true,
        notificationsSeenAt: true,
        notificationsClearedAt: true,
        operatorGrant: { select: { userId: true } },
        adminGrant: { select: { userId: true } },
        newCollectionVisibility: true,
        plan: true,
      },
    });
    const [hubs, current, target] = await Promise.all([
      hubsOf(this.prisma, user.id),
      currentHub(this.prisma, user.id),
      hubForNewWork(this.prisma, user.id),
    ]);
    // Whether each hub's collections can be private: its owner's plan, not the reader's.
    const premiumOwners = new Set(
      (
        await this.prisma.user.findMany({
          where: { id: { in: hubs.map((hub) => hub.ownerUserId) }, plan: "premium" },
          select: { id: true },
        })
      ).map((owner) => owner.id),
    );
    return apiOk({
      userId: user.id,
      currentHubId: current?.id ?? null,
      newCollectionHubId: target?.id ?? null,
      hubs: hubs.map(({ id, name, handle, role, pictureSeed, ownerUserId }) => ({
        id,
        name,
        handle,
        role,
        pictureSeed,
        premium: premiumOwners.has(ownerUserId),
      })),
      email: user.email,
      name: user.name,
      username: user.username,
      operator: !!user.operatorGrant || !!user.adminGrant,
      admin: !!user.adminGrant,
      plan: user.plan === "premium" ? "premium" : "free",
      newCollectionVisibility: wireToken(
        rememberedVisibility(user.newCollectionVisibility, user.plan),
        visibilities,
      ),
      unreadNotifications: user.emailVerified
        ? await this.prisma.serviceInvitation.count({
            where: {
              AND: [
                notificationScope(user),
                user.notificationsSeenAt ? { createdAt: { gt: user.notificationsSeenAt } } : {},
              ],
            },
          })
        : 0,
    } satisfies SessionView);
  }
}
