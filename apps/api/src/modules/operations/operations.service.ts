import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  type AccountOperationAction,
  type AuditLogEntry,
  auditKindOf,
  type HubRole,
  type ManagedCollection,
  type ManagedCollectionAction,
  type OperationCommand,
  type OperationResult,
  type OperatorAccount,
  type OperatorAccountDetail,
  type OperatorCollection,
  type TeamRole,
  type WaitingInvitation,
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
import { decodeCursor, encodeCursor } from "../../common/utils/cursor.util";
import { wireToken } from "../../common/utils/wire-token";
import { serverSecret } from "../../config/secret";
import { authorityContext } from "../../database/authority-context";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import { availableAccountActions, mayActOn } from "../../operations/account-actions";
import { deletionWaitMs } from "../../operations/account-deletion";
import { holds, type TeamPower, teamRoleOf } from "../../operations/team-policy";
import { revokeAccountAccess } from "../../sessions/revoke-account";
import { sessionToken } from "../../sessions/sessions";
import type { SignInClient } from "../../signin/client";
import { problem, SIGN_IN_CLIENT } from "../../signin/sign-in.service";
import { visitorOf } from "../../signin/visitor";
import { visibilities } from "../collections/dto/visibility";
import { heldFromMember, hubCollectionsFor, openCollections } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { currentHub, hubRole, rolesInHub, runsHub } from "../hubs/current-hub";
import type { AccountListQueryDto } from "./operations.dto";

