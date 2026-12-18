import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { TeamInvitationView, TeamPersonView, TeamRole, TeamView } from "@ntumie/types";
import { appError } from "../../common/errors/app-exception";
import { invitationLifetime } from "../../common/invitations";
import { serverSecret } from "../../config/secret";
import { PrismaService } from "../../database/prisma.service";
import type { Prisma } from "../../generated/prisma/client";
import { deletionWaitMs } from "../../operations/account-deletion";
import {
  cancelInvitations,
  invitationState,
  normalizedEmail,
  queueInvitation,
} from "../../operations/invitations";
import { holds, outranks } from "../../operations/team-policy";
import { revokeAccountAccess } from "../../sessions/revoke-account";
import type { InviteCommandDto, InviteDto, TeamRemoveDto, TeamRoleDto } from "./administration.dto";
import { OperationsService, type OperatorRequest } from "./operations.service";

/** Lapsed invitations stay on Team this long, so whoever sent one sees it lapsed. */
const lapsedShown = 30 * 86_400_000;

/**
 * Manage › Team (docs/design-docs/service-operations.md): admins and managers read the team and its
 * invitations. An admin invites managers and moderators, a manager moderators; each resends, revokes
 * and removes only below their own role; only the admin changes a role, between Moderator and
 * Manager. Nobody is made the admin here. Every write takes a recent sign-in (OperationsService).
 */
