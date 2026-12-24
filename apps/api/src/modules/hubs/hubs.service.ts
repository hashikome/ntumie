import { Injectable } from "@nestjs/common";
import {
  type AuditAction,
  type HandleAvailability,
  type HubProfile,
  maxHubDescriptionLength,
  maxHubNameLength,
  type UpdateHubRequest,
} from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import type { Hub, Prisma } from "../../generated/prisma/client";
import { hubCollectionsFor } from "./availability";
import { hubRole, lockHubAs, ownsHub, runsHub } from "./current-hub";
import { handleChangeAvailableAt, hasValidHandleFormat, isReservedHandle } from "./handle";
import { hubState } from "./hub-lifecycle.service";

// Hub authority: what a person may do in a hub follows their role in it (hubRole, the one home
// for hub roles); collection-level viewer/contributor sharing lives in CollectionPolicyService.
@Injectable()
export class HubsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Choose the hub the person is in: one they have a role in, never any other. */
  async setCurrentHub(userId: string, hubId: string) {
    if (!(await hubRole(this.prisma, userId, hubId))) throw appError("forbidden");
    await this.prisma.user.update({ where: { id: userId }, data: { currentHubId: hubId } });
    return { currentHubId: hubId };
  }

  async getHubByHandle(handle: string) {
    return this.prisma.hub.findUnique({ where: { handle: handle.trim().toLowerCase() } });
  }

  /** The hub's profile, for those who run it (Manage › Hub › Profile). */
  async profile(hubId: string, userId: string): Promise<HubProfile> {
    const role = await hubRole(this.prisma, userId, hubId);
    if (!role || !runsHub(role)) throw appError("forbidden");
    return this.toProfile(
      this.prisma,
      await this.prisma.hub.findUniqueOrThrow({ where: { id: hubId } }),
      userId,
      role,
    );
  }

  /** Whether this hub may take the handle; only its owner changes it. */
  async handleAvailability(
    hubId: string,
    userId: string,
    rawHandle: string,
  ): Promise<HandleAvailability> {
    if ((await hubRole(this.prisma, userId, hubId)) !== "owner") throw appError("forbidden");
    const handle = rawHandle.trim().toLowerCase();
    if (!hasValidHandleFormat(handle)) return { handle, status: "invalid" };
    if (isReservedHandle(handle)) return { handle, status: "reserved" };
    const [hub, reserved] = await Promise.all([
      this.prisma.hub.findUnique({ where: { handle }, select: { id: true } }),
      this.prisma.hubHandleReservation.findUnique({ where: { handle }, select: { handle: true } }),
    ]);
    // Every handle a hub ever had stays reserved; one no hub holds now was retired.
    const status = hub
      ? hub.id === hubId
        ? "current"
        : "taken"
      : reserved
        ? "retired"
        : "available";
    return { handle, status };
  }

  /**
   * Change the hub's profile: name, description and picture for those who run it, the handle for
   * its owner. The role is read under the hub's row lock, in the write's transaction. A cap applies
   * to a field only when it changes, so an older, longer description stays until it is edited.
   */
  async update(hubId: string, userId: string, dto: UpdateHubRequest): Promise<HubProfile> {
    const name = dto.name?.trim();
    const description = dto.description === undefined ? undefined : dto.description.trim() || null;
    const handle = dto.handle?.trim().toLowerCase();
    if (handle !== undefined) {
      if (!hasValidHandleFormat(handle)) throw appError("handle_invalid");
      if (isReservedHandle(handle)) throw appError("handle_reserved");
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { hub, role } = await lockHubAs(
          tx,
          hubId,
          userId,
          handle === undefined ? runsHub : ownsHub,
        );
        const data: Prisma.HubUpdateInput = {};
        const audit = (action: AuditAction) =>
          recordAudit(tx, { hubId, actorUserId: userId, action });
        if (name !== undefined && name !== hub.name) {
          if (!name || name.length > maxHubNameLength) throw appError("bad_request");
          data.name = name;
          await audit("hub.name_changed");
        }
        if (description !== undefined && description !== hub.description) {
          if ((description?.length ?? 0) > maxHubDescriptionLength) throw appError("bad_request");
          data.description = description;
          await audit("hub.description_changed");
        }
        if (dto.shuffle) {
          data.pictureSeed = { increment: 1 };
          await audit("hub.picture_changed");
        }
        if (handle !== undefined && handle !== hub.handle) {
          // Retired handles are never reusable; a rename starts a 30-day wait. The reservation
          // trigger enforces both too.
          if (handleChangeAvailableAt(hub.handleChangedAt))
            throw appError("handle_change_cooldown");
          const taken = await tx.hubHandleReservation.findUnique({
            where: { handle },
            select: { hubId: true },
          });
          if (taken) throw appError("handle_unavailable");
          data.handle = handle;
          await audit("hub.handle_changed");
        }
        const saved = Object.keys(data).length
          ? await tx.hub.update({ where: { id: hubId }, data })
          : hub;
        return this.toProfile(tx, saved, userId, role);
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")
        throw appError("handle_unavailable");
      throw error;
    }
  }

  private async toProfile(
    db: Pick<Prisma.TransactionClient, "collection" | "hubHold" | "user" | "$queryRaw">,
    hub: Hub,
    userId: string,
    role: HubProfile["role"],
  ): Promise<HubProfile> {
    return {
      id: hub.id,
      handle: hub.handle,
      name: hub.name,
      description: hub.description,
      pictureSeed: hub.pictureSeed,
      handleChangeAvailableAt: handleChangeAvailableAt(hub.handleChangedAt),
      role,
      // A manager or editor reads who changes the handle.
      ownerName: role === "owner" ? null : await ownerName(db, hub.ownerUserId),
      state: await hubState(db, hub),
      collectionCount: await db.collection.count({
        where: await hubCollectionsFor(db, hub.id, userId),
      }),
      subscriberCount: hub.subscriberCount,
    };
  }
}

/** A person as others read them: their name, or their username when they gave none. */
async function ownerName(db: Pick<Prisma.TransactionClient, "user">, userId: string) {
  const owner = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, username: true },
  });
  return owner.name || owner.username;
}

/**
 * The hubs this person owns, not counting one being deleted: each hub has one owner, so they hand
 * each over or delete it before they leave or are deactivated (ADR-0079), and a hub never outlives
 * its owner's account.
 */
export function hubsToHandOver(db: Pick<Prisma.TransactionClient, "hub">, userId: string) {
  return db.hub.findMany({
    where: { ownerUserId: userId, deletedAt: null },
    select: { id: true, name: true, handle: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}
