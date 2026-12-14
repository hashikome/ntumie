import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { maxHubNameLength, type StartHubResult } from "@ntumie/types";
import { recordAudit } from "../../common/audit";
import { spendDailyBudget } from "../../common/daily-budget";
import { appError } from "../../common/errors/app-exception";
import { AuthUser } from "../../common/interfaces/auth-user.interface";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import { hubsOf, runsHub } from "../hubs/current-hub";
import { handleStem, isReservedHandle } from "../hubs/handle";
import { requireOwnerPlan } from "../hubs/plan";
import { CaptureService } from "./capture.service";
import { StartHubDto } from "./dto/start-hub.dto";

// Every handle is reserved for good, even after its hub is deleted: a daily allowance of new hubs
// keeps anyone from squatting names, with no limit on how many hubs a person runs (decision Q2).
const DAILY_HUB_STARTS = 5;

@Injectable()
export class StartHubService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly capture: CaptureService,
  ) {}

  /**
   * Start a hub with its first collection, in the request's one transaction (a hub is never empty).
   * The new hub becomes the person's current hub, and they own it, so its collections follow their
   * plan (ADR-0078).
   */
  async start(user: AuthUser, dto: StartHubDto): Promise<StartHubResult> {
    const name = dto.name.trim();
    if (name.length > maxHubNameLength) throw appError("bad_request");
    const { url, title, visibility } = dto.firstCollection;
    await requireOwnerPlan(this.prisma, user.userId, visibility);
    return this.prisma.$transaction(async (tx) => {
      // Two starts at once see each other's hub: the person's row is the lock.
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${user.userId}::uuid FOR UPDATE`;
      const run = (await hubsOf(tx, user.userId)).filter((hub) => runsHub(hub.role));
      if (run.some((hub) => hub.name.toLowerCase() === name.toLowerCase()))
        throw appError("hub_name_taken");
      await spendDailyBudget(tx, "hub-starts", user.userId, 1, DAILY_HUB_STARTS, "hub_limit");
      const handle = await freeHandle(tx, handleStem(name));
      const hub = await tx.hub.create({ data: { ownerUserId: user.userId, handle, name } });
      await tx.user.update({ where: { id: user.userId }, data: { currentHubId: hub.id } });
      await recordAudit(tx, { hubId: hub.id, actorUserId: user.userId, action: "hub.started" });
      // Save a link's new-collection path, now into the new current hub: the same address rules,
      // dated name and remembered read setting.
      const saved = await this.capture.save(user, {
        operationId: randomUUID(),
        startedAt: Date.now(),
        destination: "new",
        link: { url },
        ...(title?.trim() ? { collectionTitle: title.trim() } : {}),
        ...(visibility ? { visibility } : {}),
      });
      return { hubId: hub.id, handle, name, collectionId: saved.collectionId };
    });
  }
}

// The stem, else stem-2, stem-3 …: never a handle in use or retired, a reserved word, or someone's
// username, so @username stays its person's for their first hub (decision Q12).
async function freeHandle(tx: Prisma.TransactionClient, stem: string) {
  for (let n = 1; n <= 1000; n++) {
    const handle = n === 1 ? stem : `${stem}-${n}`;
    if (isReservedHandle(handle)) continue;
    const [reserved, person] = await Promise.all([
      tx.hubHandleReservation.findUnique({ where: { handle }, select: { handle: true } }),
      tx.user.findUnique({ where: { username: handle }, select: { id: true } }),
    ]);
    if (!reserved && !person) return handle;
  }
  throw new Error("Could not derive a unique hub handle");
}
