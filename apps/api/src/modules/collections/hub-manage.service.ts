import { Injectable } from "@nestjs/common";
import type {
  HubAccess,
  HubAccessPerson,
  HubCollectionRow,
  HubCollectionRows,
  HubCommentRow,
  HubCommentState,
  HubComments,
  HubOverview,
} from "@ntumie/types";
import { readerCount } from "@ntumie/types";
import { ResourceKind } from "../../common/enums/resource-kind.enum";
import { appError } from "../../common/errors/app-exception";
import { readTimeIdCursor, timeIdCursor } from "../../common/utils/cursor.util";
import { wireToken } from "../../common/utils/wire-token";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import { readerSaves, sum, viewsSince } from "../analytics/reading-counts";
import { isQuestion, questionBody } from "../comments/question";
import { hubCollectionsFor } from "../hubs/availability";
import { hubRole, runsHub } from "../hubs/current-hub";
import { hubPeopleOf } from "../hubs/hub-people";
import type {
  HubAccessQueryDto,
  HubCommentsQueryDto,
  ManageCollectionsQueryDto,
} from "./dto/hub-manage-query.dto";
import { visibilities } from "./dto/visibility";
import { linkKey } from "./link-key";
import { afterRecent, recentCursor, recentFirst } from "./recent-page";

const PAGE = 50;
const LATEST = 3;
const rowSelect = {
  id: true,
  title: true,
  visibility: true,
  updatedAt: true,
  creator: { select: { id: true, name: true } },
  hold: { select: { active: true } },
  _count: { select: { resources: { where: { kind: ResourceKind.EXTERNAL_LINK } } } },
} satisfies Prisma.CollectionSelect;

// A discussion is a top-level comment with its replies; deleted ones stay out (question.ts says which
// is a question). One definition of each state serves Comments' segments and Overview's waiting count.
const answeredReply = {
  accepted: true,
  state: "visible",
} satisfies Prisma.CollectionCommentWhereInput;
const discussionStates = {
  all: { state: { in: ["visible", "hidden"] } },
  waiting: { state: "visible", body: questionBody, replies: { none: answeredReply } },
  answered: { state: "visible", replies: { some: answeredReply } },
  hidden: { state: "hidden" },
} satisfies Record<"all" | Exclude<HubCommentState, "comment">, Prisma.CollectionCommentWhereInput>;
const discussionSelect = {
  id: true,
  body: true,
  state: true,
  createdAt: true,
  collection: { select: { id: true, title: true } },
  author: { select: { id: true, username: true } },
  replies: { where: answeredReply, select: { id: true }, take: 1 },
  _count: { select: { replies: { where: { state: { in: ["visible", "hidden"] } } } } },
} satisfies Prisma.CollectionCommentSelect;

// Manage's hub pages: every collection in the hub, whoever can see it (but for one held from a person
// who joined since, hubCollectionsFor), and the hub at a glance.
// Each read takes the hub explicitly and checks the person's role in it; the current hub is only
// which hub the page asks about.
@Injectable()
export class HubManageService {
  constructor(private readonly prisma: PrismaService) {}

  private async requireRole(hubId: string, userId: string, run = false) {
    const role = await hubRole(this.prisma, userId, hubId);
    if (!role || (run && !runsHub(role))) throw appError("forbidden");
    return role;
  }

