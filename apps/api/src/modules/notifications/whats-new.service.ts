import { Injectable } from "@nestjs/common";
import { fewestShown, type WhatsNewItem } from "@ntumie/types";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import { readerSaves } from "../analytics/reading-counts";
import { hubCollectionsFor, openCollections } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { currentHub, hubRole, runsHub } from "../hubs/current-hub";
import { hubPeople } from "../hubs/hub-people";

const WEEK = 7 * 86_400_000;
const SHOWN = 6;
const QUESTIONS = 5;
const PUBLISHED = 4;
const SAVES = 2;
/** A question as What's new quotes it. */
const EXCERPT = 140;

/**
 * Your home's What's new: what is true now and worth the person's attention, six items at most,
 * each one link, with no read state. Questions waiting on what they keep or contribute to come
 * first (Overview's "waiting": no accepted answer); then, newest first, the people who subscribed to
 * their hub this week (shown to its owner and managers), collections their unmuted subscriptions
 * first published in the last 7 days, and this week's saves of their hub's collections by readers.
 */
@Injectable()
export class WhatsNewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
  ) {}

  async read(user: AuthUser): Promise<WhatsNewItem[]> {
    const weekAgo = new Date(Date.now() - WEEK);
    const hub = await currentHub(this.prisma, user.userId);
    const role = hub ? await hubRole(this.prisma, user.userId, hub.id) : null;
    const inHub = hub && role ? await hubCollectionsFor(this.prisma, hub.id, user.userId) : null;
    // Saves count readers': the hub's own people and a collection's contributors are not news.
    const people = hub && inHub ? await hubPeople(this.prisma, hub.id) : [];
    const [questions, published, gained, saves] = await Promise.all([
      this.questions(user, inHub),
      this.prisma.collection.findMany({
        where: {
          visibility: "public",
          publishedAt: { gte: weekAgo },
          // Both name the hub, so neither may overwrite the other.
          AND: [
            { hub: { subscriptions: { some: { userId: user.userId, muted: false } } } },
            openCollections,
          ],
        },
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        take: PUBLISHED,
        select: {
          id: true,
          title: true,
          publishedAt: true,
          hub: { select: { id: true, name: true, pictureSeed: true } },
        },
      }),
      // People subscribed now who subscribed this week: subscribing again doesn't count twice.
      hub && runsHub(role)
        ? this.prisma.hubSubscription.aggregate({
            where: { hubId: hub.id, createdAt: { gte: weekAgo } },
            _count: { _all: true },
            _max: { createdAt: true },
          })
        : null,
      inHub ? this.savesSince(inHub, people, weekAgo) : [],
    ]);
    const saved = new Map(
      (
        await this.prisma.collection.findMany({
          where: { id: { in: saves.map((row) => row.collectionId) } },
          select: { id: true, title: true },
        })
      ).map((row) => [row.id, row]),
    );
    const news: WhatsNewItem[] = [
      ...(hub && gained?._max.createdAt
        ? [
            {
              kind: "subscribers" as const,
              hub: { id: hub.id, name: hub.name },
              count: gained._count._all,
              at: gained._max.createdAt.toISOString(),
            },
          ]
        : []),
      ...published.map((c) => ({
        kind: "published" as const,
        collection: { id: c.id, title: c.title },
        hub: c.hub,
        at: (c.publishedAt as Date).toISOString(),
      })),
      ...saves.flatMap((row) => {
        const c = saved.get(row.collectionId);
        return c
          ? [{ kind: "saves" as const, collection: c, count: row.n, at: row.last.toISOString() }]
          : [];
      }),
    ].sort((a, b) => b.at.localeCompare(a.at));
    return [...questions, ...news].slice(0, SHOWN);
  }

  /** The collections readers saved most since a time, each from five saves (fewer would come near
   * to saying who). */
  private async savesSince(inHub: Prisma.CollectionWhereInput, people: string[], since: Date) {
    const ids = (await this.prisma.collection.findMany({ where: inHub, select: { id: true } })).map(
      (c) => c.id,
    );
    return [...(await readerSaves(this.prisma, ids, people, since))]
      .map(([collectionId, row]) => ({ collectionId, ...row }))
      .filter((row) => row.n >= fewestShown)
      .sort((a, b) => b.n - a.n || a.collectionId.localeCompare(b.collectionId))
      .slice(0, SAVES);
  }

  /**
   * Questions waiting on the person: on their current hub's collections (those not held from them)
   * and on collections they contribute to, not their own, with no accepted answer; newest first.
   */
  private async questions(
    user: AuthUser,
    inHub: Awaited<ReturnType<typeof hubCollectionsFor>> | null,
  ): Promise<WhatsNewItem[]> {
    const rows = await this.prisma.collectionComment.findMany({
      where: {
        parentId: null,
        state: "visible",
        replies: { none: { accepted: true, state: "visible" } },
        authorUserId: { not: user.userId },
        collection: {
          OR: [
            ...(inHub ? [inHub] : []),
            { shares: { some: { userId: user.userId, role: "contributor" } } },
          ],
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: QUESTIONS * 2,
      select: {
        id: true,
        body: true,
        createdAt: true,
        collection: true,
        author: { select: { id: true, username: true } },
      },
    });
    // The policy has the last word: a contributor whose access ended, or a held collection.
    const access = await this.policy.resolveMany(
      [...new Map(rows.map((row) => [row.collection.id, row.collection])).values()],
      user,
    );
    return rows
      .filter((row) => row.author && access.get(row.collection.id)?.keeps)
      .slice(0, QUESTIONS)
      .map((row) => ({
        kind: "question" as const,
        collection: { id: row.collection.id, title: row.collection.title },
        threadId: row.id,
        author: { userId: row.author?.id ?? "", username: row.author?.username ?? "" },
        body: row.body.length > EXCERPT ? `${row.body.slice(0, EXCERPT - 1).trimEnd()}…` : row.body,
        at: row.createdAt.toISOString(),
      }));
  }
}
