import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type {
  AuditAction,
  CommentAuthor,
  CommentScopeRef,
  CommentThreads,
  CommentView,
} from "@ntumie/types";
import { recordAudit } from "src/common/audit";
import { ResourceKind } from "src/common/enums/resource-kind.enum";
import { appError } from "src/common/errors/app-exception";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { readTimeIdCursor, timeIdCursor } from "src/common/utils/cursor.util";
import { PrismaService } from "src/database/prisma.service";
import { type Collection, type CollectionComment, Prisma } from "src/generated/prisma/client";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { rolesInHub, runsHub } from "../hubs/current-hub";
import { blockedIn } from "../hubs/hub-blocks.service";
import { ownedHubLinks } from "../hubs/hub-people";
import { notifyComment } from "../notifications/notify";
import { reportedAt } from "../reports/reported";
import type { CreateCommentDto, UpdateCommentDto } from "./dto/comment.dto";

const REPLY_LIMIT = 100;

// Comments follow the collection's own access: anyone who can read may read the
// discussion; signed-in readers may post and reply while comments are on and
// the collection is not on hold. Owners and contributors moderate (hide, mark the
// answer); authors edit or delete their own words. Nothing here grants access
// to the collection or to anything it references.
@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
  ) {}

  private async collection(id: string) {
    const collection = await this.prisma.collection.findUnique({ where: { id } });
    if (!collection) throw new NotFoundException("Collection not found");
    return collection;
  }

  private async viewerAccess(collection: Collection, viewer: AuthUser | null, token?: string) {
    const access = await this.policy.requireRead(collection, viewer, token);
    const held = Boolean(await this.policy.holdReason(collection));
    return {
      moderator: access.keeps,
      inHub: Boolean(access.hubRole),
      runs: Boolean(viewer) && runsHub(access.hubRole),
      held,
      // A link reader who wasn't added reads the discussion but can't write in it (prototype).
      linkOnly: access.viaLinkKey,
      canComment: Boolean(viewer) && !held && !access.viaLinkKey,
    };
  }

  // Someone blocked in the hub writes nothing in it, told neutrally: no new comment, no edit, no
  // answer marked. Its own people are never blocked, so they skip the read. Removing their own
  // words stays open to them.
  private async refuseBlocked(collection: Collection, user: AuthUser, inHub: boolean) {
    if (!inHub && (await blockedIn(this.prisma, collection.hubId, user.userId)))
      throw appError("forbidden");
  }

  private async comment(id: string) {
    const comment = await this.prisma.collectionComment.findUnique({ where: { id } });
    if (!comment) throw appError("not_found");
    return comment;
  }

  // A comment the viewer cannot read the collection of looks missing.
  private async requireModerator(comment: CollectionComment, user: AuthUser) {
    const collection = await this.collection(comment.collectionId);
    const access = await this.policy.resolve(collection, user);
    if (!access.canRead) throw appError("not_found");
    if (!access.keeps) throw new ForbiddenException("Forbidden");
    return collection;
  }

  async list(
    collectionId: string,
    viewer: AuthUser | null,
    token: string | undefined,
    query: {
      cursor?: string;
      limit?: number;
      replyTo?: string;
      replyCursor?: string;
      answered?: boolean;
    },
  ): Promise<{ data: CommentThreads; nextCursor: string | null }> {
    const collection = await this.collection(collectionId);
    const { moderator, runs, canComment } = await this.viewerAccess(collection, viewer, token);
    const limit = query.limit ?? 20;
    const cursor = query.cursor ? readTimeIdCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw appError("invalid_cursor");
    const states = moderator ? ["visible", "hidden"] : ["visible"];
    // A question counts as answered when a reply the viewer can see is marked.
    const hasAnswer = { replies: { some: { accepted: true, state: { in: states } } } };
    // Both Discussion counts in one statement: the threads (as All counts them), and those answered.
    const [{ total, answered }] = await this.prisma.$queryRaw<
      Array<{ total: number; answered: number }>
    >`
      SELECT COUNT(*) FILTER (WHERE c.parent_id IS NULL)::int AS total,
        COUNT(*) FILTER (
          WHERE c.parent_id IS NULL AND EXISTS (
            SELECT 1 FROM collection_comments r
            WHERE r.parent_id = c.id AND r.accepted AND r.state IN (${Prisma.join(states)})
          )
        )::int AS answered
      FROM collection_comments c
      WHERE c.collection_id = ${collectionId}::uuid AND c.state IN (${Prisma.join(states)})
    `;
    // The pinned question (at most one) comes first on the first page, beside its page of the
    // others, in one read; the cursor runs over the others alone, so no page skips a question.
    const top = await this.prisma.collectionComment.findMany({
      where: {
        collectionId,
        parentId: null,
        ...(query.answered ? hasAnswer : {}),
        ...(cursor
          ? {
              pinnedAt: null,
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [
        ...(cursor ? [] : [{ pinnedAt: { sort: "desc", nulls: "last" } } as const]),
        { createdAt: "desc" },
        { id: "desc" },
      ],
      take: limit + (cursor ? 1 : 2),
    });
    const pinnedQuestion = cursor ? undefined : top.find((row) => row.pinnedAt);
    const rest = top.filter((row) => !row.pinnedAt);
    const others = rest.slice(0, limit);
    const page = pinnedQuestion ? [pinnedQuestion, ...others] : others;
    const last = others.at(-1);
    const nextCursor = rest.length > limit && last ? timeIdCursor(last) : null;
    if (
      Boolean(query.replyTo) !== Boolean(query.replyCursor) ||
      (query.replyTo && !page.some((row) => row.id === query.replyTo))
    )
      throw appError("invalid_cursor");
    const replyPages = await this.replyPages(
      collectionId,
      page.map((row) => row.id),
      moderator,
      query.replyTo,
      query.replyCursor,
    );
    const authors = await this.authors(collection, [
      ...page,
      ...[...replyPages.values()].flatMap((p) => p.rows),
    ]);
    const scopes = await this.scopes(page);
    const reported = await reportedAt(this.prisma, viewer?.userId, "comment", [
      ...page.map((row) => row.id),
      ...[...replyPages.values()].flatMap((p) => p.rows.map((row) => row.id)),
    ]);
    const shown = (row: CollectionComment) =>
      row.state === "visible" || (row.state === "hidden" && moderator);
    const comments = page.flatMap((question) => {
      const replyPage = replyPages.get(question.id) ?? { rows: [], nextCursor: null };
      const answers = replyPage.rows.map((reply) =>
        this.view(reply, [], authors, viewer, moderator, scopes, reported),
      );
      // A removed question stays only as a placeholder for its replies.
      if (!shown(question) && !answers.length) return [];
      return [
        {
          ...this.view(question, answers, authors, viewer, moderator, scopes, reported),
          repliesNextCursor: replyPage.nextCursor,
        },
      ];
    });
    return {
      data: {
        comments,
        canComment,
        canPin: runs && canComment,
        total,
        answered,
      },
      nextCursor,
    };
  }

  private async replyPages(
    collectionId: string,
    parentIds: string[],
    moderator: boolean,
    continuedParent?: string,
    encoded?: string,
  ) {
    const cursor = encoded ? readTimeIdCursor<{ p: string }>(encoded) : null;
    if (encoded && (!cursor || cursor.p !== continuedParent)) throw appError("invalid_cursor");
    const pages = new Map<string, { rows: CollectionComment[]; nextCursor: string | null }>();
    if (!parentIds.length) return pages;
    const states = moderator ? ["visible", "hidden"] : ["visible"];
    const accepted = await this.prisma.collectionComment.findMany({
      where: { collectionId, parentId: { in: parentIds }, state: { in: states }, accepted: true },
    });
    const answers = new Map(accepted.map((row) => [row.parentId, row]));
    // Rank within each question, after visibility and cursor filtering. Fetch
    // one extra ordinary reply per thread; the accepted answer reserves a slot.
    // Explicit aliases keep the raw result identical to Prisma's comment rows.
    const replies = await this.prisma.$queryRaw<CollectionComment[]>(Prisma.sql`
      SELECT id, collection_id AS "collectionId", author_user_id AS "authorUserId",
        parent_id AS "parentId", section_id AS "sectionId", item_id AS "itemId",
        body, state, accepted, hidden_by_user_id AS "hiddenByUserId", hidden_by_team AS "hiddenByTeam",
        version, edited_at AS "editedAt", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY parent_id ORDER BY created_at, id) AS rank
        FROM collection_comments
        WHERE collection_id = ${collectionId}::uuid
          AND parent_id IN (${Prisma.join(parentIds.map((id) => Prisma.sql`${id}::uuid`))})
          AND state IN (${Prisma.join(states)}) AND accepted = false
          ${
            cursor
              ? Prisma.sql`AND (parent_id <> ${continuedParent}::uuid OR
            created_at > ${cursor.createdAt} OR (created_at = ${cursor.createdAt} AND id > ${cursor.id}::uuid))`
              : Prisma.empty
          }
      ) AS ranked
      WHERE rank <= ${REPLY_LIMIT + 1}
      ORDER BY parent_id, created_at, id
    `);
    const grouped = new Map<string, CollectionComment[]>();
    for (const reply of replies) {
      if (!reply.parentId) continue;
      const rows = grouped.get(reply.parentId) ?? [];
      rows.push(reply);
      grouped.set(reply.parentId, rows);
    }
    for (const parentId of parentIds) {
      const answer = answers.get(parentId);
      const limit = REPLY_LIMIT - (answer ? 1 : 0);
      const all = grouped.get(parentId) ?? [];
      const rows = all.slice(0, limit),
        last = rows.at(-1);
      pages.set(parentId, {
        rows: answer ? [answer, ...rows] : rows,
        nextCursor: all.length > limit && last ? timeIdCursor(last, { p: parentId }) : null,
      });
    }
    return pages;
  }

  private view(
    row: CollectionComment,
    replies: CommentView[],
    authors: Map<string, CommentAuthor>,
    viewer: AuthUser | null,
    moderator: boolean,
    scopes: Map<string, CommentScopeRef> = new Map(),
    reported: Map<string, string> = new Map(),
  ): CommentView {
    const readable = row.state === "visible" || (row.state === "hidden" && moderator);
    return {
      id: row.id,
      parentId: row.parentId,
      // Scope stays visible on removed questions so their replies keep context.
      section: (row.sectionId && scopes.get(row.sectionId)) || null,
      item: (row.itemId && scopes.get(row.itemId)) || null,
      body: readable ? row.body : null,
      state: row.state as CommentView["state"],
      hiddenByTeam: moderator && row.hiddenByTeam,
      accepted: row.accepted,
      pinned: Boolean(row.pinnedAt),
      author: row.authorUserId ? (authors.get(row.authorUserId) ?? null) : null,
      version: Number(row.version),
      createdAt: row.createdAt.toISOString(),
      editedAt: row.editedAt?.toISOString() ?? null,
      canEdit: row.state === "visible" && Boolean(viewer) && row.authorUserId === viewer?.userId,
      canModerate: moderator,
      reportedAt: reported.get(row.id) ?? null,
      // A question's author marks its answer, as do those who keep the collection.
      canMarkAnswer:
        !row.parentId &&
        row.state !== "deleted" &&
        (moderator || (Boolean(viewer) && row.authorUserId === viewer?.userId)),
      replies,
      repliesNextCursor: null,
    };
  }

  // Titles for the sections and items questions are about: a section's text,
  // or a link's page title. References show no title (their target may be unreadable).
  private async scopes(rows: CollectionComment[]) {
    const ids = [...new Set(rows.flatMap((row) => [row.sectionId, row.itemId]))].filter(
      (id): id is string => Boolean(id),
    );
    const refs = new Map<string, CommentScopeRef>();
    if (!ids.length) return refs;
    const resources = await this.prisma.resource.findMany({
      where: { id: { in: ids } },
      select: { id: true, kind: true, url: true, titleOverride: true },
    });
    const urls = resources.flatMap((resource) =>
      resource.kind === ResourceKind.EXTERNAL_LINK && resource.url ? [resource.url] : [],
    );
    const titles = new Map(
      (urls.length
        ? await this.prisma.linkMetadata.findMany({
            where: { url: { in: urls } },
            select: { url: true, title: true },
          })
        : []
      ).map((meta) => [meta.url, meta.title]),
    );
    for (const resource of resources)
      refs.set(resource.id, {
        id: resource.id,
        title:
          resource.kind === ResourceKind.HEADING
            ? resource.titleOverride
            : resource.kind === ResourceKind.EXTERNAL_LINK && resource.url
              ? (titles.get(resource.url) ?? null)
              : null,
      });
    return refs;
  }

  // Authors are people, whether or not they have a hub: each with their role in the collection's
  // hub (or as its contributor) and the oldest hub they own.
  private async authors(collection: Collection, rows: CollectionComment[]) {
    const ids = [...new Set(rows.flatMap((row) => (row.authorUserId ? [row.authorUserId] : [])))];
    if (!ids.length) return new Map<string, CommentAuthor>();
    const [users, roles, contributors, links] = await Promise.all([
      this.prisma.user.findMany({
        // A suspended author is hidden; one who left or was deactivated keeps their name, marked.
        where: { id: { in: ids }, accountState: { in: ["active", "inactive"] } },
        select: { id: true, username: true, name: true, accountState: true },
      }),
      rolesInHub(this.prisma, collection.hubId, ids),
      this.prisma.collectionShare.findMany({
        where: {
          collectionId: collection.id,
          role: "contributor",
          userId: { in: ids },
        },
        select: { userId: true },
      }),
      ownedHubLinks(this.prisma, ids),
    ]);
    const contributorIds = new Set(contributors.map((share) => share.userId));
    return new Map(
      users.map((person): [string, CommentAuthor] => [
        person.id,
        {
          userId: person.id,
          username: person.username,
          name: person.name,
          hubId: person.accountState === "active" ? (links.get(person.id) ?? null) : null,
          deactivated: person.accountState === "inactive",
          role: roles.get(person.id) ?? (contributorIds.has(person.id) ? "contributor" : null),
        },
      ]),
    );
  }

  // The mutated comment as its author/moderator now sees it (without replies).
  private async single(
    row: CollectionComment,
    collection: Collection,
    viewer: AuthUser,
    moderator: boolean,
  ) {
    return this.view(
      row,
      [],
      await this.authors(collection, [row]),
      viewer,
      moderator,
      await this.scopes([row]),
    );
  }

  async create(
    collectionId: string,
    user: AuthUser,
    token: string | undefined,
    dto: CreateCommentDto,
  ) {
    const collection = await this.collection(collectionId);
    const { moderator, inHub, held, linkOnly } = await this.viewerAccess(collection, user, token);
    if (held) throw appError("collection_held");
    if (linkOnly) throw appError("comment_needs_access");
    await this.refuseBlocked(collection, user, inHub);
    const body = dto.body.trim();
    if (!body) throw appError("bad_request");
    // Only questions name a section or attach an item; replies inherit theirs.
    if (dto.parentId && (dto.sectionId || dto.itemId)) throw appError("bad_request");
    if (dto.sectionId || dto.itemId) {
      const targets = await this.prisma.resource.findMany({
        where: {
          collectionId: collection.id,
          id: { in: [dto.sectionId, dto.itemId].filter((id): id is string => Boolean(id)) },
        },
        select: { id: true, kind: true },
      });
      const kind = (id?: string) => targets.find((target) => target.id === id)?.kind;
      if (dto.sectionId && kind(dto.sectionId) !== ResourceKind.HEADING)
        throw appError("bad_request");
      if (dto.itemId && (!kind(dto.itemId) || kind(dto.itemId) === ResourceKind.HEADING))
        throw appError("bad_request");
    }
    let parent: { body: string } | undefined;
    if (dto.parentId) {
      const found = await this.prisma.collectionComment.findUnique({
        where: { id: dto.parentId },
      });
      if (
        !found ||
        found.collectionId !== collection.id ||
        found.parentId ||
        found.state === "deleted"
      )
        throw appError("bad_request");
      parent = found;
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.collectionComment.create({
        data: {
          collectionId: collection.id,
          authorUserId: user.userId,
          parentId: dto.parentId ?? null,
          sectionId: dto.sectionId ?? null,
          itemId: dto.itemId ?? null,
          body,
        },
      });
      await notifyComment(tx, row as typeof row & { authorUserId: string }, collection, parent);
      return row;
    });
    return this.single(created, collection, user, moderator);
  }

  async update(id: string, user: AuthUser, dto: UpdateCommentDto) {
    const row = await this.comment(id);
    const collection = await this.collection(row.collectionId);
    const access = await this.policy.resolve(collection, user);
    if (!access.canRead) throw appError("not_found");
    if (row.authorUserId !== user.userId || row.state !== "visible")
      throw new ForbiddenException("Forbidden");
    await this.refuseBlocked(collection, user, Boolean(access.hubRole));
    if (Number(row.version) !== dto.version) throw appError("version_conflict");
    const body = dto.body.trim();
    if (!body) throw appError("bad_request");
    const updated = await this.prisma.collectionComment.updateManyAndReturn({
      where: { id, version: row.version },
      data: { body, editedAt: new Date(), version: { increment: 1 } },
    });
    if (!updated.length) throw appError("version_conflict");
    return this.single(updated[0], collection, user, access.keeps);
  }

  // Authors remove their own words. A question with replies keeps a placeholder.
  async remove(id: string, user: AuthUser) {
    const row = await this.comment(id);
    const collection = await this.collection(row.collectionId);
    const access = await this.policy.resolve(collection, user);
    if (!access.canRead) throw appError("not_found");
    if (row.authorUserId !== user.userId || row.state === "deleted")
      throw new ForbiddenException("Forbidden");
    const replies = await this.prisma.collectionComment.count({ where: { parentId: id } });
    if (replies)
      await this.prisma.collectionComment.update({
        where: { id },
        // The placeholder replaces the comment, a hidden one too: its author may always delete it.
        data: {
          state: "deleted",
          body: "[deleted]",
          hiddenByTeam: false,
          hiddenByUserId: null,
          accepted: false,
          pinnedAt: null,
          version: { increment: 1 },
        },
      });
    else await this.prisma.collectionComment.delete({ where: { id } });
    return { id, deleted: true };
  }

  async setHidden(id: string, user: AuthUser, hidden: boolean) {
    const row = await this.comment(id);
    const collection = await this.requireModerator(row, user);
    if (row.state === "deleted") throw appError("conflict");
    // One the Ntumie team hid stays hidden from readers.
    if (row.hiddenByTeam) throw appError("forbidden");
    const updated = await this.prisma.collectionComment.update({
      where: { id },
      data: hidden
        ? {
            state: "hidden",
            hiddenByUserId: user.userId,
            accepted: false,
            pinnedAt: null,
            version: { increment: 1 },
          }
        : { state: "visible", hiddenByUserId: null, version: { increment: 1 } },
    });
    await this.record(collection, user, hidden ? "comment.hidden" : "comment.shown", row);
    return this.single(updated, collection, user, true);
  }

  // One accepted answer per question; marking another replaces it. The question's author marks it,
  // as do those who keep the collection.
  async setAccepted(id: string, user: AuthUser, accepted: boolean) {
    const row = await this.comment(id);
    const collection = await this.collection(row.collectionId);
    const access = await this.policy.resolve(collection, user);
    if (!access.canRead) throw appError("not_found");
    if (!row.parentId || row.state !== "visible") throw appError("bad_request");
    if (!access.keeps && (await this.comment(row.parentId)).authorUserId !== user.userId)
      throw new ForbiddenException("Forbidden");
    await this.refuseBlocked(collection, user, Boolean(access.hubRole));
    const updated = await this.prisma.$transaction(async (tx) => {
      if (accepted)
        await tx.collectionComment.updateMany({
          where: { parentId: row.parentId, accepted: true, id: { not: id } },
          data: { accepted: false, version: { increment: 1 } },
        });
      const saved = await tx.collectionComment.update({
        where: { id },
        data: { accepted, version: { increment: 1 } },
      });
      await this.record(
        collection,
        user,
        accepted ? "comment.answer_marked" : "comment.answer_unmarked",
        row,
        tx,
      );
      return saved;
    });
    return this.single(updated, collection, user, access.keeps);
  }

  // Those who run the hub pin one visible question to the top; pinning another replaces it.
  async setPinned(id: string, user: AuthUser, pinned: boolean) {
    const row = await this.comment(id);
    const collection = await this.collection(row.collectionId);
    const access = await this.policy.resolve(collection, user);
    if (!access.canRead) throw appError("not_found");
    if (!runsHub(access.hubRole)) throw new ForbiddenException("Forbidden");
    if (row.parentId || row.state !== "visible") throw appError("bad_request");
    if (await this.policy.holdReason(collection)) throw appError("collection_held");
    const updated = await this.prisma.$transaction(async (tx) => {
      // One pin at a time per collection: two at once would both see nothing to replace.
      await tx.$executeRaw`SELECT 1 FROM collections WHERE id = ${row.collectionId}::uuid FOR UPDATE`;
      if (pinned)
        await tx.collectionComment.updateMany({
          where: { collectionId: row.collectionId, pinnedAt: { not: null }, id: { not: id } },
          data: { pinnedAt: null },
        });
      return tx.collectionComment.update({
        where: { id },
        data: { pinnedAt: pinned ? new Date() : null },
      });
    });
    return this.single(updated, collection, user, access.keeps);
  }

  // Moderation is part of the collection's activity (ADR-0015); the comment's
  // author is the target person.
  private record(
    collection: Collection,
    user: AuthUser,
    action: AuditAction,
    comment: CollectionComment,
    tx: Prisma.TransactionClient = this.prisma as unknown as Prisma.TransactionClient,
  ) {
    return recordAudit(tx, {
      hubId: collection.hubId,
      actorUserId: user.userId,
      collectionId: collection.id,
      ...(comment.authorUserId ? { targetUserId: comment.authorUserId } : {}),
      action,
    });
  }
}