@Injectable()
export class AdministrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ops: OperationsService,
  ) {}

  team(req: OperatorRequest): Promise<TeamView> {
    return this.ops.run(
      req,
      false,
      async (role) => {
        const [members, invitations] = await Promise.all([
          this.prisma.teamMember.findMany({
            include: {
              user: {
                select: {
                  name: true,
                  username: true,
                  operationsVersion: true,
                  _count: { select: { ownedHubs: true, hubMemberships: true } },
                },
              },
            },
            orderBy: [{ since: "asc" }, { userId: "asc" }],
          }),
          this.prisma.serviceInvitation.findMany({
            where: {
              role: { not: "admin" },
              state: "pending",
              expiresAt: { gt: new Date(Date.now() - lapsedShown) },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          }),
        ]);
        await this.ops.audit(req, { action: "team.read", outcome: "success" });
        const rank = { admin: 0, manager: 1, moderator: 2 } as const;
        const people = members
          .map((m): TeamPersonView => {
            const memberRole = m.role as TeamRole;
            const below = m.userId !== req.user.userId && outranks(role, memberRole);
            return {
              userId: m.userId,
              name: m.user.name,
              username: m.user.username,
              role: memberRole,
              since: m.since.toISOString(),
              version: m.user.operationsVersion,
              lastRole: !m.user._count.ownedHubs && !m.user._count.hubMemberships,
              actions: [
                ...(below && holds(role, "admin") ? (["role"] as const) : []),
                ...(below ? (["remove"] as const) : []),
              ],
            };
          })
          .sort((a, b) => rank[a.role] - rank[b.role]);
        return {
          role,
          people,
          invitations: invitations.map((row): TeamInvitationView => {
            const invited = row.role as TeamInvitationView["role"];
            return {
              id: row.id,
              email: row.email,
              role: invited,
              sentAt: new Date(row.expiresAt.getTime() - invitationLifetime).toISOString(),
              expiresAt: row.expiresAt.toISOString(),
              lapsed: invitationState(row) === "expired",
              version: row.version,
              actions: outranks(role, invited) ? ["resend", "revoke"] : [],
            };
          }),
        };
      },
      "accounts",
    );
  }

  private async replay(req: OperatorRequest, operationId: string, payload: unknown) {
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    const previous = await this.prisma.auditLog.findUnique({
      where: { actorUserId_operationId: { actorUserId: req.user.userId, operationId } },
    });
    if (
      previous &&
      (previous.payloadHash !== hash || !previous.afterState || previous.resultVersion === null)
    )
      throw appError("conflict");
    return {
      hash,
      result: previous
        ? {
            id: (previous.invitationId ?? previous.targetUserId) as string,
            state: previous.afterState as string,
            version: previous.resultVersion as number,
          }
        : null,
    };
  }

  /** Refused with `already_on_team` or `already_invited`, as People's invite is. */
  private async inviteable(email: string, inviteeUserId?: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { teamMember: true },
    });
    if (user?.teamMember) throw appError("already_on_team");
    if (user && (user.accountState !== "active" || (inviteeUserId && inviteeUserId !== user.id)))
      throw appError("conflict");
    return user;
  }

  invite(req: OperatorRequest, dto: InviteDto) {
    return this.ops.run(
      req,
      true,
      async (role) => {
        if (!outranks(role, dto.role)) throw appError("forbidden");
        const email = normalizedEmail(dto.email);
        const { hash, result } = await this.replay(req, dto.operationId, [
          "invitation.create",
          email,
          dto.role,
        ]);
        if (result) return result;
        const user = await this.inviteable(email);
        await cancelInvitations(this.prisma, { email, expiresAt: { lte: new Date() } });
        if (await this.prisma.serviceInvitation.count({ where: { email, state: "pending" } }))
          throw appError("already_invited");
        const invite = await this.prisma.serviceInvitation.create({
          data: {
            role: dto.role,
            email,
            inviteeUserId: user?.id,
            invitedById: req.user.userId,
            expiresAt: new Date(Date.now() + invitationLifetime),
          },
        });
        await queueInvitation(this.prisma, invite);
        await this.ops.audit(req, {
          action: "invitation.create",
          invitationId: invite.id,
          targetUserId: user?.id,
          operationId: dto.operationId,
          payloadHash: hash,
          afterState: invite.state,
          resultVersion: invite.version,
          outcome: "success",
        });
        return { id: invite.id, state: invite.state, version: invite.version };
      },
      "accounts",
    );
  }

  /** Resend (a new link for 7 days, the old one dead) or Revoke, below the reader's role. */
  changeInvitation(req: OperatorRequest, id: string, dto: InviteCommandDto) {
    return this.ops.run(
      req,
      true,
      async (role) => {
        const { hash, result } = await this.replay(req, dto.operationId, [
          "invitation.change",
          id,
          dto.action,
          dto.version,
        ]);
        if (result) return result;
        const row = await this.prisma.serviceInvitation.findUnique({ where: { id } });
        if (!row || row.role === "admin" || row.state !== "pending") throw appError("not_found");
        if (!outranks(role, row.role as TeamRole)) throw appError("forbidden");
        if (row.version !== dto.version) throw appError("version_conflict");
        if (dto.action === "cancel") await cancelInvitations(this.prisma, { id });
        else {
          const user = await this.inviteable(row.email, row.inviteeUserId ?? undefined);
          // The earlier email, if it hasn't gone yet, never goes: its link stops working anyway.
          if (row.deliveryId)
            await this.prisma.emailOutbox.updateMany({
              where: { id: row.deliveryId, state: "pending" },
              data: { state: "cancelled", payload: null },
            });
          const updated = await this.prisma.serviceInvitation.update({
            where: { id },
            data: {
              invitedById: req.user.userId,
              inviteeUserId: row.inviteeUserId ?? user?.id,
              expiresAt: new Date(Date.now() + invitationLifetime),
              version: { increment: 1 },
            },
          });
          await queueInvitation(this.prisma, updated);
        }
        const updated = await this.prisma.serviceInvitation.findUniqueOrThrow({ where: { id } });
        await this.ops.audit(req, {
          action: `invitation.${dto.action}`,
          invitationId: id,
          operationId: dto.operationId,
          payloadHash: hash,
          beforeState: row.state,
          afterState: updated.state,
          resultVersion: updated.version,
          outcome: "success",
        });
        return { id, state: updated.state, version: updated.version };
      },
      "accounts",
    );
  }

  /** A member below the reader, read under their row's version (never the reader, never the admin). */
  private async below(id: string, role: TeamRole, req: OperatorRequest, version: number) {
    const member = await this.prisma.teamMember.findUnique({
      where: { userId: id },
      include: { user: { select: { email: true, operationsVersion: true } } },
    });
    if (!member) throw appError("not_found");
    if (id === req.user.userId || !outranks(role, member.role as TeamRole))
      throw appError("forbidden");
    if (member.user.operationsVersion !== version) throw appError("version_conflict");
    return member;
  }

  /** Invitations someone sent stop when they can no longer back them (TeamInvitations.backed). */
  private cancelSentBy(userId: string, where: Prisma.ServiceInvitationWhereInput = {}) {
    return cancelInvitations(this.prisma, { invitedById: userId, ...where });
  }

  /** The admin's role menu: Moderator or Manager, changed at once. */
  changeRole(req: OperatorRequest, id: string, dto: TeamRoleDto) {
    return this.ops.run(
      req,
      true,
      async (role) => {
        const { hash, result } = await this.replay(req, dto.operationId, [
          "team.role",
          id,
          dto.role,
          dto.version,
        ]);
        if (result) return result;
        const member = await this.below(id, role, req, dto.version);
        if (member.role !== dto.role) {
          await this.prisma.teamMember.update({
            where: { userId: id },
            data: { role: dto.role, since: new Date() },
          });
          // What they sent stands (they could send it then); an offer made to them goes, so an
          // old one can't bring back a role they've lost.
          await cancelInvitations(this.prisma, {
            OR: [{ inviteeUserId: id }, { email: member.user.email }],
          });
        }
        const user = await this.prisma.user.update({
          where: { id },
          data: { operationsVersion: { increment: 1 } },
        });
        await this.ops.audit(req, {
          action: "team.role",
          targetUserId: id,
          operationId: dto.operationId,
          payloadHash: hash,
          beforeState: member.role,
          afterState: dto.role,
          resultVersion: user.operationsVersion,
          outcome: member.role === dto.role ? "no_change" : "success",
        });
        return { id, state: dto.role, version: user.operationsVersion };
      },
      "admin",
    );
  }

  /**
   * Remove from the team; only a new invitation brings them back. Someone with a hub role keeps
   * their account. The team was the last role of someone with none: they're deactivated, as the
   * admin's Deactivate does, and deleted in 30 days unless the admin reactivates them.
   */
  remove(req: OperatorRequest, id: string, dto: TeamRemoveDto) {
    return this.ops.run(
      req,
      true,
      async (role) => {
        const reason = dto.reason.trim();
        if (!reason) throw appError("bad_request");
        const { hash, result } = await this.replay(req, dto.operationId, [
          "team.remove",
          id,
          dto.version,
        ]);
        if (result) return result;
        const member = await this.below(id, role, req, dto.version);
        await this.prisma.teamMember.delete({ where: { userId: id } });
        await cancelInvitations(this.prisma, {
          OR: [{ inviteeUserId: id }, { email: member.user.email }],
        });
        await this.cancelSentBy(id);
        const lastRole =
          !(await this.prisma.hub.count({ where: { ownerUserId: id } })) &&
          !(await this.prisma.hubMember.count({ where: { userId: id } }));
        if (lastRole)
          await revokeAccountAccess(this.prisma, id, member.user.email, serverSecret(), {
            withdrawSent: true,
          });
        const state = lastRole ? "deactivated" : "removed";
        const user = await this.prisma.user.update({
          where: { id },
          data: {
            operationsVersion: { increment: 1 },
            ...(lastRole
              ? {
                  accountState: "inactive",
                  selfDeactivated: false,
                  stateReason: reason,
                  deletionScheduledFor: new Date(Date.now() + deletionWaitMs),
                }
              : {}),
          },
        });
        await this.ops.audit(req, {
          action: "team.remove",
          targetUserId: id,
          operationId: dto.operationId,
          payloadHash: hash,
          reason,
          beforeState: member.role,
          afterState: state,
          resultVersion: user.operationsVersion,
          outcome: "success",
        });
        return { id, state, version: user.operationsVersion };
      },
      "accounts",
    );
  }
}
