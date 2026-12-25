import { Injectable } from "@nestjs/common";
import { renderHubInvitation } from "@ntumie/email";
import type {
  AcceptHubInvitationResult,
  AuditAction,
  HubMemberRole,
  HubPeople,
  InvitationPreview,
} from "@ntumie/types";
import { PrismaService } from "src/database/prisma.service";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { goneShown, invitationLifetime } from "../../common/invitations";
import { spendSharingEmails } from "../../common/sharing-emails";
import { emailConfig } from "../../email/config";
import { enqueueRenderedEmail } from "../../email/outbox";
import type { Prisma } from "../../generated/prisma/client";
import { hubCollectionsFor } from "./availability";
import { hubRole, lockHubAs, memberRole, ownsHub, runsHub } from "./current-hub";
import { blockedIn } from "./hub-blocks.service";
import { hashHubToken, hubAcceptUrl, newHubToken } from "./hub-email-link";
import {
  hubInvitationMail,
  invitationState,
  mayInvite,
  revokeHubInvitation,
} from "./hub-invitations";
import { hubPeopleOf } from "./hub-people";
import { endTransfer } from "./hub-transfer";

type Tx = Prisma.TransactionClient;

/** Which of these addresses (lowercase) belong to someone blocked from the hub. */
async function blockedAmong(db: Tx, hubId: string, emails: string[]): Promise<Set<string>> {
  if (!emails.length) return new Set();
  const blocks = await db.hubBlock.findMany({
    where: {
      hubId,
      user: { OR: emails.map((email) => ({ email: { equals: email, mode: "insensitive" } })) },
    },
    select: { user: { select: { email: true } } },
  });
  return new Set(blocks.map((block) => block.user.email.toLowerCase()));
}

/**
 * A hub's people (ADR-0079): its owner, managers and editors, and the invitations that bring people
 * in. Who may do what: the owner invites, re-roles and removes anyone; a manager invites, resends,
 * revokes and removes for editors only; managers and editors may leave. Every write takes the hub's
 * row lock and reads the actor's role after it, in the write's transaction, so a role changed or a
 * hub transferred meanwhile is seen.
 */
