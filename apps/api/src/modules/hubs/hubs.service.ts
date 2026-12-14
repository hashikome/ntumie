import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import type { HandleAvailability } from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { currentHub, hubRole } from "./current-hub";
import { handleChangeAvailableAt, hasValidHandleFormat, isReservedHandle } from "./handle";

// Hub authority: what a person may do in a hub follows their role in it (hubRole, the one home
// for hub roles); collection-level viewer/contributor sharing lives in CollectionPolicyService.
@Injectable()
export class HubsService {
  constructor(private readonly prisma: PrismaService) {}

  // A hub's profile and handle are its owner's.
  private async requireOwner(hubId: string, userId: string) {
    if ((await hubRole(this.prisma, userId, hubId)) !== "owner")
      throw new ForbiddenException("Forbidden");
  }

  /** Choose the hub the person is in: one they have a role in, never any other. */
  async setCurrentHub(userId: string, hubId: string) {
    if (!(await hubRole(this.prisma, userId, hubId))) throw appError("forbidden");
    await this.prisma.user.update({ where: { id: userId }, data: { currentHubId: hubId } });
    return { currentHubId: hubId };
  }

  async getHubByHandle(handle: string) {
    return this.prisma.hub.findUnique({ where: { handle: handle.trim().toLowerCase() } });
  }

  async handleAvailability(userId: string, rawHandle: string): Promise<HandleAvailability> {
    const handle = rawHandle.trim().toLowerCase();
    if (!hasValidHandleFormat(handle)) return { handle, status: "invalid" };
    if (isReservedHandle(handle)) return { handle, status: "reserved" };
    const hub = await this.prisma.hub.findUnique({ where: { handle }, select: { id: true } });
    const reserved = await this.prisma.hubHandleReservation.findUnique({ where: { handle } });
    const current = hub && (await currentHub(this.prisma, userId))?.id === hub.id;
    return { handle, status: current ? "current" : hub || reserved ? "taken" : "available" };
  }

  async updateName(hubId: string, userId: string, rawName: string) {
    const name = rawName.trim();
    if (!name || name.length > 255) throw new BadRequestException("Invalid hub name");
    await this.requireOwner(hubId, userId);
    const hub = await this.prisma.hub.findUniqueOrThrow({ where: { id: hubId } });
    if (hub.name === name) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.hub.update({ where: { id: hubId, ownerUserId: userId }, data: { name } });
      await recordAudit(tx, { hubId, actorUserId: userId, action: "hub.name_changed" });
    });
  }

  async updateDescription(hubId: string, userId: string, rawDescription: string) {
    if (rawDescription.length > 5000) throw new BadRequestException("Invalid hub description");
    const description = rawDescription.trim() || null;
    await this.requireOwner(hubId, userId);
    const hub = await this.prisma.hub.findUniqueOrThrow({ where: { id: hubId } });
    if (hub.description === description) return;
    await this.prisma.hub.update({
      where: { id: hubId, ownerUserId: userId },
      data: { description },
    });
  }

  // Retired handles are never reusable. A successful rename starts a 30-day
  // cooldown; the reservation trigger enforces both rules atomically too.
  async updateHandle(hubId: string, userId: string, rawHandle: string) {
    const handle = rawHandle.trim().toLowerCase();
    if (!hasValidHandleFormat(handle)) {
      throw appError("handle_invalid");
    }
    if (isReservedHandle(handle)) {
      throw appError("handle_reserved");
    }

    await this.requireOwner(hubId, userId);
    const hub = await this.prisma.hub.findUniqueOrThrow({
      where: { id: hubId },
      select: { id: true, handle: true, handleChangedAt: true },
    });

    if (hub.handle !== handle) {
      if (handleChangeAvailableAt(hub.handleChangedAt)) throw appError("handle_change_cooldown");
      const taken = await this.prisma.hubHandleReservation.findUnique({
        where: { handle },
        select: { hubId: true },
      });
      if (taken) {
        throw appError("handle_unavailable");
      }
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.hub.update({
            where: { id: hub.id, ownerUserId: userId },
            data: { handle },
          });
          await recordAudit(tx, {
            hubId: hub.id,
            actorUserId: userId,
            action: "hub.handle_changed",
          });
        });
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "P2002"
        )
          throw appError("handle_unavailable");
        throw error;
      }
    }

    return { hubId: hub.id, handle };
  }
}
