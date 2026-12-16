import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  type AuditLogEntry,
  auditKindOf,
  type HubRole,
  type ManagedCollection,
  type ManagedCollectionAction,
  type OperationAction,
  type OperationCommand,
  type OperationReason,
  type OperationResult,
  type OperatorAccount,
  type OperatorAccountDetail,
  type OperatorCollection,
} from "@ntumie/types";
import { isUUID } from "class-validator";
import { recheckSession } from "src/common/authority.interceptor";
import {
  auditPage,
  auditResult,
  auditUsernames,
  resolveAuditFilters,
} from "../../common/audit-query";
import { auditSearchIds } from "../../common/audit-search";
import type { AuditLogQueryDto } from "../../common/dto/audit-query.dto";
import type { CursorQueryDto } from "../../common/dto/cursor-query.dto";
import { AppException, appError } from "../../common/errors/app-exception";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import type { RequestWithId } from "../../common/middleware/request-id";
import { emitEvent } from "../../common/observability/telemetry";
import { decodeCursor, encodeCursor } from "../../common/utils/cursor.util";
import { wireToken } from "../../common/utils/wire-token";
import { readSecret } from "../../config/secret";
import { authorityContext } from "../../database/authority-context";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import { availableAccountActions } from "../../operations/account-actions";
import { deleteAccountData } from "../../operations/account-deletion";
import { revokeAccountAccess } from "../../sessions/revoke-account";
import { sessionToken } from "../../sessions/sessions";
import type { SignInClient } from "../../signin/client";
import { SIGN_IN_CLIENT } from "../../signin/sign-in.service";
import { visitorOf } from "../../signin/visitor";
import { visibilities } from "../collections/dto/visibility";
import { heldFromMember, hubCollectionsFor, openCollections } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { currentHub, hubRole, rolesInHub, runsHub } from "../hubs/current-hub";
import type { AccountListQueryDto } from "./operations.dto";