@Injectable()
export class HubPeopleService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The hub's people and invitations, for everyone in the hub (editors read only). Those who run it
   * also see its inactive people, marked as no more than inactive: why is the team's to know.
   */
  async list(hubId: string, userId: string): Promise<HubPeople> {
    const role = await hubRole(this.prisma, userId, hubId);
    if (!role) throw appError("forbidden");
    const [hub, people, invitations] = await Promise.all([
      this.prisma.hub.findUniqueOrThrow({
        where: { id: hubId },
        select: { name: true, transfer: { select: { to: { select: { id: true, name: true } } } } },
      }),
      hubPeopleOf(this.prisma, hubId),
      // Waiting, or expired or revoked within the last 30 days.
      this.prisma.hubInvitation.findMany({
        where: {
          hubId,
          OR: [
            { revokedAt: null, expiresAt: { gt: new Date(Date.now() - goneShown) } },
            { revokedAt: { gt: new Date(Date.now() - goneShown) } },
          ],
        },
        orderBy: [{ sentAt: "asc" }, { id: "asc" }],
      }),
    ]);
    // What each person made here, in the collections the reader works with (none held from them):
    // collections, and when they last added one or an item.
    const ids = people.map((person) => person.userId);
    const visible = await hubCollectionsFor(this.prisma, hubId, userId);
    const blocked = await blockedAmong(
      this.prisma,
      hubId,
      invitations.map((invitation) => invitation.email),
    );
    const [collectionRows, itemRows] = await Promise.all([
      this.prisma.collection.groupBy({
        by: ["creatorUserId"],
        where: { AND: [visible, { creatorUserId: { in: ids } }] },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
      this.prisma.resource.groupBy({
        by: ["addedByUserId"],
        where: { addedByUserId: { in: ids }, collection: visible },
        _max: { createdAt: true },
      }),
    ]);
    const made = new Map(collectionRows.map((row) => [row.creatorUserId, row._count._all]));
    const collectionAt = new Map(
      collectionRows.map((row) => [row.creatorUserId, row._max.createdAt]),
    );
    const itemAt = new Map(itemRows.map((row) => [row.addedByUserId, row._max.createdAt]));
    const lastActive = (userId: string) => {
      const times = [collectionAt.get(userId), itemAt.get(userId)].filter((at): at is Date =>
        Boolean(at),
      );
      return times.length ? new Date(Math.max(...times.map(Number))).toISOString() : null;
    };
    // The Ownership card is the owner's alone.
    const ownership =
      role === "owner"
        ? {
            transferTo: hub.transfer
              ? { userId: hub.transfer.to.id, name: hub.transfer.to.name }
              : null,
            hasPrivate:
              (await this.prisma.collection.count({ where: { hubId, visibility: "private" } })) > 0,
          }
        : null;
    return {
      hubId,
      name: hub.name,
      role,
      people: people
        .filter((person) => person.active || runsHub(role))
        .map((person) => ({
          userId: person.userId,
          name: person.name,
          username: person.username,
          role: person.role,
          since: person.since.toISOString(),
          collections: made.get(person.userId) ?? 0,
          lastActiveAt: lastActive(person.userId),
          invitedBy: person.invitedBy
            ? { name: person.invitedBy.name, at: person.invitedBy.at.toISOString() }
            : null,
          active: person.active,
        })),
      invitations: invitations.map((invitation) => {
        const state = invitationState(invitation);
        return {
          id: invitation.id,
          email: invitation.email,
          role: memberRole(invitation.role),
          sentAt: invitation.sentAt.toISOString(),
          expiresAt: invitation.expiresAt.toISOString(),
          state,
          revokedAt: invitation.revokedAt?.toISOString() ?? null,
          // A blocked address is never sent it again; a waiting one can still be revoked.
          actions: !mayInvite(role, memberRole(invitation.role))
            ? []
            : blocked.has(invitation.email)
              ? state === "waiting"
                ? (["revoke"] as const)
                : []
              : state === "waiting"
                ? (["resend", "revoke"] as const)
                : (["resend"] as const),
        };
      }),
      ownership,
    };
  }

  /**
   * Invite an address, with or without an account, into the hub. It's refused for someone already
   * in the hub or already invited (the inviter can see both on People); it spends one of today's
   * sharing emails.
   */
  async invite(hubId: string, userId: string, rawEmail: string, role: HubMemberRole) {
    const email = rawEmail.trim().toLowerCase();
    return this.prisma.$transaction(async (tx) => {
      const { role: actor } = await lockHubAs(tx, hubId, userId);
      if (!mayInvite(actor, role)) throw appError("forbidden");
      await requireOpenToNewPeople(tx, hubId);
      if ((await hubPeopleOf(tx, hubId)).some((person) => person.email.toLowerCase() === email))
        throw appError("already_in_hub");
      const earlier = await tx.hubInvitation.findUnique({
        where: { hubId_email: { hubId, email } },
      });
      if (earlier && invitationState(earlier) === "waiting") throw appError("already_invited");
      if ((await blockedAmong(tx, hubId, [email])).size) throw appError("person_blocked");
      await spendSharingEmails(tx, userId, 1);
      const token = newHubToken();
      const now = new Date();
      // A new invitation replaces an expired or revoked one for the same address.
      if (earlier) await tx.hubInvitation.delete({ where: { id: earlier.id } });
      const invitation = await tx.hubInvitation.create({
        data: {
          hubId,
          email,
          role,
          invitedById: userId,
          tokenHash: hashHubToken(token),
          sentAt: now,
          expiresAt: new Date(now.getTime() + invitationLifetime),
        },
      });
      await this.mail(tx, hubId, userId, invitation, token);
      await audit(tx, hubId, userId, "hub.member_invited", { role });
      return { id: invitation.id, email, role };
    });
  }

  /**
   * Send the invitation again, expired or revoked too: a new link for 7 days from now; the earlier
   * link stops working.
   */
  async resend(hubId: string, userId: string, invitationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { role: actor } = await lockHubAs(tx, hubId, userId);
      const invitation = await this.invitation(tx, hubId, invitationId);
      if (!mayInvite(actor, memberRole(invitation.role))) throw appError("forbidden");
      await requireOpenToNewPeople(tx, hubId);
      // A block revokes the invitation; Resend never brings it back.
      if ((await blockedAmong(tx, hubId, [invitation.email])).size)
        throw appError("person_blocked");
      await spendSharingEmails(tx, userId, 1);
      const token = newHubToken();
      const now = new Date();
      const sent = await tx.hubInvitation.update({
        where: { id: invitation.id },
        data: {
          // The email names whoever sends it, and revoking their access cancels it.
          invitedById: userId,
          tokenHash: hashHubToken(token),
          sentAt: now,
          expiresAt: new Date(now.getTime() + invitationLifetime),
          revokedAt: null,
        },
      });
      await this.mail(tx, hubId, userId, sent, token);
      await audit(tx, hubId, userId, "hub.member_invitation_resent", {
        role: memberRole(invitation.role),
      });
      return { id: invitation.id, resent: true };
    });
  }

  /** Revoke the invitation: its link stops working and an unsent email is cancelled. */
  async revoke(hubId: string, userId: string, invitationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { role: actor } = await lockHubAs(tx, hubId, userId);
      const invitation = await this.invitation(tx, hubId, invitationId);
      if (!mayInvite(actor, memberRole(invitation.role))) throw appError("forbidden");
      // Revoked or expired, it can only be sent again.
      if (invitationState(invitation) !== "waiting") throw appError("not_found");
      await revokeHubInvitation(tx, hubId, userId, invitation);
      return { id: invitation.id, revoked: true };
    });
  }

  /**
   * Change a manager to an editor or back (the owner only); `since` restarts with the new role. A
   * transfer to a manager made an editor lapses.
   */
  async changeRole(hubId: string, userId: string, targetUserId: string, role: HubMemberRole) {
    return this.prisma.$transaction(async (tx) => {
      await lockHubAs(tx, hubId, userId, ownsHub);
      const member = await this.member(tx, hubId, targetUserId);
      if (member.role !== role)
        await tx.hubMember.update({
          where: { hubId_userId: { hubId, userId: targetUserId } },
          data: { role, since: new Date() },
        });
      if (role === "editor") await endTransfer(tx, hubId, userId, targetUserId);
      await audit(tx, hubId, userId, "hub.member_role_changed", {
        targetUserId,
        effect: {
          beforeState: member.role,
          afterState: role,
          outcome: member.role === role ? "no_change" : "success",
        },
      });
      return { userId: targetUserId, role };
    });
  }

  /**
   * Remove someone from the hub: the owner removes anyone, a manager removes editors. What they
   * made stays; collections shared with them directly count again.
   */
  async remove(hubId: string, userId: string, targetUserId: string) {
    if (targetUserId === userId) throw appError("bad_request");
    return this.prisma.$transaction(async (tx) => {
      const { role: actor } = await lockHubAs(tx, hubId, userId);
      const member = await this.member(tx, hubId, targetUserId);
      if (!(actor === "owner" || (actor === "manager" && member.role === "editor")))
        throw appError("forbidden");
      await tx.hubMember.delete({ where: { hubId_userId: { hubId, userId: targetUserId } } });
      await endTransfer(tx, hubId, userId, targetUserId);
      await audit(tx, hubId, userId, "hub.member_removed", {
        targetUserId,
        role: memberRole(member.role),
      });
      return { userId: targetUserId, removed: true };
    });
  }

  /** Leave the hub (a manager or an editor; its owner can't). Your home moves to your next hub. */
  async leave(hubId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { role: actor } = await lockHubAs(tx, hubId, userId);
      if (actor === "owner") throw appError("forbidden");
      await tx.hubMember.delete({ where: { hubId_userId: { hubId, userId } } });
      await endTransfer(tx, hubId, userId, userId);
      await tx.user.updateMany({
        where: { id: userId, currentHubId: hubId },
        data: { currentHubId: null },
      });
      await audit(tx, hubId, userId, "hub.member_left", { role: actor });
      return { hubId, left: true };
    });
  }

  /**
   * What a hub invitation's card shows, for anyone holding its token (256 random bits, emailed to
   * the address): only an invitation that would still be accepted answers; any other is null.
   */
  async preview(token: string): Promise<InvitationPreview | null> {
    const invitation = await this.prisma.hubInvitation.findUnique({
      where: { tokenHash: hashHubToken(token) },
      include: { hub: { select: { name: true } }, invitedBy: { select: { name: true } } },
    });
    if (!invitation || invitationState(invitation) !== "waiting") return null;
    if (!(await openToNewPeople(this.prisma, invitation.hubId))) return null;
    const account = await this.prisma.user.findUnique({
      where: { email: invitation.email },
      select: { accountState: true },
    });
    if (account && account.accountState !== "active") return null;
    return {
      kind: "hub",
      email: invitation.email,
      role: invitation.role,
      invitedBy: invitation.invitedBy?.name || null,
      hub: invitation.hub.name,
      account: Boolean(account),
      locksPrivate: false,
    };
  }

  /**
   * The invited address's own verified session accepts: they join with the invitation's role and
   * the hub becomes their current hub. Another account, a lapsed, revoked, replaced or used token all
   * answer the same not found. Someone already in the hub keeps their role; the invitation is spent.
   */
  async accept(userId: string, token: string): Promise<AcceptHubInvitationResult> {
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, emailVerified: true },
    });
    return this.prisma.$transaction(async (tx) => {
      // The row is locked first, so of two accepts of one token the second finds it gone.
      const [locked] = await tx.$queryRaw<{ id: string; hub_id: string }[]>`
        SELECT id, hub_id FROM hub_invitations WHERE token_hash = ${hashHubToken(token)} FOR UPDATE`;
      const invitation =
        locked && (await tx.hubInvitation.findUnique({ where: { id: locked.id } }));
      if (
        !invitation ||
        invitationState(invitation) !== "waiting" ||
        !account.emailVerified ||
        invitation.email !== account.email.toLowerCase()
      )
        throw appError("not_found");
      const hubId = invitation.hubId;
      await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${hubId}::uuid FOR UPDATE`;
      if (!(await openToNewPeople(tx, hubId)) || (await blockedIn(tx, hubId, userId)))
        throw appError("not_found");
      const role = memberRole(invitation.role);
      if (!(await hubRole(tx, userId, hubId))) {
        await tx.hubMember.create({
          data: { hubId, userId, role, invitedById: invitation.invitedById },
        });
        await audit(tx, hubId, userId, "hub.member_joined", { role });
      }
      // The invitation goes, address and all; its link is kept as accepted (it works once).
      await tx.hubInvitation.delete({ where: { id: invitation.id } });
      await tx.acceptedInvitation.create({
        data: {
          tokenHash: invitation.tokenHash,
          kind: "hub_invitation",
          hubId,
          acceptedById: userId,
        },
      });
      await tx.user.update({ where: { id: userId }, data: { currentHubId: hubId } });
      return { hubId };
    });
  }

  private async invitation(tx: Tx, hubId: string, id: string) {
    const invitation = await tx.hubInvitation.findFirst({ where: { id, hubId } });
    if (!invitation) throw appError("not_found");
    return invitation;
  }

  private async member(tx: Tx, hubId: string, userId: string) {
    const member = await tx.hubMember.findUnique({ where: { hubId_userId: { hubId, userId } } });
    if (!member) throw appError("not_found");
    return member;
  }

  private async mail(
    tx: Tx,
    hubId: string,
    inviterId: string,
    invitation: { id: string; email: string; role: string; expiresAt: Date },
    token: string,
  ) {
    const [hub, inviter] = await Promise.all([
      tx.hub.findUniqueOrThrow({ where: { id: hubId }, select: { name: true } }),
      tx.user.findUniqueOrThrow({ where: { id: inviterId }, select: { name: true } }),
    ]);
    const config = emailConfig();
    const rendered = await renderHubInvitation({
      inviterName: inviter.name,
      hubName: hub.name,
      role: memberRole(invitation.role),
      acceptUrl: hubAcceptUrl(token),
      supportUrl: config.supportUrl,
      recipient: invitation.email,
    });
    // Same identifier as the earlier email: one still waiting to go is replaced by this one.
    await enqueueRenderedEmail(tx, {
      secret: config.secret,
      suppressionSecret: config.suppressionSecret,
      to: invitation.email,
      identifier: hubInvitationMail(invitation.id),
      rendered,
      expiresAt: invitation.expiresAt,
    });
  }
}

function audit(
  tx: Tx,
  hubId: string,
  actorUserId: string,
  action: AuditAction,
  extra: Pick<Parameters<typeof recordAudit>[1], "role" | "targetUserId" | "effect"> = {},
) {
  return recordAudit(tx, { hubId, actorUserId, action, ...extra });
}

// While the owner's account is suspended or deactivated, the hub's people keep working in it (ADR-0079)
// but it takes in no one new: a new member would see collections the team has hidden from everyone
// outside the hub. A hub the service's team holds takes no one new, for the same reason. A deleted
// hub takes no one either: only its owner opens it until it goes.
async function openToNewPeople(tx: Tx, hubId: string) {
  const hub = await tx.hub.findUniqueOrThrow({
    where: { id: hubId },
    select: {
      deletedAt: true,
      owner: { select: { accountState: true } },
      hold: { select: { active: true } },
    },
  });
  return hub.owner.accountState === "active" && !hub.deletedAt && !hub.hold?.active;
}
async function requireOpenToNewPeople(tx: Tx, hubId: string) {
  if (!(await openToNewPeople(tx, hubId))) throw appError("forbidden");
}