export type OperatorRequest = RequestWithId & { user: AuthUser };
@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
    @Inject(SIGN_IN_CLIENT) private readonly signIn: SignInClient | null,
  ) {}

  /**
   * Team work: the actor's role is read in the transaction on each request and must hold `power`;
   * a cookie session only, recently proved for writes. `work` gets the role for its own checks.
   */
  async run<T>(
    req: OperatorRequest,
    mutation: boolean,
    work: (role: TeamRole) => Promise<T>,
    power: TeamPower = "content",
  ): Promise<T> {
    const result = await this.runWithOutcome(req, mutation, work, power);
    if ("error" in result) throw result.error;
    return result.value;
  }

  // Return denials as data so callers composing authority transactions can
  // commit their evidence before propagating the error outside the outer lock.
  private async runWithOutcome<T>(
    req: OperatorRequest,
    mutation: boolean,
    work: (role: TeamRole) => Promise<T>,
    power: TeamPower,
  ) {
    // Operations owns its transaction, including audited denials; its controllers
    // are marked @Authority("owns-transaction").
    return this.prisma.withAuthority(async () => {
      const actor = req.user;
      const session = await recheckSession(this.prisma, actor);
      if (!session) return { error: appError("unauthorized") };
      const role = await teamRoleOf(this.prisma, actor.userId);
      const cookie = sessionToken(req.headers.cookie) !== null;
      const error =
        !role || !holds(role, power) || !cookie || req.headers.authorization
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
        return { value: await work(role as TeamRole) };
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
  private accountSelect = (at: Date) =>
    ({
      id: true,
      name: true,
      username: true,
      email: true,
      emailVerified: true,
      lastLoginAt: true,
      createdAt: true,
      accountState: true,
      selfDeactivated: true,
      stateReason: true,
      deletionScheduledFor: true,
      operationsVersion: true,
      ownedHubs: {
        where: { deletedAt: null },
        select: { id: true, handle: true, name: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
      hubMemberships: {
        where: { hub: { deletedAt: null } },
        select: { role: true, hub: { select: { id: true, handle: true, name: true } } },
        orderBy: [{ createdAt: "asc" }, { hubId: "asc" }],
      },
      teamMember: { select: { role: true, since: true } },
      _count: { select: { userSessions: { where: { expiresAt: { gt: at } } } } },
    }) satisfies Prisma.UserSelect;
  async accounts(
    where: Prisma.UserWhereInput,
    take: number,
    actor: { userId: string; role: TeamRole | null },
  ): Promise<OperatorAccount[]> {
    const rows = await this.prisma.user.findMany({
      where,
      select: this.accountSelect(new Date()),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
    });
    return rows.map((u) => {
      const state: OperatorAccount["state"] =
        u.accountState === "inactive"
          ? u.selfDeactivated
            ? "leaving"
            : "deactivated"
          : (u.accountState as "active" | "suspended");
      const account = {
        id: u.id,
        name: u.name,
        username: u.username,
        email: u.email,
        emailVerified: u.emailVerified,
        lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
        createdAt: u.createdAt.toISOString(),
        state,
        stateReason: state === "suspended" || state === "deactivated" ? u.stateReason : null,
        deletionOn: u.deletionScheduledFor?.toISOString() ?? null,
        hubs: [
          ...u.ownedHubs.map((hub) => ({ ...hub, role: "owner" as const })),
          ...u.hubMemberships.map((m) => ({ ...m.hub, role: m.role as HubRole })),
        ],
        teamRole: (u.teamMember?.role as TeamRole | undefined) ?? null,
        teamSince: u.teamMember?.since.toISOString() ?? null,
        sessions: u._count.userSessions,
        handOver: u.ownedHubs.map(({ id, name }) => ({ id, name })),
        version: u.operationsVersion,
      };
      return { ...account, availableActions: availableAccountActions(account, actor) };
    });
  }
  // Exact user IDs, or name, username, email or hub handle fragments; with three letters or more,
  // the invitations waiting for an address that contains them. The search text itself is never
  // written to the audit.
  listAccounts(req: OperatorRequest, query: AccountListQueryDto) {
    return this.run(
      req,
      false,
      async (role) => {
        const key = query.q?.trim().toLowerCase().replace(/^@/, "") ?? "";
        const page = this.page(query, `accounts:${key}`);
        const words = key.split(/\s+/).filter(Boolean);
        const match: Prisma.UserWhereInput = isUUID(key)
          ? { id: key }
          : {
              AND: words.map((word) => ({
                OR: [
                  { name: { contains: word, mode: "insensitive" as const } },
                  { email: { contains: word, mode: "insensitive" as const } },
                  { username: { contains: word } },
                  { ownedHubs: { some: { handle: { contains: word } } } },
                ],
              })),
            };
        const rows = await this.accounts({ AND: [page.where, match] }, page.limit + 1, {
          userId: req.user.userId,
          role,
        });
        await this.audit(req, {
          action: key ? "accounts.lookup" : "accounts.list",
          ...(key && rows.length === 1 ? { targetUserId: rows[0].id } : {}),
          outcome: !key || rows.length ? "success" : "no_match",
        });
        const invitations = key.length >= 3 && !page.cursor ? await this.waiting(key) : [];
        return { ...this.paged(rows, page), invitations };
      },
      "accounts",
    );
  }
  /** Invitations waiting for an address that contains the search: to a hub, the team, a collection. */
  private async waiting(key: string): Promise<WaitingInvitation[]> {
    const now = new Date();
    const email = { contains: key, mode: "insensitive" as const };
    const [hubs, team, collections] = await Promise.all([
      this.prisma.hubInvitation.findMany({
        where: { email, expiresAt: { gt: now }, hub: { deletedAt: null } },
        select: { email: true, role: true, sentAt: true, expiresAt: true, hub: true },
        orderBy: { sentAt: "desc" },
        take: 20,
      }),
      this.prisma.serviceInvitation.findMany({
        where: { email, state: "pending", expiresAt: { gt: now }, role: { not: "admin" } },
        select: { email: true, role: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      this.prisma.collectionInvitation.findMany({
        where: { email, expiresAt: { gt: now } },
        select: {
          email: true,
          role: true,
          createdAt: true,
          expiresAt: true,
          collection: { select: { id: true, title: true, hubId: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);
    return [
      ...hubs.map((v) => ({
        email: v.email,
        kind: "hub" as const,
        role: v.role,
        to: { id: v.hub.id, name: v.hub.name },
        hubId: v.hub.id,
        sentAt: v.sentAt.toISOString(),
        expiresAt: v.expiresAt.toISOString(),
      })),
      ...team.map((v) => ({
        email: v.email,
        kind: "team" as const,
        role: v.role,
        to: null,
        hubId: null,
        sentAt: v.createdAt.toISOString(),
        expiresAt: v.expiresAt.toISOString(),
      })),
      ...collections.map((v) => ({
        email: v.email,
        kind: "collection" as const,
        role: v.role,
        to: { id: v.collection.id, name: v.collection.title },
        hubId: v.collection.hubId,
        sentAt: v.createdAt.toISOString(),
        expiresAt: v.expiresAt.toISOString(),
      })),
    ];
  }
  /** One account opened in place; how it signs in is read from the sign-in service after. */
  async account(req: OperatorRequest, id: string): Promise<OperatorAccountDetail | null> {
    const found = await this.run(
      req,
      false,
      async (role) => {
        const [account] = await this.accounts({ id }, 1, { userId: req.user.userId, role });
        const subject = account
          ? (
              await this.prisma.user.findUniqueOrThrow({
                where: { id },
                select: { authSubject: true },
              })
            ).authSubject
          : null;
        await this.audit(req, {
          action: "account.read",
          targetUserId: account?.id,
          outcome: account ? "success" : "no_match",
        });
        return account ? { account, subject } : null;
      },
      "accounts",
    );
    if (!found) return null;
    return { ...found.account, signsInWith: await this.signsInWith(req, found.subject) };
  }
  private async signsInWith(req: OperatorRequest, subject: string | null) {
    if (!this.signIn || !subject) return null;
    try {
      const p = await this.signIn.person(visitorOf(req), subject);
      return { passkeys: p.passkeys, password: p.password, authenticator: p.totp };
    } catch {
      problem("person_unavailable", "warn");
      return null;
    }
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
      reason: c.hold?.reason ?? null,
      updatedAt: c.hold?.updatedAt.toISOString() ?? null,
    };
  }
  async command(req: OperatorRequest, command: OperationCommand) {
    return this.run(req, true, async (role) => {
      const { action, targetId, version, operationId } = command;
      // The team member's words, kept with the action and on the hold or account; never logged.
      const reason = command.reason.trim();
      if (!reason) throw appError("bad_request");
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
        // Accounts are managers' and the admin's, only below their own role; Deactivate and
        // Reactivate are the admin's. Someone leaving is theirs alone to cancel.
        const tx = authorityContext.getStore();
        if (!tx) throw new Error("Missing authority transaction");
        const [account] = await this.accounts({ id: targetId }, 1, {
          userId: req.user.userId,
          role,
        });
        if (!account) throw appError("not_found");
        if (!mayActOn({ userId: req.user.userId, role }, account, action as AccountOperationAction))
          throw appError("forbidden");
        if (account.version !== version) throw appError("version_conflict");
        if (!account.availableActions.includes(action as AccountOperationAction))
          throw appError("conflict");
        if (action === "account.deactivate" && account.handOver.length)
          throw appError("hand_over_required");
        beforeState = account.state;
        state =
          action === "account.suspend"
            ? "suspended"
            : action === "account.deactivate"
              ? "deactivated"
              : action === "sessions.revoke"
                ? beforeState
                : "active";
        const target = await tx.user.findUniqueOrThrow({
          where: { id: targetId },
          select: { email: true },
        });
        if (action === "sessions.revoke")
          await tx.userSession.deleteMany({ where: { userId: targetId } });
        else if (state !== "active")
          await revokeAccountAccess(tx, targetId, target.email, serverSecret());
        resultVersion = version + 1;
        await tx.user.update({
          where: { id: targetId },
          data: {
            operationsVersion: resultVersion,
            ...(action === "sessions.revoke"
              ? {}
              : {
                  accountState: state === "deactivated" ? "inactive" : state,
                  selfDeactivated: false,
                  stateReason: state === "active" ? null : reason,
                  suspendedAt: state === "suspended" ? new Date() : null,
                  // Deactivated: deleted in 30 days unless the admin reactivates it first.
                  deletionScheduledFor:
                    state === "deactivated" ? new Date(Date.now() + deletionWaitMs) : null,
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
  }

  async managedAudit(req: OperatorRequest, query: AuditLogQueryDto) {
    const result = await this.prisma.withAuthority(async () => {
      const userId = req.user.userId;
      const operator = (await teamRoleOf(this.prisma, userId)) !== null;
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
      return operator ? this.runWithOutcome(req, false, work, "content") : { value: await work() };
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
