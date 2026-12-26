import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  type AccountOperationAction,
  type AuditFacts,
  type AuditLogEntry,
  auditKindOf,
  type HoldCandidate,
  type HoldsView,
  type HubOperationAction,
  type HubRole,
  hubDeletionDays,
  type IdentityCheckRequest,
  type IdentityCheckResult,
  type IdentityCheckState,
  identityChecksADay,
  identityChecksAWeek,
  identityMatchesNeeded,
  type OperationCommand,
  type OperationResult,
  type OperatorAccount,
  type OperatorAccountDetail,
  type OperatorHub,
  type ReportsView,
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
import { auditKindsPresent, auditSearchIds } from "../../common/audit-search";
import type { AuditLogQueryDto } from "../../common/dto/audit-query.dto";
import type { CursorQueryDto } from "../../common/dto/cursor-query.dto";
import { AppException, appError } from "../../common/errors/app-exception";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import type { RequestWithId } from "../../common/middleware/request-id";
import { verifiedWebReadSource } from "../../common/middleware/web-read-source";
import { decodeCursor, encodeCursor } from "../../common/utils/cursor.util";
import { readSecret, serverSecret } from "../../config/secret";
import { authorityContext } from "../../database/authority-context";
import { PrismaService } from "../../database/prisma.service";
import { Prisma } from "../../generated/prisma/client";
import {
  availableAccountActions,
  mayActOn,
  mayVerifyIdentity,
} from "../../operations/account-actions";
import { deletionWaitMs } from "../../operations/account-deletion";
import { identityMatches } from "../../operations/identity-check";
import { holds, type TeamPower, teamRoleOf } from "../../operations/team-policy";
import { provedRecently } from "../../sessions/proof";
import { revokeAccountAccess } from "../../sessions/revoke-account";
import { sessionToken } from "../../sessions/sessions";
import type { SignInClient } from "../../signin/client";
import { problem, SIGN_IN_CLIENT } from "../../signin/sign-in.service";
import { visitorOf } from "../../signin/visitor";
import { heldFromMember, hubCollectionsFor } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { currentHub, hubRole, rolesInHub, runsHub } from "../hubs/current-hub";
import { notifyTeamAction } from "../notifications/notify";
import { collectionIdIn } from "./collection-id";
import { hubMatch, operatorHubs } from "./hub-operations";
import type { AccountListQueryDto, HoldsQueryDto, HubsQueryDto } from "./operations.dto";
import { closeReports, privateTitle, reportGroups, reportsOn, waiting } from "./report-operations";
import {
  type AuditReader,
  authenticationAccessSql,
  maskedFor,
  maskedSql,
  operationAccessSql,
} from "./team-audit";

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
          : mutation && !provedRecently(session.verifiedAt)
            ? appError("confirm_required")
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
    const hubId =
      data.hubId ??
      (data.collectionId
        ? (
            await this.prisma.collection.findUnique({
              where: { id: data.collectionId },
              select: { hubId: true },
            })
          )?.hubId
        : undefined);
    const category = data.category ?? "operation";
    // The team's own actions keep the country the network reports, never an address or device:
    // only as the web's server passed it on (its signed source proves the request came through it).
    const throughWeb = verifiedWebReadSource(
      req.headers["x-web-form-source"] as string | undefined,
      readSecret("WEB_SOURCE_SECRET"),
      Date.now(),
      "form",
    );
    const country = throughWeb ? req.headers["x-visitor-country"] : undefined;
    // Who on the team acted, as their role was then (an entry's Who); none for someone off the team.
    const team =
      category === "operation"
        ? await this.prisma.teamMember.findUnique({
            where: { userId: req.user.userId },
            select: { role: true },
          })
        : null;
    return this.prisma.auditLog.create({
      data: {
        ...data,
        category,
        hubId,
        actorKind: "user",
        actorUserId: req.user.userId,
        actorTeamRole: team?.role ?? null,
        requestId: (req as RequestWithId).requestId,
        ...(category === "operation" && typeof country === "string" && /^[A-Z]{2}$/.test(country)
          ? { country }
          : {}),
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
        const page = this.page(query, `accounts:${key}:${query.role ?? ""}:${query.state ?? ""}`);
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
        // The filters (Manage › Accounts' Role and Status); the count says how many they leave.
        const filters: Prisma.UserWhereInput[] = [
          ...(query.role === "none"
            ? [{ teamMember: null }]
            : query.role
              ? [{ teamMember: { role: query.role } }]
              : []),
          ...(query.state === "deactivated"
            ? [{ accountState: "inactive", selfDeactivated: false }]
            : query.state === "leaving"
              ? [{ accountState: "inactive", selfDeactivated: true }]
              : query.state
                ? [{ accountState: query.state }]
                : []),
        ];
        const filtered = Boolean(key || filters.length);
        const [rows, total, matching] = await Promise.all([
          this.accounts({ AND: [page.where, match, ...filters] }, page.limit + 1, {
            userId: req.user.userId,
            role,
          }),
          this.prisma.user.count(),
          filtered ? this.prisma.user.count({ where: { AND: [match, ...filters] } }) : null,
        ]);
        await this.audit(req, {
          action: key ? "accounts.lookup" : "accounts.list",
          ...(key && rows.length === 1 ? { targetUserId: rows[0].id } : {}),
          outcome: !key || rows.length ? "success" : "no_match",
        });
        const invitations = key.length >= 3 && !page.cursor ? await this.waiting(key) : [];
        const result = this.paged(rows, page);
        return {
          ...result,
          meta: { ...result.meta, total, matching: matching ?? total },
          invitations,
        };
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
        where: { email, revokedAt: null, expiresAt: { gt: now }, hub: { deletedAt: null } },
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
          collection: { select: { id: true, title: true, hubId: true, visibility: true } },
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
        // The team never reads a private collection's title.
        to: {
          id: v.collection.id,
          name: v.collection.visibility === "private" ? privateTitle : v.collection.title,
        },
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
        const identity =
          account && mayVerifyIdentity({ userId: req.user.userId, role }, account)
            ? await this.identityState(id)
            : null;
        const stateChange =
          account?.state === "suspended" || account?.state === "deactivated"
            ? await this.stateChange(id, account.state)
            : null;
        return account ? { account, subject, identity, stateChange } : null;
      },
      "accounts",
    );
    if (!found) return null;
    return {
      ...found.account,
      signsInWith: await this.signsInWith(req, found.subject),
      identity: found.identity,
      stateChange: found.stateChange,
    };
  }
  /** The team's latest suspension or deactivation of the account that left it in `state`. */
  private async stateChange(id: string, state: "suspended" | "deactivated") {
    const event = await this.prisma.auditLog.findFirst({
      where: {
        targetUserId: id,
        action: state === "suspended" ? "account.suspend" : "account.deactivate",
        afterState: state,
        outcome: "success",
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { actorUserId: true, createdAt: true },
    });
    if (!event) return null;
    const actor = event.actorUserId
      ? await this.prisma.user.findUnique({
          where: { id: event.actorUserId },
          select: { name: true },
        })
      : null;
    return { by: actor?.name ?? null, at: event.createdAt.toISOString() };
  }
  /**
   * Verify identity's checks on this account: the newest's count, and those left (3 a day and 5 a
   * week); `weekly` when the week's limit is the one that binds.
   */
  private async identityState(id: string): Promise<IdentityCheckState> {
    const checks = await this.prisma.auditLog.findMany({
      where: {
        action: "account.verify_identity",
        targetUserId: id,
        outcome: "success",
        createdAt: { gt: new Date(Date.now() - 7 * 86_400_000) },
      },
      orderBy: { createdAt: "desc" },
      select: { afterState: true, createdAt: true },
    });
    const last = checks[0];
    const day = checks.filter((c) => c.createdAt.getTime() > Date.now() - 86_400_000).length;
    const leftToday = identityChecksADay - day;
    const leftThisWeek = identityChecksAWeek - checks.length;
    return {
      last: last ? { matched: Number(last.afterState), at: last.createdAt.toISOString() } : null,
      left: Math.max(0, Math.min(leftToday, leftThisWeek)),
      weekly: leftThisWeek < leftToday,
    };
  }
  /**
   * Verify identity: someone who lost their way in writes to support from the account's address with
   * three answers only they know; support types them and learns only how many matched, never the
   * account's records or which answer was wrong. Three checks an account a day and five a week, each audited with its
   * count and reason, never the answers.
   */
  async verifyIdentity(
    req: OperatorRequest,
    id: string,
    dto: IdentityCheckRequest,
  ): Promise<IdentityCheckResult> {
    return this.run(
      req,
      true,
      async (role) => {
        const tx = authorityContext.getStore();
        if (!tx) throw new Error("Missing authority transaction");
        const reason = dto.reason.trim();
        if (
          !reason ||
          !(dto.privateCollection?.trim() || dto.sharedWith?.trim() || dto.link?.trim())
        )
          throw appError("bad_request");
        const [account] = await this.accounts({ id }, 1, { userId: req.user.userId, role });
        if (!account) throw appError("not_found");
        if (!mayVerifyIdentity({ userId: req.user.userId, role }, account))
          throw appError("forbidden");
        // One check at a time per account, so the day's limit holds under a race.
        await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${id}::uuid FOR UPDATE`;
        const { left } = await this.identityState(id);
        if (!left) throw appError("too_many_requests");
        const matched = await identityMatches(tx, id, dto);
        await this.audit(req, {
          action: "account.verify_identity",
          targetUserId: id,
          reason,
          afterState: String(matched),
          outcome: "success",
        });
        return { matched, needed: identityMatchesNeeded, left: left - 1 };
      },
      "accounts",
    );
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
  /**
   * Manage › Holds: one search for both. A pasted link or ID names a public, open collection that
   * isn't held (never anything else), to hold; otherwise the words narrow the held list (title, hub
   * or reason). The held list is newest first, as the public saw each when it was held, with how many
   * are held and how many match. The team never opens a held collection: its row is the hold's own
   * snapshot.
   */
  async holds(req: OperatorRequest, query: HoldsQueryDto) {
    return this.run(req, false, async () => {
      const q = query.q?.trim() ?? "";
      const named = q ? collectionIdIn(q) : null;
      // Every word in the held collection's title, its hub's handle or the reason.
      const words = named ? [] : q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
      const narrowed = named
        ? Prisma.sql`AND h.collection_id = ${named}::uuid`
        : words.length
          ? Prisma.sql`AND ${Prisma.join(
              words.map((word) => {
                const like = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
                return Prisma.sql`(h.title ILIKE ${like} OR h.hub_handle ILIKE ${like} OR h.reason ILIKE ${like})`;
              }),
              " AND ",
            )}`
          : Prisma.empty;
      let found: HoldCandidate | null = null;
      if (named && !query.cursor) {
        const c = await this.holdable(named);
        found = c && !c.held ? c.candidate : null;
        await this.audit(req, {
          action: "collection.inspect",
          collectionId: found?.id,
          outcome: found ? "success" : "no_match",
        });
      }
      const page = this.page(query, `holds:${req.user.userId}:${q}`);
      // The anchor's full timestamp is compared in SQL; a JS Date would drop its microseconds.
      const after = page.cursor
        ? Prisma.sql`AND (h.updated_at, h.collection_id) < (SELECT a.updated_at, a.collection_id
            FROM collection_holds a WHERE a.collection_id = ${page.cursor.id}::uuid AND a.active)`
        : Prisma.empty;
      if (
        page.cursor &&
        !(await this.prisma.collectionHold.findFirst({
          where: { collectionId: page.cursor.id, active: true },
          select: { collectionId: true },
        }))
      )
        throw appError("invalid_cursor");
      const ids = await this.prisma.$queryRaw<{ id: string; at: Date }[]>`
        SELECT h.collection_id AS id, h.updated_at AS at FROM collection_holds h
        WHERE h.active AND h.updated_at <= ${new Date(page.cutoff)} ${narrowed} ${after}
        ORDER BY h.updated_at DESC, h.collection_id DESC LIMIT ${page.limit + 1}`;
      const rows = await this.prisma.collectionHold.findMany({
        where: { collectionId: { in: ids.map((r) => r.id) } },
      });
      const byId = new Map(rows.map((r) => [r.collectionId, r]));
      const names = new Map(
        (
          await this.prisma.user.findMany({
            where: { id: { in: rows.map((r) => r.actorUserId) } },
            select: { id: true, username: true },
          })
        ).map((u) => [u.id, u.username]),
      );
      const held = ids.flatMap(({ id }) => {
        const r = byId.get(id);
        return r
          ? [
              {
                id,
                title: r.title,
                hubHandle: r.hubHandle,
                links: r.links,
                reason: r.reason,
                heldBy: names.get(r.actorUserId) ?? null,
                heldAt: r.updatedAt.toISOString(),
                version: r.version,
                createdAt: r.updatedAt.toISOString(),
              },
            ]
          : [];
      });
      const total = await this.prisma.collectionHold.count({ where: { active: true } });
      const [{ n: matching }] = q
        ? await this.prisma.$queryRaw<{ n: number }[]>`
            SELECT count(*)::int AS n FROM collection_holds h WHERE h.active ${narrowed}`
        : [{ n: total }];
      await this.audit(req, { action: "collections.list", outcome: "success" });
      const result = this.paged(held, page);
      return {
        view: {
          found,
          total,
          matching,
          held: result.items.map(({ createdAt: _, ...row }) => row),
        } satisfies HoldsView,
        meta: result.meta,
      };
    });
  }
  /**
   * Manage › Reports, for everyone on the team: what's waiting, one group for each thing reported,
   * and what closed in the last 30 days.
   */
  listReports(req: OperatorRequest): Promise<ReportsView> {
    return this.run(req, false, async (role) => {
      const mine = { userId: req.user.userId, hubs: await this.ownHubs(req.user.userId) };
      const [open, done] = await Promise.all([
        reportGroups(this.prisma, waiting, role, 200, mine),
        reportGroups(
          this.prisma,
          { closedAt: { gt: new Date(Date.now() - 30 * 86_400_000) } },
          role,
          100,
        ),
      ]);
      await this.audit(req, { action: "reports.list", outcome: "success" });
      // A thing reported again after it closed is listed as waiting only.
      const waitingOn = new Set(open.map((g) => `${g.kind}:${g.targetId}`));
      return { open, done: done.filter((g) => !waitingOn.has(`${g.kind}:${g.targetId}`)) };
    });
  }
  /**
   * Manage › Hubs: hubs found by ID, name, handle or owner, in one state or all (public, held, or
   * closed by the team), newest first, with how many there are and how many match (managers and the
   * admin).
   */
  listHubs(req: OperatorRequest, query: HubsQueryDto) {
    return this.run(
      req,
      false,
      async (role) => {
        const key = query.q?.trim().toLowerCase() ?? "";
        const state = query.state ?? "";
        const page = this.page(query, `hubs:${state}:${key}`);
        const inState: Prisma.HubWhereInput =
          state === "closed"
            ? { closedByTeam: true }
            : state === "held"
              ? { closedByTeam: false, hold: { isNot: null } }
              : state === "public"
                ? { closedByTeam: false, hold: { is: null } }
                : {};
        const matchingWhere = { AND: [inState, key ? hubMatch(key) : {}] };
        const [rows, total, matching] = await Promise.all([
          operatorHubs(this.prisma, { AND: [page.where, matchingWhere] }, page.limit + 1, role),
          this.prisma.hub.count(),
          this.prisma.hub.count({ where: matchingWhere }),
        ]);
        await this.audit(req, {
          action: "hubs.list",
          ...(key && rows.length === 1 ? { hubId: rows[0].id } : {}),
          outcome: !key || rows.length ? "success" : "no_match",
        });
        const result = this.paged(rows, page);
        // A hub of their own another team member works: nothing to offer them on it.
        const own = await this.ownHubs(req.user.userId);
        return {
          items: result.items.map(({ createdAt: _, ...hub }) =>
            own.has(hub.id) ? { ...hub, availableActions: [] } : hub,
          ),
          meta: { ...result.meta, total, matching },
        };
      },
      "accounts",
    );
  }
  /** One hub opened in place. */
  hub(req: OperatorRequest, id: string): Promise<OperatorHub | null> {
    return this.run(
      req,
      false,
      async (role) => {
        const [found] = await operatorHubs(this.prisma, { id }, 1, role);
        await this.audit(req, {
          action: "hub.inspect",
          hubId: found?.id,
          outcome: found ? "success" : "no_match",
        });
        if (!found) return null;
        const { createdAt: _, ...hub } = found;
        return (await this.ownHubs(req.user.userId)).has(hub.id)
          ? { ...hub, availableActions: [] }
          : hub;
      },
      "accounts",
    );
  }
  /** A collection as the team may hold it: public and open to everyone, or held already. */
  private async holdable(id: string) {
    const c = await this.prisma.collection.findUnique({
      where: { id },
      include: {
        hold: true,
        hub: { select: { handle: true } },
        _count: { select: { resources: { where: { kind: "external_link" } } } },
      },
    });
    if (!c) return null;
    const held = c.hold?.active ?? false;
    if (!held && !(await this.policy.resolve(c, null)).canRead) return null;
    const candidate: HoldCandidate = {
      id: c.id,
      title: c.title,
      description: c.description,
      hubHandle: c.hub.handle,
      links: c._count.resources,
      version: c.hold?.version ?? 0,
    };
    return { held, candidate };
  }
  /** The hubs this team member owns or is a member of, open or closed: never theirs to work. */
  private async ownHubs(userId: string) {
    const [owned, member] = await Promise.all([
      this.prisma.hub.findMany({ where: { ownerUserId: userId }, select: { id: true } }),
      this.prisma.hubMember.findMany({ where: { userId }, select: { hubId: true } }),
    ]);
    return new Set([...owned.map((h) => h.id), ...member.map((m) => m.hubId)]);
  }

  /** Whether the target (a hub, a collection or a comment) is in a hub the member has a role in, or is their own comment. */
  private async ownStake(req: OperatorRequest, targetId: string) {
    const userId = req.user.userId;
    const [hub, collection, comment] = await Promise.all([
      this.prisma.hub.findUnique({ where: { id: targetId }, select: { id: true } }),
      this.prisma.collection.findUnique({ where: { id: targetId }, select: { hubId: true } }),
      this.prisma.collectionComment.findUnique({
        where: { id: targetId },
        select: { authorUserId: true, collection: { select: { hubId: true } } },
      }),
    ]);
    if (comment?.authorUserId === userId) return true;
    const hubId = hub?.id ?? collection?.hubId ?? comment?.collection.hubId;
    if (!hubId) return false;
    // Owner or member, the hub open or closed (a closed hub hides its roles from hubRole).
    const [owned, member] = await Promise.all([
      this.prisma.hub.count({ where: { id: hubId, ownerUserId: userId } }),
      this.prisma.hubMember.count({ where: { hubId, userId } }),
    ]);
    return owned + member > 0;
  }

  async command(req: OperatorRequest, command: OperationCommand) {
    return this.run(req, true, async (role) => {
      const { action, targetId, version, operationId } = command;
      // The team member's words, kept with the action and on the hold or account; never logged.
      const reason = command.reason.trim();
      if (!reason) throw appError("bad_request");
      const payloadHash = createHash("sha256")
        .update(JSON.stringify([action, targetId, reason, version, command.toUserId ?? null]))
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
      const hubAction = action.startsWith("hub.");
      const reportAction = action.startsWith("report.") || action === "comment.hide";
      // Nobody works what is their own: a hub they own, manage or edit, its collections and their
      // comments, or a comment they wrote; another team member handles it.
      if ((collectionAction || hubAction || reportAction) && (await this.ownStake(req, targetId)))
        throw appError("forbidden");
      let reported: { hubId: string; collectionId: string | null } | null = null;
      if (reportAction) {
        // Everything waiting on one thing at once; its version is how many are waiting.
        const [group] = await reportGroups(
          this.prisma,
          { AND: [reportsOn(targetId), waiting] },
          role,
        );
        if (!group) throw appError("not_found");
        reported = { hubId: group.hubId, collectionId: group.collectionId };
        if (group.version !== version) throw appError("version_conflict");
        if (!group.availableActions.includes(action)) throw appError("forbidden");
        beforeState = group.status;
        const next = {
          "report.dismiss": "dismissed",
          "report.pass_manager": "manager",
          "report.pass_admin": "admin",
          "comment.hide": "hidden",
        } as const;
        const outcome = next[action as keyof typeof next];
        state = outcome;
        const by = req.user.userId;
        if (action === "comment.hide")
          // Hidden for good: its hub's people still see it, marked, and can't show it again.
          await this.prisma.collectionComment.update({
            where: { id: targetId },
            data: {
              state: "hidden",
              hiddenByUserId: by,
              hiddenByTeam: true,
              accepted: false,
              pinnedAt: null,
              version: { increment: 1 },
            },
          });
        if (outcome === "manager" || outcome === "admin") {
          await this.prisma.report.updateMany({
            where: { AND: [reportsOn(targetId), waiting] },
            data: { status: outcome },
          });
          resultVersion = version;
        } else {
          await closeReports(this.prisma, reportsOn(targetId), outcome, by);
          resultVersion = 0;
        }
      } else if (hubAction) {
        // Hold and Release are managers' and the admin's; Hand over, Close and Reopen the admin's,
        // on a held hub (availableHubActions).
        const [hub] = await operatorHubs(this.prisma, { id: targetId }, 1, role);
        if (!hub) throw appError("not_found");
        if (!hub.availableActions.length) throw appError("forbidden");
        // Hand over, Close and Reopen are the admin's alone, whatever the hub's state.
        if (action !== "hub.hold" && action !== "hub.release" && role !== "admin")
          throw appError("forbidden");
        if (hub.version !== version) throw appError("version_conflict");
        const now = hub.closed ? "closed" : hub.hold ? "held" : "clear";
        beforeState = action === "hub.hand_over" ? hub.owner.id : now;
        state =
          action === "hub.hand_over"
            ? (command.toUserId ?? "")
            : {
                "hub.hold": "held",
                "hub.release": "clear",
                "hub.close": "closed",
                "hub.reopen": "held",
              }[action as "hub.hold"];
        resultVersion = version;
        if (beforeState !== state) {
          if (!hub.availableActions.includes(action as HubOperationAction))
            throw appError("conflict");
          resultVersion = await this.prisma.$transaction(async (tx) => {
            // Under the hub's lock, the hold's version is the hub's: every action moves it on.
            await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${targetId}::uuid FOR UPDATE`;
            const hold = await tx.hubHold.findUnique({ where: { hubId: targetId } });
            if ((hold?.version ?? 0) !== version) throw appError("version_conflict");
            const by = req.user.userId;
            if (action === "hub.hold")
              await closeReports(tx, { kind: "hub", hubId: targetId }, "held", by);
            if (action === "hub.hold" || action === "hub.release") {
              const row = await tx.hubHold.upsert({
                where: { hubId: targetId },
                create: { hubId: targetId, reason, actorUserId: by },
                update: {
                  active: state === "held",
                  reason,
                  actorUserId: by,
                  version: { increment: 1 },
                },
              });
              return row.version;
            }
            if (action === "hub.hand_over") {
              // To one of its managers or editors, whose account is active; the old owner leaves.
              const toUserId = command.toUserId ?? "";
              const member = await tx.hubMember.findUnique({
                where: { hubId_userId: { hubId: targetId, userId: toUserId } },
                include: { user: { select: { accountState: true } } },
              });
              if (!member) throw appError("bad_request");
              if (member.user.accountState !== "active") throw appError("conflict");
              await tx.hubTransfer.deleteMany({ where: { hubId: targetId } });
              await tx.hubMember.delete({
                where: { hubId_userId: { hubId: targetId, userId: toUserId } },
              });
              await tx.hub.update({
                where: { id: targetId },
                data: { ownerUserId: toUserId, ownerSince: new Date() },
              });
            } else {
              // Closed: deleted with its content after the hub's 30 days, unless reopened.
              const closing = action === "hub.close";
              if (closing) await tx.hubTransfer.deleteMany({ where: { hubId: targetId } });
              // A live hub is never owned by an account on its way to deletion, which would take
              // the hub with it: the admin reactivates its owner first.
              const owner = await tx.user.findUniqueOrThrow({
                where: { id: hub.owner.id },
                select: { accountState: true },
              });
              if (!closing && owner.accountState === "inactive") throw appError("conflict");
              await tx.hub.update({
                where: { id: targetId },
                data: closing
                  ? {
                      deletedAt: new Date(),
                      deleteAfter: new Date(Date.now() + hubDeletionDays * 86_400_000),
                      deletedByUserId: by,
                      closedByTeam: true,
                    }
                  : {
                      deletedAt: null,
                      deleteAfter: null,
                      deletedByUserId: null,
                      closedByTeam: false,
                    },
              });
            }
            const row = await tx.hubHold.update({
              where: { hubId: targetId },
              data: { version: { increment: 1 } },
            });
            return row.version;
          });
        }
      } else if (collectionAction) {
        const current = await this.holdable(targetId);
        if (!current) throw appError("not_found");
        if (current.candidate.version !== version) throw appError("version_conflict");
        const holding = action === "collection.hold";
        beforeState = current.held ? "held" : "clear";
        state = holding ? "held" : "clear";
        if (beforeState === state) resultVersion = version;
        else {
          // A hold keeps what the public saw; a release keeps that and records who and why.
          const { title, hubHandle, links } = current.candidate;
          const row = await this.prisma.collectionHold.upsert({
            where: { collectionId: targetId },
            create: {
              collectionId: targetId,
              active: true,
              reason,
              title,
              hubHandle,
              links,
              actorUserId: req.user.userId,
            },
            update: {
              active: holding,
              reason,
              actorUserId: req.user.userId,
              version: { increment: 1 },
              ...(holding ? { title, hubHandle, links } : {}),
            },
          });
          resultVersion = row.version;
          await this.prisma.collection.update({
            where: { id: targetId },
            data: { version: { increment: 1 } },
          });
          if (holding)
            await closeReports(
              this.prisma,
              { kind: "collection", collectionId: targetId },
              "held",
              req.user.userId,
            );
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
          await revokeAccountAccess(tx, targetId, target.email, serverSecret(), {
            withdrawSent: true,
          });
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
      const logged = await this.audit(req, {
        action,
        reason,
        outcome: beforeState === state && action !== "sessions.revoke" ? "no_change" : "success",
        ...(reported
          ? { hubId: reported.hubId, collectionId: reported.collectionId ?? undefined }
          : collectionAction
            ? { collectionId: targetId }
            : hubAction
              ? { hubId: targetId, ...(command.toUserId ? { targetUserId: command.toUserId } : {}) }
              : { targetUserId: targetId }),
        beforeState,
        afterState: state,
        operationId,
        payloadHash,
        resultVersion,
      });
      if (logged.outcome === "success")
        await notifyTeamAction(this.prisma, {
          action,
          auditLogId: logged.id,
          hubId: logged.hubId,
          collectionId: logged.collectionId,
          targetUserId: logged.targetUserId,
          previousOwnerId: action === "hub.hand_over" ? beforeState : undefined,
        });
      return { action, targetId, state, version: resultVersion } satisfies OperationResult;
    });
  }

  async managedAudit(req: OperatorRequest, query: AuditLogQueryDto) {
    const result = await this.prisma.withAuthority(async () => {
      const userId = req.user.userId;
      const teamRole = await teamRoleOf(this.prisma, userId);
      const operator = teamRole !== null;
      const work = async () => {
        const hub = await currentHub(this.prisma, userId);
        // The current hub's own events: those who run it read everyone's in it, an
        // editor their own. Sign-ins and security events are each person's own; the team's
        // authority adds its events and never another hub's content.
        const everyone = hub ? runsHub(await hubRole(this.prisma, userId, hub.id)) : false;
        const reader: AuditReader = { userId, role: teamRole };
        const filters = await resolveAuditFilters(this.prisma, query);
        const page = auditPage(
          query,
          `global:${userId}:${operator}:${hub?.id ?? ""}:${everyone}:${JSON.stringify(filters)}`,
        );
        // One table and one keyset: the hub's own events, sign-ins (team-audit.ts), and the team's
        // events by role, with what the team did to what's the reader's.
        const accessSql = Prisma.sql`((a.category = 'content' AND a.hub_id = ${hub?.id ?? null}::uuid
            AND (${everyone} OR a.actor_user_id = ${userId}::uuid))
          OR ${authenticationAccessSql(reader)}
          OR ${operationAccessSql(reader)})`;
        const searchIds = await auditSearchIds(
          this.prisma,
          filters,
          page,
          accessSql,
          hub ? { hubId: hub.id, except: await heldFromMember(this.prisma, userId) } : null,
          maskedSql(reader),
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
        // Who on the team acted stays the team's: such a row is the Ntumie team's, with no country.
        const masked = new Set(rows.filter((r) => maskedFor(reader, r)).map((r) => r.id));
        const usernames = await auditUsernames(
          this.prisma,
          rows.map((r) => (masked.has(r.id) ? { ...r, actorUserId: null } : r)),
        );
        // Titles and roles only for the current hub's own events, whose readers are in it.
        const own = rows.filter((r) => r.category === "content" && hub && r.hubId === hub.id);
        // The team's actions on the hub's own collections name them for those who run it.
        const team = rows.filter((r) => masked.has(r.id) && hub && r.hubId === hub.id);
        const [titles, roles] = hub
          ? await Promise.all([
              this.prisma.collection
                .findMany({
                  where: {
                    AND: [
                      await hubCollectionsFor(this.prisma, hub.id, userId),
                      {
                        id: {
                          in: [...own, ...team].flatMap((r) =>
                            r.collectionId ? [r.collectionId] : [],
                          ),
                        },
                      },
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
        // The team's own events name the hub they acted on (never a collection's title, ADR-0024).
        const ours = rows.filter((r) => r.category === "operation" && !masked.has(r.id) && r.hubId);
        const ourHubs = ours.length
          ? await this.prisma.hub
              .findMany({
                where: { id: { in: [...new Set(ours.map((r) => r.hubId as string))] } },
                select: { id: true, name: true },
              })
              .then((found) => new Map(found.map((h) => [h.id, h.name])))
          : new Map<string, string>();
        const items: AuditLogEntry[] = rows.map((r) => ({
          id: r.id,
          createdAt: r.createdAt.toISOString(),
          actorKind: r.actorKind,
          ...(masked.has(r.id)
            ? {
                actorUserId: null,
                actorUsername: null,
                authority: null,
                byTeam: true,
                country: null,
                actorTeamRole: null,
              }
            : {
                actorUserId: r.actorUserId,
                actorUsername: usernames.get(r.actorUserId ?? "") ?? null,
                authority: r.authority,
                byTeam: false,
                country: r.country,
                actorTeamRole: r.actorTeamRole as TeamRole | null,
              }),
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
          facts: (r.facts as AuditFacts | null) ?? null,
          kind: auditKindOf(r.category, r.action),
          ...(own.includes(r)
            ? {
                collectionTitle: titles.get(r.collectionId ?? "") ?? null,
                actorRole: roles.get(r.actorUserId ?? "") ?? null,
              }
            : {
                collectionTitle: team.includes(r)
                  ? (titles.get(r.collectionId ?? "") ?? null)
                  : null,
                actorRole: null,
              }),
          hubName: ourHubs.get(r.hubId ?? "") ?? null,
        }));
        const result = await auditResult(this.prisma, items, page, filters);
        return page.cursor
          ? result
          : {
              ...result,
              meta: {
                ...result.meta,
                auditKinds: await auditKindsPresent(this.prisma, accessSql, page.cutoff),
              },
            };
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
