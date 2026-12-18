import { Injectable } from "@nestjs/common";
import type { ReportResult } from "@ntumie/types";
import { appError } from "../../common/errors/app-exception";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import { officialIds } from "../../operations/official-guides";
import { openHub } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { hubRole } from "../hubs/current-hub";
import type { ReportDto } from "./dto/report.dto";

/** At most this many reports from one person a day. */
const reportsPerDay = 20;

/**
 * Report, from a reader: what anyone can read (an open hub, a collection that isn't private and the
 * visible comments on it), never the ntumie. hub or its guides. One open report per person on the
 * same thing; asking again says when it was sent. Whoever was reported is never told who.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
  ) {}

  async create(user: AuthUser, dto: ReportDto): Promise<ReportResult> {
    const target = await this.target(user, dto);
    if (target.hubId === officialIds.hub) throw appError("forbidden");
    // Never one's own: a hub one has a role in (its people act on it themselves) or one's own comment.
    if (target.own || (await hubRole(this.prisma, user.userId, target.hubId)))
      throw appError("forbidden");
    const { own: _, ...on } = target;
    const key = { kind: dto.kind, ...on, reporterUserId: user.userId, closedAt: null };
    const waiting = await this.prisma.report.findFirst({ where: key, select: { createdAt: true } });
    if (waiting) return { status: "waiting", reportedAt: waiting.createdAt.toISOString() };
    const today = await this.prisma.report.count({
      where: { reporterUserId: user.userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
    });
    if (today >= reportsPerDay) throw appError("too_many_requests");
    try {
      const row = await this.prisma.report.create({
        data: {
          kind: dto.kind,
          ...on,
          reason: dto.reason,
          details: dto.details?.trim() || null,
          reporterUserId: user.userId,
        },
      });
      return { status: "sent", reportedAt: row.createdAt.toISOString() };
    } catch (error) {
      // The same report sent twice at once: the first stands.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002")
        throw error;
      const first = await this.prisma.report.findFirstOrThrow({ where: key });
      return { status: "waiting", reportedAt: first.createdAt.toISOString() };
    }
  }

  /** What's reported, if this reader can read it as anyone can; otherwise not found. */
  private async target(user: AuthUser, dto: ReportDto) {
    if (dto.kind === "hub") {
      const hub = await this.prisma.hub.findFirst({
        where: { id: dto.targetId, ...openHub },
        select: { id: true },
      });
      if (!hub) throw appError("not_found");
      return { hubId: hub.id, collectionId: null, commentId: null, own: false };
    }
    const comment =
      dto.kind === "comment"
        ? await this.prisma.collectionComment.findUnique({ where: { id: dto.targetId } })
        : null;
    if (dto.kind === "comment" && comment?.state !== "visible") throw appError("not_found");
    const collection = await this.prisma.collection.findUnique({
      where: { id: comment?.collectionId ?? dto.targetId },
    });
    if (!collection || collection.visibility === "private") throw appError("not_found");
    await this.policy.requireRead(collection, user, dto.linkKey);
    return {
      hubId: collection.hubId,
      collectionId: collection.id,
      commentId: comment?.id ?? null,
      own: comment?.authorUserId === user.userId,
    };
  }
}