  /** Manage › Collections: the hub's collections, recently updated first, a page at a time. */
  async collections(
    hubId: string,
    userId: string,
    query: ManageCollectionsQueryDto,
  ): Promise<{ data: HubCollectionRows; nextCursor: string | null }> {
    await this.requireRole(hubId, userId);
    const after = await afterRecent(this.prisma, query.cursor);
    const inHub = await hubCollectionsFor(this.prisma, hubId, userId);
    // Every word of the search in the title or its owner's name or username; then the visibility.
    const words = (query.q ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const found = words.map((word) => {
      const has = { contains: word, mode: "insensitive" as const };
      return { OR: [{ title: has }, { creator: { OR: [{ name: has }, { username: has }] } }] };
    });
    const narrowed = [...found, ...(query.visibility ? [{ visibility: query.visibility }] : [])];
    const [total, matching, rows] = await Promise.all([
      this.prisma.collection.count({ where: inHub }),
      this.prisma.collection.count({ where: { AND: [inHub, ...narrowed] } }),
      this.prisma.collection.findMany({
        where: { AND: [inHub, ...narrowed, after] },
        select: rowSelect,
        orderBy: recentFirst,
        take: PAGE + 1,
      }),
    ]);
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    const saves = await readerSaves(
      this.prisma,
      page.map((c) => c.id),
    );
    return {
      data: { total, matching, collections: page.map((c) => toRow(c, saves.get(c.id)?.n ?? 0)) },
      nextCursor: rows.length > PAGE && last ? await recentCursor(this.prisma, last) : null,
    };
  }

  /** Manage › Overview, for those who run the hub. */
  async overview(hubId: string, userId: string): Promise<HubOverview> {
    const role = await this.requireRole(hubId, userId, true);
    const hubCollections = await hubCollectionsFor(this.prisma, hubId, userId);
    const inHub = { collection: hubCollections };
    const [
      questionsWaiting,
      importsWaiting,
      invitationsWaiting,
      latest,
      comments,
      transfer,
      hub,
      net,
    ] = await Promise.all([
      this.prisma.collectionComment.count({
        where: { ...inHub, parentId: null, ...discussionStates.waiting },
      }),
      this.prisma.importDraft.count({
        // Waiting for review: found or in review, not yet done.
        where: { hubId, userId, stage: { not: "done" }, expiresAt: { gt: new Date() } },
      }),
      this.prisma.hubInvitation.count({
        where: { hubId, revokedAt: null, expiresAt: { gt: new Date() } },
      }),
      this.prisma.collection.findMany({
        where: hubCollections,
        select: rowSelect,
        orderBy: recentFirst,
        take: LATEST,
      }),
      // Hidden ones too: those who run the hub see them.
      this.prisma.collectionComment.findMany({
        where: { ...inHub, parentId: null, ...discussionStates.all },
        select: discussionSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: LATEST,
      }),
      // The owner's transfer waiting for its manager ("Your transfer to X is waiting").
      role === "owner"
        ? this.prisma.hubTransfer.findUnique({
            where: { hubId },
            select: { to: { select: { id: true, name: true } } },
          })
        : null,
      this.prisma.hub.findUniqueOrThrow({
        where: { id: hubId },
        select: { subscriberCount: true },
      }),
      this.prisma.$queryRaw<{ net: number }[]>`
        SELECT coalesce(sum(gained - lost), 0)::int AS net FROM hub_daily_subscribers
        WHERE hub_id = ${hubId}::uuid AND day > (now() AT TIME ZONE 'UTC')::date - 28`,
    ]);
    const ids = (
      await this.prisma.collection.findMany({ where: hubCollections, select: { id: true } })
    ).map((c) => c.id);
    const [views, saves] = await Promise.all([
      viewsSince(this.prisma, ids, 28),
      readerSaves(this.prisma, ids),
    ]);
    return {
      saves: readerCount(sum([...saves.values()].map((row) => row.n))),
      views28: sum([...views.values()]),
      collections: ids.length,
      subscribers: hub.subscriberCount,
      subscribersNet28: net[0]?.net ?? 0,
      questionsWaiting,
      importsWaiting,
      invitationsWaiting,
      transferTo: transfer ? { userId: transfer.to.id, name: transfer.to.name } : null,
      latestCollections: latest.map((c) => ({
        ...toRow(c, saves.get(c.id)?.n ?? 0),
        views28: views.get(c.id) ?? 0,
      })),
      latestComments: comments.map(toDiscussion),
    };
  }

  /**
   * Manage › Comments, for those who run the hub: its discussions newest first, matching the search
   * (words in the comment, its author's name or username, or its collection's title), in one
   * collection or all and one state or all, with each state's count across the hub and how many
   * match. The cursor is bound to the hub and the filters it was made for.
   */
  async comments(
    hubId: string,
    userId: string,
    query: HubCommentsQueryDto,
  ): Promise<{
    data: HubComments;
    nextCursor: string | null;
  }> {
    await this.requireRole(hubId, userId, true);
    const state = query.state ?? "all";
    const collectionId = query.collectionId ?? null;
    const hubCollections = await hubCollectionsFor(this.prisma, hubId, userId);
    const collections = await this.prisma.collection.findMany({
      where: hubCollections,
      select: { id: true, title: true },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    });
    if (collectionId && !collections.some((collection) => collection.id === collectionId))
      throw appError("not_found");
    const text = query.q?.trim() ?? "";
    const scope = { h: hubId, c: collectionId, s: state, q: text };
    const cursor = query.cursor ? readTimeIdCursor<typeof scope>(query.cursor) : null;
    if (
      query.cursor &&
      (!cursor ||
        cursor.h !== hubId ||
        cursor.c !== collectionId ||
        cursor.s !== state ||
        (cursor.q ?? "") !== text)
    )
      throw appError("invalid_cursor");
    const limit = query.limit ?? 20;
    const inHub = { collection: hubCollections, parentId: null };
    const count = (key: keyof typeof discussionStates) =>
      this.prisma.collectionComment.count({ where: { ...inHub, ...discussionStates[key] } });
    // Every word somewhere in the comment, its author or its collection's title.
    const words = text.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const matches = words.map((word) => ({
      OR: [
        { body: { contains: word, mode: "insensitive" as const } },
        { author: { username: { contains: word, mode: "insensitive" as const } } },
        { author: { name: { contains: word, mode: "insensitive" as const } } },
        { collection: { title: { contains: word, mode: "insensitive" as const } } },
      ],
    }));
    const filtered = {
      ...inHub,
      ...discussionStates[state],
      ...(collectionId ? { collectionId } : {}),
      ...(matches.length ? { AND: matches } : {}),
    };
    const [all, waiting, answered, hidden, matching, rows] = await Promise.all([
      count("all"),
      count("waiting"),
      count("answered"),
      count("hidden"),
      this.prisma.collectionComment.count({ where: filtered }),
      this.prisma.collectionComment.findMany({
        where: {
          ...filtered,
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        select: discussionSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
      }),
    ]);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      data: {
        collections,
        counts: { all, waiting, answered, hidden },
        matching,
        comments: page.map(toDiscussion),
      },
      nextCursor: rows.length > limit && last ? timeIdCursor(last, scope) : null,
    };
  }

  /**
   * Manage › Access, for those who run the hub: everyone with access to its collections (or one of
   * them), by person, and its link-only collections with their links. The hub's managers and editors
   * are listed with their hub role on every collection; their direct shares stay unlisted while the
   * role covers them, as in Manage access. The owner isn't listed.
   */
  async access(hubId: string, userId: string, query: HubAccessQueryDto): Promise<HubAccess> {
    await this.requireRole(hubId, userId, true);
    const collections = await this.prisma.collection.findMany({
      where: await hubCollectionsFor(this.prisma, hubId, userId),
      select: { id: true, title: true, visibility: true, linkNonce: true, version: true },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    });
    const only = query.collectionId
      ? collections.find((collection) => collection.id === query.collectionId)
      : null;
    if (query.collectionId && !only) throw appError("not_found");
    const scope = only ? [only] : collections;
    const ids = scope.map((collection) => collection.id);
    const order = new Map(ids.map((id, index) => [id, index]));
    const titles = new Map(scope.map((collection) => [collection.id, collection.title]));
    const [hubPeople, shares, invitations] = await Promise.all([
      hubPeopleOf(this.prisma, hubId),
      this.prisma.collectionShare.findMany({
        where: { collectionId: { in: ids } },
        select: {
          collectionId: true,
          role: true,
          user: { select: { id: true, name: true, username: true } },
        },
        orderBy: [{ createdAt: "asc" }, { userId: "asc" }],
      }),
      this.prisma.collectionInvitation.findMany({
        where: { collectionId: { in: ids }, expiresAt: { gt: new Date() } },
        select: { id: true, collectionId: true, email: true, role: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);
    const inHub = new Set(hubPeople.map((person) => person.userId));
    const people = new Map<string, HubAccessPerson>();
    const grant = (
      key: string,
      person: Omit<HubAccessPerson, "grants" | "key">,
      collectionId: string,
      role: string,
      invitationId: string | null = null,
    ) => {
      const row = people.get(key) ?? { key, ...person, grants: [] };
      row.grants.push({
        collectionId,
        title: titles.get(collectionId) ?? "",
        role: wireToken(role, ["viewer", "contributor"]),
        invitationId,
      });
      people.set(key, row);
    };
    for (const share of shares)
      if (!inHub.has(share.user.id))
        grant(
          share.user.id,
          {
            userId: share.user.id,
            name: share.user.name,
            username: share.user.username,
            hubRole: null,
          },
          share.collectionId,
          share.role,
        );
    for (const invitation of invitations)
      grant(
        invitation.email,
        { userId: null, name: invitation.email, username: null, hubRole: null },
        invitation.collectionId,
        invitation.role,
        invitation.id,
      );
    for (const row of people.values())
      row.grants.sort(
        (a, b) => (order.get(a.collectionId) ?? 0) - (order.get(b.collectionId) ?? 0),
      );
    // Inactive members are People's to show; here the role still covers their direct shares.
    const roles = hubPeople.flatMap((person) =>
      person.role === "owner" || !person.active
        ? []
        : [
            {
              key: person.userId,
              userId: person.userId,
              name: person.name,
              username: person.username,
              hubRole: person.role,
              grants: scope.map((collection) => ({
                collectionId: collection.id,
                title: collection.title,
                role: null,
                invitationId: null,
              })),
            } satisfies HubAccessPerson,
          ],
    );
    return {
      collections: collections.map(({ id, title }) => ({ id, title })),
      collection: only ? { id: only.id, title: only.title } : null,
      people: [...people.values(), ...roles],
      links: scope.flatMap((collection) =>
        collection.visibility === "link" && collection.linkNonce
          ? [
              {
                id: collection.id,
                title: collection.title,
                linkKey: linkKey(collection.id, collection.linkNonce),
                version: Number(collection.version),
              },
            ]
          : [],
      ),
    };
  }
}

function toDiscussion(
  c: Prisma.CollectionCommentGetPayload<{ select: typeof discussionSelect }>,
): HubCommentRow {
  return {
    id: c.id,
    collectionId: c.collection.id,
    collectionTitle: c.collection.title,
    body: c.body,
    author: c.author,
    state:
      c.state === "hidden"
        ? "hidden"
        : c.replies.length
          ? "answered"
          : isQuestion(c.body)
            ? "waiting"
            : "comment",
    replies: c._count.replies,
    createdAt: c.createdAt.toISOString(),
  };
}

function toRow(
  c: Prisma.CollectionGetPayload<{ select: typeof rowSelect }>,
  saves: number,
): HubCollectionRow {
  return {
    id: c.id,
    title: c.title,
    visibility: wireToken(c.visibility, visibilities),
    held: c.hold?.active ?? false,
    madeBy: c.creator,
    links: c._count.resources,
    saves: readerCount(saves),
    updatedAt: c.updatedAt.toISOString(),
  };
}
