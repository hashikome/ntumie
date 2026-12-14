import { Injectable } from "@nestjs/common";
import type {
  HubCollectionRow,
  HubCollectionRows,
  HubCommentRow,
  HubOverview,
} from "@ntumie/types";
import { isUUID } from "class-validator";
import { CursorQueryDto } from "../../common/dto/cursor-query.dto";
import { ResourceKind } from "../../common/enums/resource-kind.enum";
import { appError } from "../../common/errors/app-exception";
import { decodeCursor, encodeCursor } from "../../common/utils/cursor.util";
import { wireToken } from "../../common/utils/wire-token";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import { hubRole, runsHub } from "../hubs/current-hub";
import { visibilities } from "./dto/visibility";

const PAGE = 50;
const LATEST = 3;
const rowSelect = {
  id: true,
  title: true,
  visibility: true,
  updatedAt: true,
  hold: { select: { active: true } },
  _count: {
    select: { resources: { where: { kind: { not: ResourceKind.HEADING } } }, saves: true },
  },
} satisfies Prisma.CollectionSelect;

// Manage's hub pages: every collection in the hub, whoever can see it, and the hub at a glance.
// Each read takes the hub explicitly and checks the person's role in it; the current hub is only
// which hub the page asks about.
@Injectable()
export class HubManageService {
  constructor(private readonly prisma: PrismaService) {}

  private async requireRole(hubId: string, userId: string, run = false) {
    const role = await hubRole(this.prisma, userId, hubId);
    if (!role || (run && !runsHub(role))) throw appError("forbidden");
  }

  /** Manage › Collections: the hub's collections, recently updated first, a page at a time. */
  async collections(
    hubId: string,
    userId: string,
    query: CursorQueryDto,
  ): Promise<{ data: HubCollectionRows; nextCursor: string | null }> {
    await this.requireRole(hubId, userId);
    const cursor = query.cursor ? decodeCursor<{ u?: unknown; id?: unknown }>(query.cursor) : null;
    if (
      query.cursor &&
      (typeof cursor?.u !== "string" ||
        Number.isNaN(Date.parse(cursor.u)) ||
        typeof cursor.id !== "string" ||
        !isUUID(cursor.id))
    )
      throw appError("invalid_cursor");
    const after: Prisma.CollectionWhereInput =
      typeof cursor?.u === "string" && typeof cursor.id === "string"
        ? {
            OR: [
              { updatedAt: { lt: new Date(cursor.u) } },
              { updatedAt: new Date(cursor.u), id: { lt: cursor.id } },
            ],
          }
        : {};
    const [total, rows] = await Promise.all([
      this.prisma.collection.count({ where: { hubId } }),
      this.prisma.collection.findMany({
        where: { hubId, ...after },
        select: rowSelect,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: PAGE + 1,
      }),
    ]);
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return {
      data: { total, collections: page.map(toRow) },
      nextCursor:
        rows.length > PAGE && last
          ? encodeCursor({ u: last.updatedAt.toISOString(), id: last.id })
          : null,
    };
  }

  /** Manage › Overview, for those who run the hub. */
  async overview(hubId: string, userId: string): Promise<HubOverview> {
    await this.requireRole(hubId, userId, true);
    const inHub = { collection: { hubId } };
    // A question waits until one of its visible replies is marked as the answer.
    const waiting: Prisma.CollectionCommentWhereInput = {
      ...inHub,
      parentId: null,
      state: "visible",
      replies: { none: { accepted: true, state: "visible" } },
    };
    const [saves, questionsWaiting, newest, importsWaiting, invitationsWaiting, latest, comments] =
      await Promise.all([
        this.prisma.collectionSave.count({ where: inHub }),
        this.prisma.collectionComment.count({ where: waiting }),
        this.prisma.collectionComment.findFirst({
          where: waiting,
          select: { id: true, collectionId: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        this.prisma.importDraft.count({
          where: { hubId, userId, closed: false, expiresAt: { gt: new Date() } },
        }),
        this.prisma.collectionInvitation.count({
          where: { ...inHub, expiresAt: { gt: new Date() } },
        }),
        this.prisma.collection.findMany({
          where: { hubId },
          select: rowSelect,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          take: LATEST,
        }),
        // Hidden ones too: those who run the hub see them.
        this.prisma.collectionComment.findMany({
          where: { ...inHub, parentId: null, state: { in: ["visible", "hidden"] } },
          select: {
            id: true,
            body: true,
            state: true,
            createdAt: true,
            collection: { select: { id: true, title: true } },
            author: { select: { id: true, username: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: LATEST,
        }),
      ]);
    return {
      saves,
      questionsWaiting,
      newestWaiting: newest ? { collectionId: newest.collectionId, commentId: newest.id } : null,
      importsWaiting,
      invitationsWaiting,
      latestCollections: latest.map(toRow),
      latestComments: comments.map(
        (c): HubCommentRow => ({
          id: c.id,
          collectionId: c.collection.id,
          collectionTitle: c.collection.title,
          body: c.body,
          author: c.author,
          hidden: c.state === "hidden",
          createdAt: c.createdAt.toISOString(),
        }),
      ),
    };
  }
}

function toRow(c: Prisma.CollectionGetPayload<{ select: typeof rowSelect }>): HubCollectionRow {
  return {
    id: c.id,
    title: c.title,
    visibility: wireToken(c.visibility, visibilities),
    held: c.hold?.active ?? false,
    links: c._count.resources,
    saves: c._count.saves,
    updatedAt: c.updatedAt.toISOString(),
  };
}