export type OperatorRequest = RequestWithId & { user: AuthUser };
const reasons: Record<OperationAction, readonly OperationReason[]> = {
  "account.suspend": ["spam", "harmful_content", "account_compromise", "owner_request"],
  "account.deactivate": ["owner_request", "access_administration"],
  "account.delete": ["owner_request", "spam", "harmful_content", "access_administration"],
  "account.reactivate": ["mistake_corrected", "review_completed", "owner_request"],
  "sessions.revoke": ["account_compromise", "owner_request", "access_administration"],
  "collection.hold": ["spam", "harmful_content", "owner_request"],
  "collection.release": ["mistake_corrected", "review_completed", "owner_request"],
  "collection.restrict_access": ["spam", "harmful_content", "owner_request"],
};
@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
    @Inject(SIGN_IN_CLIENT) private readonly signIn: SignInClient | null,
  ) {}

  async run<T>(
    req: OperatorRequest,
    mutation: boolean,
    work: () => Promise<T>,
    capability: "operator" | "admin" = "operator",
  ): Promise<T> {
    const result = await this.runWithOutcome(req, mutation, work, capability);
    if ("error" in result) throw result.error;
    return result.value;
  }

  // Return denials as data so callers composing authority transactions can
  // commit their evidence before propagating the error outside the outer lock.
  private async runWithOutcome<T>(
    req: OperatorRequest,
    mutation: boolean,
    work: () => Promise<T>,
    capability: "operator" | "admin" = "operator",
  ) {
    // Operations owns its transaction, including audited denials; its controllers
    // are marked @Authority("owns-transaction").
    return this.prisma.withAuthority(async () => {
      const actor = req.user;
      const session = await recheckSession(this.prisma, actor);
      if (!session) return { error: appError("unauthorized") };
      const grant = await this.prisma.operatorGrant.findUnique({ where: { userId: actor.userId } });
      const admin = await this.prisma.adminGrant.findUnique({ where: { userId: actor.userId } });
      const authorized = capability === "admin" ? !!admin : !!admin || !!grant;
      const cookie = sessionToken(req.headers.cookie) !== null;
      const error =
        !authorized || !cookie || req.headers.authorization
          ? appError("forbidden")
          : mutation && (!session.verifiedAt || session.verifiedAt.getTime() < Date.now() - 300_000)
            ? appError("recent_auth_required")
            : null;
      if (error) {
        await this.audit(req, { action: "access.denied", outcome: "denied" });
        return { error };
      }
      await this.prisma.$executeRawUnsafe("SAVEPOINT operator_work");
      try {
        return { value: await work() };
      } catch (error) {
        if (!(error instanceof AppException)) throw error;
        await this.prisma.$executeRawUnsafe("ROLLBACK TO SAVEPOINT operator_work");
        await this.audit(req, { action: "action.denied", outcome: "denied" });
        return { error };
      }
    });
  }
  async audit(
    req: OperatorRequest,
    data: Omit<Prisma.AuditLogUncheckedCreateInput, "actorKind" | "actorUserId">,
  ) {
    // Capture context now; never reconstruct past hub ownership on reads.
    const hubId = data.collectionId
      ? (
          await this.prisma.collection.findUnique({
            where: { id: data.collectionId },
            select: { hubId: true },
          })
        )?.hubId
      : undefined;
    return this.prisma.auditLog.create({
      data: {
        category: "operation",
        ...data,
        hubId,
        actorKind: "user",
        actorUserId: req.user.userId,
        requestId: (req as RequestWithId).requestId,
      },
    });
  }
  private accountSelect = {
    id: true,
    name: true,
    username: true,
    email: true,
    emailVerified: true,
    lastLoginAt: true,
    createdAt: true,
    accountState: true,
    operationsVersion: true,
    // An account's first hub stands for it in the operator's list.
    ownedHubs: {
      select: { id: true, handle: true, name: true },
      orderBy: { createdAt: "asc" },
      take: 1,
    },
    operatorGrant: { select: { userId: true } },
    adminGrant: { select: { userId: true } },
    _count: { select: { userSessions: { where: { expiresAt: { gt: new Date() } } } } },
  } as const;
  async accounts(
    where: Prisma.UserWhereInput,
    take: number,
    at = new Date(),
    actor?: { userId: string; admin: boolean },
  ): Promise<OperatorAccount[]> {
    const rows = await this.prisma.user.findMany({
      where,
      select: {
        ...this.accountSelect,
        _count: { select: { userSessions: { where: { expiresAt: { gt: at } } } } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
    });
    return rows.map((u) => {
      const account = {
        id: u.id,
        name: u.name,
        username: u.username,
        email: u.email,
        emailVerified: u.emailVerified,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        hub: u.ownedHubs[0] ?? null,
        createdAt: u.createdAt.toISOString(),
        state: u.accountState as OperatorAccount["state"],
        version: u.operationsVersion,
        sessions: u._count.userSessions,
        operator: !!u.operatorGrant,
        admin: !!u.adminGrant,
      };
      return { ...account, availableActions: availableAccountActions(account, actor) };
    });
  }
  // Exact user IDs, or username/email/hub handle fragments.
  // The search text itself is never written to the audit.
  listAccounts(req: OperatorRequest, query: AccountListQueryDto) {
    return this.run(req, false, async () => {
      const key = query.q?.trim().toLowerCase().replace(/^@/, "") ?? "";
      const page = this.page(query, `accounts:${key}`);
      const match: Prisma.UserWhereInput = key
        ? isUUID(key)
          ? { id: key }
          : {
              OR: [
                { email: { contains: key, mode: "insensitive" } },
                { username: { contains: key } },
                { ownedHubs: { some: { handle: { contains: key } } } },
              ],
            }
        : {};
      const admin = !!(await this.prisma.adminGrant.findUnique({
        where: { userId: req.user.userId },
      }));
      const rows = await this.accounts({ AND: [page.where, match] }, page.limit + 1, new Date(), {
        userId: req.user.userId,
        admin,
      });
      await this.audit(req, {
        action: key ? "accounts.lookup" : "accounts.list",
        ...(key && rows.length === 1 ? { targetUserId: rows[0].id } : {}),
        outcome: !key || rows.length ? "success" : "no_match",
      });
      return this.paged(rows, page);
    });
  }
  account(req: OperatorRequest, id: string) {
    return this.run(req, false, async () => {
      const at = new Date();
      const admin = !!(await this.prisma.adminGrant.findUnique({
        where: { userId: req.user.userId },
      }));
      const [account] = await this.accounts({ id }, 1, at, { userId: req.user.userId, admin });
      const details =
        account &&
        (await this.prisma.user.findUniqueOrThrow({
          where: { id },
          select: {
            image: true,
            updatedAt: true,
            suspensionReason: true,
            suspendedAt: true,
            userSessions: {
              where: { expiresAt: { gt: at } },
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 100,
              select: { id: true, createdAt: true, expiresAt: true, verifiedAt: true },
            },
          },
        }));
      await this.audit(req, {
        action: "account.read",
        targetUserId: account?.id,
        outcome: account ? "success" : "no_match",
      });
      if (!account || !details) return null;
      return {
        ...account,
        image: details.image,
        updatedAt: details.updatedAt.toISOString(),
        suspensionReason: details.suspensionReason,
        suspendedAt: details.suspendedAt?.toISOString() ?? null,
        sessionsAsOf: at.toISOString(),
        activeSessions: details.userSessions.map((s) => ({
          id: s.id,
          createdAt: s.createdAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
          verifiedAt: s.verifiedAt?.toISOString() ?? null,
          current: s.id === req.user.sessionId,
        })),
      } satisfies OperatorAccountDetail;
    });
  }
  // The team's collection review: public and held collections, found by ID or link. Search is
  // applied inside the authorized query, never used as evidence of access. A hub's own collections
  // are its Manage › Collections (HubManageService).
  async managedCollections(req: OperatorRequest, query: CursorQueryDto & { q?: string }) {
    return this.run(req, false, async () => {
      const q = query.q?.trim() ?? "";
      let search: Prisma.CollectionWhereInput = {};
      if (q) {
        let path = q;
        try {
          path = new URL(q, "http://link.invalid").pathname;
        } catch {
          /* No matching link. */
        }
        const rawId = isUUID(q) ? q : /^\/c\/([0-9a-f-]{36})\/?$/i.exec(path)?.[1];
        search = rawId && isUUID(rawId) ? { id: rawId.toLowerCase() } : { id: { in: [] } };
      }
      const page = this.page(query, `managed-collections:${req.user.userId}:${q}`);
      const access: Prisma.CollectionWhereInput[] = [
        { AND: [{ visibility: "public" }, openCollections] },
        { hold: { is: { active: true } } },
      ];
      const where: Prisma.CollectionWhereInput = {
        AND: [{ OR: access }, search, { createdAt: { lte: new Date(page.cutoff) } }],
      };
      // Let PostgreSQL compare the anchor's full timestamp, rather than passing
      // its millisecond-truncated JS Date back as the next page boundary.
      // A removed or newly inaccessible anchor requires an explicit reload.
      if (
        page.cursor &&
        !(await this.prisma.collection.findFirst({
          where: { AND: [where, { id: page.cursor.id }] },
          select: { id: true },
        }))
      )
        throw appError("invalid_cursor");
      const rows = await this.prisma.collection.findMany({
        where,
        ...(page.cursor ? { cursor: { id: page.cursor.id }, skip: 1 } : {}),
        include: { hub: { select: { handle: true } }, hold: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: page.limit + 1,
      });
      const items = await Promise.all(
        rows.map(async (c) => {
          const rights = await this.policy.resolve(c, req.user);
          const publicRead = (await this.policy.resolve(c, null)).canRead;
          const actions: ManagedCollectionAction[] = [];
          if (rights.canRead) actions.push("open", "share");
          if (rights.canWriteContent) actions.push("edit", "add_link");
          if (rights.canManage) actions.push("delete");
          if (publicRead || c.hold) actions.push(c.hold?.active ? "release" : "hold");
          return {
            id: c.id,
            hubId: c.hubId,
            hubHandle: c.hub.handle,
            title: rights.canRead ? c.title : null,
            visibility: rights.canRead ? wireToken(c.visibility, visibilities) : null,
            held: c.hold?.active ?? false,
            updatedAt: rights.canRead
              ? c.updatedAt.toISOString()
              : (c.hold?.updatedAt.toISOString() ?? null),
            availableActions: actions,
            createdAt: c.createdAt.toISOString(),
          } satisfies ManagedCollection & { createdAt: string };
        }),
      );
      await this.audit(req, { action: "collections.list", outcome: "success" });
      const result = this.paged(items, page);
      return { ...result, items: result.items.map(({ createdAt: _, ...item }) => item) };
    });
  }
  collection(req: OperatorRequest, id: string) {
    return this.run(req, false, async () => {
      const result = await this.collectionInfo(id);
      await this.audit(req, {
        action: "collection.inspect",
        collectionId: result?.id,
        outcome: result ? "success" : "no_match",
      });
      return result;
    });
  }
  private async collectionInfo(id: string): Promise<OperatorCollection | null> {
    const c = await this.prisma.collection.findUnique({
      where: { id },
      include: { hold: true, hub: { select: { handle: true } } },
    });
    if (!c) return null;
    if (!c.hold && !(await this.policy.resolve(c, null)).canRead) return null;
    return {
      id: c.id,
      hubId: c.hubId,
      hubHandle: c.hub?.handle ?? null,
      held: c.hold?.active ?? false,
      visibility: wireToken(c.visibility, visibilities),
      version: c.hold?.version ?? 0,
      reason: (c.hold?.reason as OperationReason) ?? null,
      updatedAt: c.hold?.updatedAt.toISOString() ?? null,
    };
  }
  async command(req: OperatorRequest, command: OperationCommand) {
    const removed: { subject: string | null } = { subject: null };
    const result = await this.run(req, true, async () => {
      const { action, targetId, reason, version, operationId } = command;
      if (!reasons[action].includes(reason)) throw appError("bad_request");
      const payloadHash = createHash("sha256")
        .update(JSON.stringify([action, targetId, reason, version]))
        .digest("hex");
      const previous = await this.prisma.auditLog.findUnique({
        where: { actorUserId_operationId: { actorUserId: req.user.userId, operationId } },
      });
      if (previous) {
        if (
          previous.payloadHash !== payloadHash ||
          previous.afterState === null ||
          previous.resultVersion === null
        )
          throw appError("conflict");
        return { action, targetId, state: previous.afterState, version: previous.resultVersion };
      }
      let beforeState: string;
      let state: string;
      let resultVersion: number;
      const collectionAction = action.startsWith("collection.");
      if (collectionAction) {
        const current = await this.collectionInfo(targetId);
        if (!current) throw appError("not_found");
        if (current.version !== version) throw appError("version_conflict");
        if (action === "collection.restrict_access") {
          // Set to Only people with access, its reason in the audit. Neither a hold nor the
          // private people cap stands in the way: the operator can always take it out of view.
          const row = await this.prisma.collection.findUniqueOrThrow({ where: { id: targetId } });
          beforeState = row.visibility;
          state = "private";
          // The operator's version is the hold's (collectionInfo); this changes only the collection.
          resultVersion = version;
          if (beforeState !== state)
            await this.prisma.collection.update({
              where: { id: targetId },
              data: { visibility: "private", version: { increment: 1 } },
            });
        } else {
          const held = action === "collection.hold";
          // An inactive historical hold does not authorize a new hold on private content.
          if (held && !current.held) {
            const c = await this.prisma.collection.findUniqueOrThrow({ where: { id: targetId } });
            if (!(await this.policy.resolve(c, null)).canRead) throw appError("not_found");
          }
          beforeState = current.held ? "held" : "clear";
          state = held ? "held" : "clear";
          if (beforeState === state) resultVersion = version;
          else {
            const row = await this.prisma.collectionHold.upsert({
              where: { collectionId: targetId },
              create: {
                collectionId: targetId,
                active: held,
                reason,
                actorUserId: req.user.userId,
              },
              update: {
                active: held,
                reason,
                actorUserId: req.user.userId,
                version: { increment: 1 },
              },
            });
            resultVersion = row.version;
            await this.prisma.collection.update({
              where: { id: targetId },
              data: { version: { increment: 1 } },
            });
          }
        }
      } else {
        const target = await this.prisma.user.findUnique({
          where: { id: targetId },
          include: { operatorGrant: true, adminGrant: true },
        });
        if (!target) throw appError("not_found");
        const actorAdmin = await this.prisma.adminGrant.findUnique({
          where: { userId: req.user.userId },
        });
        if (action === "account.delete" && !actorAdmin) throw appError("forbidden");
        if (target.adminGrant && action !== "sessions.revoke") throw appError("forbidden");
        if (
          !actorAdmin &&
          targetId !== req.user.userId &&
          (target.adminGrant || target.operatorGrant)
        )
          throw appError("forbidden");

        if (target.operationsVersion !== version) throw appError("version_conflict");
        beforeState = target.accountState;
        state =
          action === "account.suspend"
            ? "suspended"
            : action === "account.deactivate"
              ? "inactive"
              : action === "account.delete"
                ? "deleted"
                : action === "account.reactivate"
                  ? "active"
                  : beforeState;
        if (["account.suspend", "account.deactivate", "account.delete"].includes(action)) {
          if (targetId === req.user.userId) throw appError("forbidden");
        }
        if (action === "sessions.revoke")
          await this.prisma.userSession.deleteMany({ where: { userId: targetId } });
        if (action === "account.delete") {
          // Deleted at once: Ntumie's data now, the account at auth once this commits.
          const tx = authorityContext.getStore();
          if (!tx) throw new Error("Missing authority transaction");
          removed.subject = (await deleteAccountData(tx, targetId)).authSubject;
        } else if (["suspended", "inactive"].includes(state) && beforeState !== state) {
          const tx = authorityContext.getStore();
          if (!tx) throw new Error("Missing authority transaction");
          await revokeAccountAccess(
            tx,
            targetId,
            target.email,
            readSecret("BETTER_AUTH_SECRET") ?? "dev-better-auth-secret",
          );
        }
        const changed = beforeState !== state || action === "sessions.revoke";
        resultVersion = changed ? version + 1 : version;
        if (changed && action !== "account.delete")
          await this.prisma.user.update({
            where: { id: targetId },
            data: {
              accountState: state,
              operationsVersion: resultVersion,
              ...(action === "sessions.revoke"
                ? {}
                : {
                    suspensionReason: state === "suspended" ? reason : null,
                    suspendedAt: state === "suspended" ? new Date() : null,
                  }),
            },
          });
      }
      await this.audit(req, {
        action,
        reason,
        outcome: beforeState === state && action !== "sessions.revoke" ? "no_change" : "success",
        ...(collectionAction ? { collectionId: targetId } : { targetUserId: targetId }),
        beforeState,
        afterState: state,
        operationId,
        payloadHash,
        resultVersion,
      });
      return { action, targetId, state, version: resultVersion } satisfies OperationResult;
    });
    if (removed.subject) await this.removeAtAuth(req, removed.subject);
    return result;
  }

  /**
   * The account at auth, deleted once Ntumie's data is (auth tells the person). A failure leaves an
   * account with nothing behind it here, which signing in would start afresh: reported, and retried
   * by the same command, which finds the person already gone.
   */
  private async removeAtAuth(req: OperatorRequest, subject: string) {
    if (!this.signIn) return;
    try {
      await this.signIn.removePerson(visitorOf(req), subject);
    } catch {
      emitEvent("auth.diagnostic", { "signin.problem": "remove_person_failed" }, "error");
    }
  }
  async managedAudit(req: OperatorRequest, query: AuditLogQueryDto) {
    const result = await this.prisma.withAuthority(async () => {
      const userId = req.user.userId;
      const operator = Boolean(
        (await this.prisma.operatorGrant.findUnique({ where: { userId } })) ||
          (await this.prisma.adminGrant.findUnique({ where: { userId } })),
      );
      const work = async () => {
        const hub = await currentHub(this.prisma, userId);
        // The current hub's own events: those who run it read everyone's in it, an
        // editor their own. Sign-ins and security events are each person's own; the team's
        // authority adds its events and never another hub's content.
        const everyone = hub ? runsHub(await hubRole(this.prisma, userId, hub.id)) : false;
        const filters = await resolveAuditFilters(this.prisma, query);
        const page = auditPage(
          query,
          `global:${userId}:${operator}:${hub?.id ?? ""}:${everyone}:${JSON.stringify(filters)}`,
        );
        // One table and one keyset. Category preserves the existing authority boundary.
        const accessSql = Prisma.sql`((a.category = 'content' AND a.hub_id = ${hub?.id ?? null}::uuid
            AND (${everyone} OR a.actor_user_id = ${userId}::uuid))
          OR (a.category = 'authentication' AND a.actor_user_id = ${userId}::uuid)
          OR (${operator} AND a.category IN ('operation', 'authentication')))`;
        const searchIds = await auditSearchIds(
          this.prisma,
          filters,
          page,
          accessSql,
          hub ? { hubId: hub.id, except: await heldFromMember(this.prisma, userId) } : null,
        );
        const rows = await this.prisma.auditLog.findMany({
          // Filtering (including the exact PostgreSQL timestamp cursor) already ran in SQL.
          where: { id: { in: searchIds } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: page.limit + 1,
        });
        await this.prisma.auditLog.create({
          data: {
            category: operator ? "operation" : hub ? "content" : "authentication",
            actorUserId: userId,
            hubId: hub?.id,
            action: "audit.read",
            ...(operator || !hub ? { outcome: "success" } : {}),
          },
        });
        const usernames = await auditUsernames(this.prisma, rows);
        // Titles and roles only for the current hub's own events, whose readers are in it.
        const own = rows.filter((r) => r.category === "content" && hub && r.hubId === hub.id);
        const [titles, roles] = hub
          ? await Promise.all([
              this.prisma.collection
                .findMany({
                  where: {
                    AND: [
                      await hubCollectionsFor(this.prisma, hub.id, userId),
                      { id: { in: own.flatMap((r) => (r.collectionId ? [r.collectionId] : [])) } },
                    ],
                  },
                  select: { id: true, title: true },
                })
                .then((found) => new Map(found.map((c) => [c.id, c.title]))),
              rolesInHub(
                this.prisma,
                hub.id,
                own.flatMap((r) => (r.actorUserId ? [r.actorUserId] : [])),
              ),
            ])
          : [new Map<string, string>(), new Map<string, HubRole>()];
        const items: AuditLogEntry[] = rows.map((r) => ({
          id: r.id,
          createdAt: r.createdAt.toISOString(),
          actorKind: r.actorKind,
          actorUserId: r.actorUserId,
          actorUsername: usernames.get(r.actorUserId ?? "") ?? null,
          authority: r.authority,
          hubId: r.hubId,
          targetUserId: r.targetUserId,
          targetUsername: usernames.get(r.targetUserId ?? "") ?? null,
          collectionId: r.collectionId,
          resourceId: r.resourceId,
          invitationId: r.invitationId,
          action: r.action,
          role: r.role,
          reason: r.reason,
          outcome: r.outcome,
          beforeState: r.beforeState,
          afterState: r.afterState,
          kind: auditKindOf(r.category, r.action),
          ...(own.includes(r)
            ? {
                collectionTitle: titles.get(r.collectionId ?? "") ?? null,
                actorRole: roles.get(r.actorUserId ?? "") ?? null,
              }
            : { collectionTitle: null, actorRole: null }),
        }));
        return auditResult(this.prisma, items, page, filters);
      };
      return operator ? this.runWithOutcome(req, false, work) : { value: await work() };
    });
    if ("error" in result) throw result.error;
    return result.value;
  }
  page(query: CursorQueryDto, scope: string) {
    const key = createHash("sha256").update(scope).digest("hex");
    const cursor = query.cursor
      ? decodeCursor<{ id: string; at: string; cutoff: string; scope: string }>(query.cursor)
      : null;
    if (
      query.cursor &&
      (!cursor ||
        !isUUID(cursor.id ?? "") ||
        cursor.scope !== key ||
        !Number.isFinite(Date.parse(cursor.at)) ||
        !Number.isFinite(Date.parse(cursor.cutoff)) ||
        Date.parse(cursor.cutoff) > Date.now())
    )
      throw appError("invalid_cursor");
    const cutoff = cursor?.cutoff ?? new Date().toISOString();
    const where = {
      AND: [
        { createdAt: { lte: new Date(cutoff) } },
        ...(cursor
          ? [
              {
                OR: [
                  { createdAt: { lt: new Date(cursor.at) } },
                  { createdAt: new Date(cursor.at), id: { lt: cursor.id } },
                ],
              },
            ]
          : []),
      ],
    };
    return { where, limit: query.limit ?? 20, cutoff, scope: key, cursor };
  }
  paged<T extends { id: string; createdAt: string }>(
    rows: T[],
    page: { limit: number; cutoff: string; scope: string },
  ) {
    const items = rows.slice(0, page.limit),
      last = items.at(-1);
    return {
      items,
      meta: {
        limit: page.limit,
        nextCursor:
          rows.length > page.limit && last
            ? encodeCursor({
                id: last.id,
                at: last.createdAt,
                cutoff: page.cutoff,
                scope: page.scope,
              })
            : null,
      },
    };
  }
}
