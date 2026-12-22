import { Injectable } from "@nestjs/common";
import { type HubState, hubDeletionDays } from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { emitEvent } from "../../common/observability/telemetry";
import { authorityContext } from "../../database/authority-context";
import type { Hub, Prisma } from "../../generated/prisma/client";
import { notify } from "../notifications/notify";
import { lockHubAs, ownsHub } from "./current-hub";
import { hubPeople } from "./hub-people";
import { endTransfer } from "./hub-transfer";

type Tx = Prisma.TransactionClient;

/** Where a hub stands, as its people see it: hidden, held by the team (and why), deleting. */
export async function hubState(
  db: Pick<Tx, "hubHold">,
  hub: Pick<Hub, "id" | "hiddenAt" | "deleteAfter">,
): Promise<HubState> {
  const hold = await db.hubHold.findFirst({
    where: { hubId: hub.id, active: true },
    select: { reason: true },
  });
  return {
    hidden: hub.hiddenAt !== null,
    held: hold,
    deleteAfter: hub.deleteAfter?.toISOString() ?? null,
  };
}

/**
 * A hub's life after it starts (ADR-0079), its owner's alone: Hide and Show, Delete (30 days,
 * restorable) and Restore. Each takes the hub's row lock and reads the owner after it, in the
 * write's transaction, so a transfer accepted meanwhile is seen.
 */
@Injectable()
export class HubLifecycleService {
  constructor(private readonly prisma: PrismaService) {}

  /** Hide: out of sight for everyone outside the hub; its people keep working. Nothing is deleted. */
  hide(hubId: string, userId: string) {
    return this.asOwner(hubId, userId, async (tx, hub) => {
      if (hub.deletedAt) throw appError("conflict");
      if (hub.hiddenAt) return hub;
      const saved = await tx.hub.update({
        where: { id: hubId },
        data: { hiddenAt: new Date(), hiddenByUserId: userId },
      });
      await recordAudit(tx, { hubId, actorUserId: userId, action: "hub.hidden" });
      // Its managers and editors are told; the owner did it.
      await notify(tx, await hubPeople(tx, hubId), {
        kind: "hub_hidden",
        actorUserId: userId,
        hubId,
      });
      return saved;
    });
  }

  show(hubId: string, userId: string) {
    return this.asOwner(hubId, userId, async (tx, hub) => {
      if (hub.deletedAt) throw appError("conflict");
      if (!hub.hiddenAt) return hub;
      const saved = await tx.hub.update({
        where: { id: hubId },
        data: { hiddenAt: null, hiddenByUserId: null },
      });
      await recordAudit(tx, { hubId, actorUserId: userId, action: "hub.shown" });
      return saved;
    });
  }

  /** Delete hub: its handle typed to confirm (with or without the @). */
  delete(hubId: string, userId: string, typed: string) {
    return this.asOwner(hubId, userId, async (tx, hub) => {
      if (typed.trim().replace(/^@/, "").toLowerCase() !== hub.handle)
        throw appError("hub_handle_mismatch");
      return hub.deletedAt ? hub : startHubDeletion(tx, hubId, userId);
    });
  }

  /** Restore: the hub comes back as it was, hidden or not. */
  restore(hubId: string, userId: string) {
    return this.asOwner(hubId, userId, async (tx, hub) => {
      if (!hub.deletedAt) return hub;
      const saved = await tx.hub.update({
        where: { id: hubId },
        data: { deletedAt: null, deleteAfter: null, deletedByUserId: null },
      });
      await recordAudit(tx, { hubId, actorUserId: userId, action: "hub.restored" });
      return saved;
    });
  }

  private async asOwner(hubId: string, userId: string, work: (tx: Tx, hub: Hub) => Promise<Hub>) {
    return this.prisma.$transaction(async (tx) => {
      const { hub } = await lockHubAs(tx, hubId, userId, ownsHub);
      return hubState(tx, await work(tx, hub));
    });
  }
}

/**
 * Start the hub's 30 days (Delete hub, and Delete both from its last collection), under the hub's
 * row lock with its owner checked. A transfer waiting on it ends: nobody else can open the hub now.
 * It stops being its owner's current hub: they choose it again to restore it.
 */
export async function startHubDeletion(tx: Tx, hubId: string, userId: string) {
  const now = new Date();
  const hub = await tx.hub.update({
    where: { id: hubId },
    data: {
      deletedAt: now,
      deleteAfter: new Date(now.getTime() + hubDeletionDays * 86_400_000),
      deletedByUserId: userId,
    },
  });
  await tx.user.updateMany({
    where: { id: userId, currentHubId: hubId },
    data: { currentHubId: null },
  });
  await endTransfer(tx, hubId, userId);
  await recordAudit(tx, { hubId, actorUserId: userId, action: "hub.deleted" });
  await notify(tx, await hubPeople(tx, hubId), {
    kind: "hub_deleting",
    actorUserId: userId,
    hubId,
    detail: { until: hub.deleteAfter?.toISOString() ?? null },
  });
  return hub;
}

/**
 * The purge job: deletes hubs whose 30 days are over, with their collections and everything in
 * them (the database's cascades). At most 25 a run, oldest deadline first, each in its own authority
 * transaction that locks the hub and checks it again, so a Restore that won the race keeps it; a
 * second run finds nothing to do. The handle stays reserved (hub_handle_reservations has no link to
 * the hub row), and each purge is recorded as a deployment operation.
 */
export async function purgeDeletedHubs(prisma: PrismaService, at = new Date()) {
  const due = await prisma.hub.findMany({
    where: { deleteAfter: { lte: at } },
    select: { id: true },
    orderBy: [{ deleteAfter: "asc" }, { id: "asc" }],
    take: 25,
  });
  let purged = 0;
  for (const { id } of due)
    await prisma.withAuthority(async () => {
      const tx = authorityContext.getStore();
      if (!tx) throw new Error("Missing authority transaction");
      await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${id}::uuid FOR UPDATE`;
      const hub = await tx.hub.findUnique({ where: { id } });
      if (!hub?.deleteAfter || hub.deleteAfter > at) return;
      await tx.hub.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          category: "operation",
          actorKind: "deployment",
          authority: "hub-maintenance",
          hubId: id,
          action: "hub.purged",
          outcome: "success",
          beforeState: "pending_deletion",
          afterState: "deleted",
        },
      });
      purged++;
    });
  if (purged) emitEvent("hubs.purged", { "rows.count": purged });
  return purged;
}
