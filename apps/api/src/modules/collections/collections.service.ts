import { createHash, randomBytes } from "node:crypto";
import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { publicOrigins } from "@ntumie/config/public-origins";
import { renderCollectionInvitation } from "@ntumie/email";
import type {
  CollectionAccessList,
  CollectionOutline,
  CreateShareResult,
  CursorMeta,
  DiscoverOverview,
  HubCard,
  HubPage,
  HubPerson,
  OperationReason,
  PersonRef,
  PopularTag,
  SavedCollection,
  ShareDescriptor,
  SharedCollection,
  Collection as WireCollection,
} from "@ntumie/types";
import { type ActivityEntry, auditActions, contentActions } from "@ntumie/types";
import { isUUID } from "class-validator";
import { CursorQueryDto } from "src/common/dto/cursor-query.dto";
import { ResourceKind } from "src/common/enums/resource-kind.enum";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { decodeCursor, encodeCursor } from "src/common/utils/cursor.util";
import { toVersionEtag } from "src/common/utils/etag.util";
import { PrismaService } from "src/database/prisma.service";
import { Collection, Hub, Prisma } from "src/generated/prisma/client";
import { type AuditInput, recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { personRefs } from "../../common/people";
import { wireToken } from "../../common/utils/wire-token";
import { emailConfig } from "../../email/config";
import { enqueueRenderedEmail } from "../../email/outbox";
import { availableCollections } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { ensurePersonalHub } from "../hubs/hub-onboarding";
import { HubsService } from "../hubs/hubs.service";
import { applyCollectionImpact, collectionImpact } from "./collection-impact";
import { CollectionImpactDto } from "./dto/collection-impact.dto";
import { CreateCollectionDto } from "./dto/create-collection.dto";
import { CreateShareDto } from "./dto/create-share.dto";
import { TransferCollectionDto } from "./dto/transfer-collection.dto";
import { UpdateCollectionDto } from "./dto/update-collection.dto";
import { spendInvitationEmails } from "./invitation-budget";
import { linkKey, newLinkNonce, visibleLinkKey } from "./link-key";
import { requirePrivateRoom } from "./private-room";

// An invitation lasts 30 days (the approved email says so).
const invitationLifetime = 30 * 86_400_000;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

@Injectable()
export class CollectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hubs: HubsService,
    private readonly policy: CollectionPolicyService,
  ) {}

  async createHub(user: AuthUser): Promise<{ hubId: string }> {
    const hub = await ensurePersonalHub(this.prisma, user.userId);
    return { hubId: hub.id };
  }

  async create(user: AuthUser, dto: CreateCollectionDto) {
    const hubId = (await ensurePersonalHub(this.prisma, user.userId)).id;
    return this.createInHub(user, hubId, dto);
  }

  async update(id: string, user: AuthUser, dto: UpdateCollectionDto) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);

    const visibility = dto.visibility ?? collection.visibility;
    // A held collection can't be opened to more readers.
    if (visibility !== "private" && visibility !== collection.visibility)
      await this.policy.requireUnrestricted(collection);
    if (Number(dto.version) !== Number(collection.version)) {
      throw appError("version_conflict");
    }

    // Details that shape the collection's content make its owner a contributor
    // (ADR-0015); the read setting is recorded on its own.
    const detailsChanged =
      (dto.title !== undefined && dto.title !== collection.title) ||
      (dto.description !== undefined && dto.description !== collection.description) ||
      (dto.commentsEnabled !== undefined && dto.commentsEnabled !== collection.commentsEnabled);
    const events: AuditEvent[] = [
      ...(detailsChanged ? [{ action: "collection.updated" as const }] : []),
      ...(visibility === collection.visibility
        ? []
        : [
            {
              action: "collection.visibility_changed",
              effect: {
                beforeState: collection.visibility,
                afterState: visibility,
                outcome: "success",
              },
            } as const,
          ]),
    ];
    const saved = await this.mutateOwned(collection, user, events, async (tx) => {
      const current = await tx.collection.findUniqueOrThrow({
        where: { id: collection.id, hubId: collection.hubId },
      });
      if (current.version !== collection.version) throw appError("version_conflict");
      if (visibility === "private" && current.visibility !== "private")
        await requirePrivateRoom(tx, collection.id);
      return tx.collection.update({
        include: collectionTags,
        where: { id: collection.id, hubId: collection.hubId, version: collection.version },
        data: {
          title: dto.title ?? collection.title,
          description: dto.description ?? collection.description,
          visibility,
          // The nonce outlives a change of setting, so Undo restores the same link.
          linkNonce:
            visibility === "link" ? (current.linkNonce ?? newLinkNonce()) : current.linkNonce,
          commentsEnabled: dto.commentsEnabled ?? collection.commentsEnabled,
          version: { increment: 1 },
        },
      });
    });
    return this.toPublicCollection(saved);
  }

  async impact(id: string, user: AuthUser, action: "delete" | "transfer") {
    return this.prisma.withAuthority(async () => {
      const collection = await this.requireCollection(id);
      await this.policy.requireManage(collection, user);
      return (await collectionImpact(this.prisma, collection, action)).view;
    });
  }

  async remove(id: string, user: AuthUser, dto: CollectionImpactDto = {}) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    await this.mutateOwned(collection, user, { action: "collection.deleted" }, async (tx) => {
      const current = await tx.collection.findUniqueOrThrow({
        where: { id, hubId: collection.hubId },
      });
      await applyCollectionImpact(tx, current, user.userId, "delete", dto.impactToken);
      await tx.collection.delete({ where: { id: collection.id, hubId: collection.hubId } });
    });
    return { id, deleted: true };
  }

  // Reset link: a new key; the old link stops working (prototype: no confirm, a toast).
  async resetLink(id: string, user: AuthUser) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    await this.policy.requireUnrestricted(collection);
    const linkNonce = newLinkNonce();
    await this.mutateOwned(collection, user, { action: "link.reset" }, (tx) =>
      tx.collection.update({
        include: collectionTags,
        where: { id: collection.id, hubId: collection.hubId },
        data: { linkNonce, version: { increment: 1 } },
      }),
    );
    return { collectionId: collection.id, linkKey: linkKey(collection.id, linkNonce) };
  }

  // Add people by email (Manage access): an active account is added at once, any other address is
  // invited; both get the email, with the person's message. A private collection keeps to 3 people,
  // the owner included, counting open invitations.
  async createShare(id: string, user: AuthUser, dto: CreateShareDto): Promise<CreateShareResult> {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    await this.policy.requireUnrestricted(collection);
    const role = dto.role ?? "viewer";
    const emails = [...new Set(dto.emails.map((email) => email.trim().toLowerCase()))];
    const inviter = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.userId },
      select: { name: true, email: true },
    });
    const accounts = await this.prisma.user.findMany({
      where: { email: { in: emails }, accountState: "active" },
      select: { id: true, email: true },
    });
    const byEmail = new Map(accounts.map((account) => [account.email, account.id]));
    const added: string[] = [],
      invited: string[] = [];
    const events: AuditEvent[] = [];
    await this.mutateOwned(collection, user, events, async (tx) => {
      const fresh = emails.filter((email) => email !== inviter.email);
      const existing = await tx.collectionShare.findMany({
        where: { collectionId: collection.id, userId: { in: [...byEmail.values()] } },
      });
      const open = await tx.collectionInvitation.findMany({
        where: { collectionId: collection.id, email: { in: fresh }, expiresAt: { gt: new Date() } },
      });
      const newcomers = fresh.filter((email) => {
        const userId = byEmail.get(email);
        return userId
          ? !existing.some((share) => share.userId === userId)
          : !open.some((i) => i.email === email);
      });
      if (newcomers.length) await requirePrivateRoom(tx, collection.id, newcomers.length);
      // Each new person, and each changed role, gets an email; today's allowance must cover them.
      const mails = fresh.filter((email) => {
        const userId = byEmail.get(email);
        return !userId || existing.find((share) => share.userId === userId)?.role !== role;
      }).length;
      await spendInvitationEmails(tx, user.userId, mails);
      const config = emailConfig();
      const origin = publicOrigins(process.env).webOrigin;
      for (const email of fresh) {
        const userId = byEmail.get(email);
        let collectionUrl: string;
        let identifier: string;
        if (userId) {
          const previous = existing.find((share) => share.userId === userId);
          await tx.collectionShare.upsert({
            where: { collectionId_userId: { collectionId: collection.id, userId } },
            update: { role },
            create: { collectionId: collection.id, userId, role },
          });
          // The share replaces any invitation to the same address, so an old link can't bring
          // the person back after they're removed.
          await tx.collectionInvitation.deleteMany({
            where: { collectionId: collection.id, email },
          });
          events.push({
            action: "share.granted",
            targetUserId: userId,
            role,
            effect: {
              beforeState: previous ? `direct_${previous.role}` : "none",
              afterState: `direct_${role}`,
              outcome: previous?.role === role ? "no_change" : "success",
            },
          });
          added.push(email);
          if (previous?.role === role) continue; // nothing new to tell them
          collectionUrl = new URL(`/c/${collection.id}`, origin).href;
          identifier = `collection-share:${collection.id}:${userId}`;
        } else {
          const token = randomBytes(32).toString("base64url");
          const row = await tx.collectionInvitation.upsert({
            where: { collectionId_email: { collectionId: collection.id, email } },
            update: {
              role,
              message: dto.message?.trim() || null,
              invitedById: user.userId,
              tokenHash: hashToken(token),
              expiresAt: new Date(Date.now() + invitationLifetime),
            },
            create: {
              collectionId: collection.id,
              email,
              role,
              message: dto.message?.trim() || null,
              invitedById: user.userId,
              tokenHash: hashToken(token),
              expiresAt: new Date(Date.now() + invitationLifetime),
            },
          });
          events.push({ action: "share.invited", role });
          invited.push(email);
          collectionUrl = new URL(`/c/invite#token=${token}`, origin).href;
          identifier = `collection-invitation:${row.id}`;
        }
        const rendered = await renderCollectionInvitation({
          inviterName: inviter.name,
          collectionTitle: collection.title,
          role,
          message: dto.message,
          collectionUrl,
          supportUrl: config.supportUrl,
          recipient: email,
        });
        await enqueueRenderedEmail(tx, {
          secret: config.secret,
          suppressionSecret: config.suppressionSecret,
          to: email,
          identifier,
          rendered,
          expiresAt: new Date(Date.now() + invitationLifetime),
          replyTo: inviter.email,
        });
      }
    });
    return { collectionId: collection.id, added, invited };
  }

  // A person's access changes in place (Reader or Contributor), never by a new invitation.
  async updateShare(
    id: string,
    user: AuthUser,
    targetUserId: string,
    role: "viewer" | "contributor",
  ) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    const event: AuditEvent = { action: "share.granted", targetUserId, role };
    await this.mutateOwned(collection, user, event, async (tx) => {
      const previous = await tx.collectionShare.findUnique({
        where: { collectionId_userId: { collectionId: id, userId: targetUserId } },
      });
      if (!previous) throw new NotFoundException("Share not found");
      event.effect = {
        beforeState: `direct_${previous.role}`,
        afterState: `direct_${role}`,
        outcome: previous.role === role ? "no_change" : "success",
      };
      return tx.collectionShare.update({
        where: { collectionId_userId: { collectionId: id, userId: targetUserId } },
        data: { role },
      });
    });
    return { collectionId: collection.id, userId: targetUserId, role };
  }

  async updateInvitation(
    id: string,
    user: AuthUser,
    invitationId: string,
    role: "viewer" | "contributor",
  ) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    await this.mutateOwned(
      collection,
      user,
      { action: "share.invitation_changed", role },
      async (tx) => {
        const changed = await tx.collectionInvitation.updateMany({
          where: { id: invitationId, collectionId: collection.id, expiresAt: { gt: new Date() } },
          data: { role },
        });
        if (!changed.count) throw new NotFoundException("Invitation not found");
      },
    );
    return { collectionId: collection.id, invitationId, role };
  }

  async removeInvitation(id: string, user: AuthUser, invitationId: string) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    await this.mutateOwned(collection, user, { action: "share.invitation_revoked" }, async (tx) => {
      const removed = await tx.collectionInvitation.deleteMany({
        where: { id: invitationId, collectionId: collection.id },
      });
      if (!removed.count) throw new NotFoundException("Invitation not found");
    });
    return { collectionId: collection.id, invitationId, removed: true };
  }

  // The invited address's own session accepts: the invitation becomes a share. Another account's
  // session, an expired or unknown token all answer the same not found.
  async acceptInvitation(user: AuthUser, token: string): Promise<{ collectionId: string }> {
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.userId },
      select: { email: true, emailVerified: true },
    });
    return this.prisma.$transaction(async (tx) => {
      const invitation = await tx.collectionInvitation.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { collection: { select: { hubId: true } } },
      });
      if (
        !invitation ||
        invitation.expiresAt <= new Date() ||
        !account.emailVerified ||
        invitation.email !== account.email.toLowerCase()
      )
        throw appError("not_found");
      // A hold stops new people joining, an accepted invitation included.
      const held = await tx.collectionHold.findUnique({
        where: { collectionId: invitation.collectionId },
        select: { active: true },
      });
      if (held?.active) throw appError("collection_held");
      const owner = await tx.hub.findUnique({
        where: { id: invitation.collection.hubId },
        select: { ownerUserId: true },
      });
      if (owner?.ownerUserId !== user.userId)
        await tx.collectionShare.upsert({
          where: {
            collectionId_userId: { collectionId: invitation.collectionId, userId: user.userId },
          },
          update: { role: invitation.role },
          create: {
            collectionId: invitation.collectionId,
            userId: user.userId,
            role: invitation.role,
          },
        });
      await tx.collectionInvitation.delete({ where: { id: invitation.id } });
      return { collectionId: invitation.collectionId };
    });
  }

  async removeShare(id: string, user: AuthUser, targetUserId: string) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    const event: AuditEvent = { action: "share.revoked", targetUserId };
    await this.mutateOwned(collection, user, event, async (tx) => {
      const previous = await tx.collectionShare.findUnique({
        where: { collectionId_userId: { collectionId: id, userId: targetUserId } },
      });
      event.effect = {
        beforeState: previous ? `direct_${previous.role}` : "none",
        afterState: "none",
        outcome: previous ? "success" : "no_change",
      };
      // An open invitation to the person's address goes too: removed means removed.
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { email: true },
      });
      if (target?.email)
        await tx.collectionInvitation.deleteMany({
          where: { collectionId: collection.id, email: target.email.trim().toLowerCase() },
        });
      return tx.collectionShare.deleteMany({
        where: { collectionId: collection.id, userId: targetUserId },
      });
    });
    return { collectionId: collection.id, userId: targetUserId, removed: true };
  }

  async listShares(id: string, user: AuthUser): Promise<CollectionAccessList> {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    const [shares, invitations] = await Promise.all([
      this.prisma.collectionShare.findMany({
        where: { collectionId: collection.id },
        include: { user: { select: { id: true, name: true, email: true, username: true } } },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.collectionInvitation.findMany({
        where: { collectionId: collection.id, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    return {
      people: shares.map((share) => ({
        userId: share.userId,
        displayName: share.user.name,
        username: share.user.username,
        // Display names are not unique, so shares echo back the email the owner shared with.
        email: share.user.email,
        role: wireToken(share.role, ["viewer", "contributor"]),
      })),
      invitations: invitations.map((invitation) => ({
        id: invitation.id,
        email: invitation.email,
        role: wireToken(invitation.role, ["viewer", "contributor"]),
        expiresAt: invitation.expiresAt.toISOString(),
      })),
    };
  }

  // Google-Drive ownership transfer: only the current owner can transfer, and
  // only to a user who is already a contributor. The collection moves into
  // the recipient's hub (their "MyDrive"); the previous owner keeps contributor
  // access (lands in their shared/); the immutable creator is untouched.
  async transfer(id: string, user: AuthUser, dto: TransferCollectionDto) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user); // owner-only

    await this.policy.requireUnrestricted(collection);
    const recipient = await this.prisma.user.findFirst({
      where: { email: dto.email.trim().toLowerCase(), accountState: "active" },
      select: { id: true },
    });
    if (!recipient) {
      throw new NotFoundException("No account found for that email");
    }
    if (recipient.id === user.userId) {
      throw appError("invalid_transfer");
    }

    // Drive rule: the recipient must already be a contributor on the collection.
    const share = await this.prisma.collectionShare.findUnique({
      where: { collectionId_userId: { collectionId: collection.id, userId: recipient.id } },
      select: { role: true },
    });
    if (share?.role !== "contributor") {
      throw appError("transfer_requires_contributor");
    }

    const recipientHub = await ensurePersonalHub(this.prisma, recipient.id);

    const previousOwnerId = user.userId;
    await this.mutateOwned(
      collection,
      user,
      {
        action: "collection.transferred_out",
        targetUserId: recipient.id,
        effect: { beforeState: collection.hubId, afterState: recipientHub.id, outcome: "success" },
      },
      async (tx) => {
        // Share management takes the same collection lock. Recheck after
        // acquiring it so a concurrent revocation cannot authorize transfer.
        const currentShare = await tx.collectionShare.findUnique({
          where: { collectionId_userId: { collectionId: collection.id, userId: recipient.id } },
          select: { role: true },
        });
        if (currentShare?.role !== "contributor") throw appError("transfer_requires_contributor");
        const current = await tx.collection.findUniqueOrThrow({
          where: { id, hubId: collection.hubId },
        });
        await applyCollectionImpact(tx, current, user.userId, "transfer", dto.impactToken);
        await recordAudit(tx, {
          hubId: recipientHub.id,
          actorUserId: user.userId,
          collectionId: collection.id,
          targetUserId: recipient.id,
          action: "collection.transferred_in",
          effect: {
            beforeState: collection.hubId,
            afterState: recipientHub.id,
            outcome: "success",
          },
        });
        await tx.collection.update({
          where: { id: collection.id, hubId: collection.hubId },
          data: { hubId: recipientHub.id, version: { increment: 1 } },
        });
        // The recipient now owns the collection, so their shares on it are redundant.
        await tx.collectionShare.deleteMany({
          where: { collectionId: collection.id, userId: recipient.id },
        });
        // Give the previous owner contributor access on this collection (their shared/).
        await tx.collectionShare.upsert({
          where: { collectionId_userId: { collectionId: collection.id, userId: previousOwnerId } },
          update: { role: "contributor" },
          create: { collectionId: collection.id, userId: previousOwnerId, role: "contributor" },
        });
      },
    );

    return {
      collectionId: collection.id,
      transferredTo: recipient.id,
      previousOwner: previousOwnerId,
    };
  }

  // Anyone who can read a collection can save it, a link reader included (prototype).
  async save(id: string, user: AuthUser, linkKey?: string) {
    const collection = await this.requireCollection(id);
    const access = await this.policy.requireRead(collection, user, linkKey);
    // Read through the key alone: the save keeps the link's nonce, and opens only while it works.
    const linkNonce = access.viaLinkKey ? collection.linkNonce : null;
    await this.prisma.collectionSave.upsert({
      where: { collectionId_userId: { collectionId: collection.id, userId: user.userId } },
      update: { linkNonce },
      create: { collectionId: collection.id, userId: user.userId, linkNonce },
    });
    return { collectionId: collection.id, saved: true };
  }

  async unsave(id: string, user: AuthUser) {
    await this.prisma.collectionSave.deleteMany({
      where: { collectionId: id, userId: user.userId },
    });
    return { collectionId: id, saved: false };
  }

  async listShared(user: AuthUser): Promise<SharedCollection[]> {
    const shares = await this.prisma.collectionShare.findMany({
      where: { userId: user.userId, collection: availableCollections(user.userId) },
      include: { collection: { include: { ...collectionTags, hub: hubListing } } },
      orderBy: { createdAt: "desc" },
    });
    // Shared with me lists only collections people were added to (prototype).
    return shares.map((s) => ({
      ...this.toPublicCollection(s.collection),
      hub: s.collection.hub,
      shareRole: wireToken(s.role, ["viewer", "contributor"]),
    }));
  }

  async listSaved(user: AuthUser): Promise<SavedCollection[]> {
    const saves = await this.prisma.collectionSave.findMany({
      where: { userId: user.userId },
      include: { collection: { include: { ...collectionTags, hub: hubListing } } },
      orderBy: { savedAt: "desc" },
    });
    // Dormant handling: a save the person can no longer read (made private, held, its link reset)
    // stays listed but unavailable, and revives when it opens again. The policy decides; a save made
    // through a link presents the key of the nonce it kept.
    const access = await this.policy.resolveMany(
      saves.map((s) => s.collection),
      user,
    );
    return Promise.all(
      saves.map(async (s) => {
        const available =
          Boolean(access.get(s.collection.id)?.canRead) ||
          Boolean(
            s.linkNonce &&
              (await this.policy.resolve(s.collection, user, linkKey(s.collection.id, s.linkNonce)))
                .canRead,
          );
        return {
          ...this.toPublicCollection(s.collection),
          ...(available
            ? { hub: s.collection.hub }
            : { description: null, tags: [], linkKey: null }),
          savedAt: s.savedAt.toISOString(),
          available,
        };
      }),
    );
  }

  async discover(query: CursorQueryDto, tag?: string) {
    return this.listPublicCollections(query, {
      ...(tag ? { tags: { some: { tag: { name: tag.trim().toLowerCase() } } } } : {}),
    });
  }

  // Everything: a taste of each list in one read.
  async discoverOverview(): Promise<DiscoverOverview> {
    const [popular, hubs, newest, tags] = await Promise.all([
      this.discoverPopular(3),
      this.discoverHubs(4, "popular"),
      this.listPublicCollections({ limit: 4 } as CursorQueryDto, {}),
      this.popularTags(6),
    ]);
    return { popular, hubs, newest: newest.items, tags };
  }

  // Popular this month: public collections by saves in the last 30 days,
  // then the latest update. Only collections someone saved in that window.
  async discoverPopular(limit: number) {
    const ranked = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT c.id
      FROM collections c
      JOIN collection_saves cs ON cs.collection_id = c.id
        AND cs.saved_at > now() - interval '30 days'
      JOIN hubs h ON h.id = c.hub_id
      JOIN users u ON u.id = h.owner_user_id AND u.account_state = 'active'
      LEFT JOIN collection_holds hold ON hold.collection_id = c.id AND hold.active
      WHERE c.visibility = 'public' AND hold.collection_id IS NULL
      GROUP BY c.id, c.updated_at
      ORDER BY COUNT(*) DESC, c.updated_at DESC, c.id DESC
      LIMIT ${limit}
    `;
    return this.listingsInOrder(ranked.map(({ id }) => id));
  }

  // Hubs worth following: public hubs (a public collection, an active
  // owner) by saves of their collections in the last 30 days, or newest first.
  async discoverHubs(limit: number, order: "popular" | "newest"): Promise<HubCard[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT h.id
      FROM hubs h
      JOIN users u ON u.id = h.owner_user_id AND u.account_state = 'active'
      WHERE h.public_collection_count > 0
      ORDER BY
        ${
          order === "newest"
            ? Prisma.sql`h.created_at DESC`
            : Prisma.sql`(SELECT COUNT(*) FROM collection_saves cs
                JOIN collections c ON c.id = cs.collection_id AND c.visibility = 'public'
                WHERE c.hub_id = h.id AND cs.saved_at > now() - interval '30 days') DESC,
              h.public_collection_count DESC`
        },
        h.id DESC
      LIMIT ${limit}
    `;
    return this.hubCards(rows.map(({ id }) => id));
  }

  // Hub cards for these hub IDs, in this order (Discover and search).
  async hubCards(ids: string[]): Promise<HubCard[]> {
    const hubs = await this.prisma.hub.findMany({ where: { id: { in: ids } } });
    const saves = await this.hubSaves(hubs.map((hub) => hub.id));
    const byId = new Map(hubs.map((hub) => [hub.id, hub]));
    return ids.flatMap((id) => {
      const hub = byId.get(id);
      if (!hub) return [];
      return [
        {
          id: hub.id,
          handle: hub.handle,
          name: hub.name,
          description: hub.description,
          publicCollectionCount: hub.publicCollectionCount,
          collectionSaves: saves.get(hub.id) ?? 0,
        },
      ];
    });
  }

  // Tags most used across public collections active in the last 90 days
  // (PRODUCT §1.6); private content never contributes.
  async popularTags(limit: number): Promise<PopularTag[]> {
    const rows = await this.prisma.$queryRaw<Array<{ name: string; collections: number }>>`
      SELECT t.name, COUNT(*)::int AS collections
      FROM collection_tags ct
      JOIN tags t ON t.id = ct.tag_id
      JOIN collections c ON c.id = ct.collection_id AND c.visibility = 'public'
      JOIN hubs h ON h.id = c.hub_id
      JOIN users u ON u.id = h.owner_user_id AND u.account_state = 'active'
      LEFT JOIN collection_holds hold ON hold.collection_id = c.id AND hold.active
      WHERE hold.collection_id IS NULL AND c.updated_at > now() - interval '90 days'
      GROUP BY t.name
      ORDER BY collections DESC, t.name ASC
      LIMIT ${limit}
    `;
    return rows;
  }

  // Saves across each hub's public collections.
  private async hubSaves(hubIds: string[]) {
    if (!hubIds.length) return new Map<string, number>();
    const rows = await this.prisma.$queryRaw<Array<{ hub_id: string; saves: number }>>`
      SELECT c.hub_id, COUNT(*)::int AS saves
      FROM collection_saves cs
      JOIN collections c ON c.id = cs.collection_id AND c.visibility = 'public'
      WHERE c.hub_id IN (${Prisma.join(hubIds.map((id) => Prisma.sql`${id}::uuid`))})
      GROUP BY c.hub_id
    `;
    return new Map(rows.map((row) => [row.hub_id, row.saves]));
  }

  // Listing rows for these collection IDs, in this order (Discover and search).
  async listingsInOrder(ids: string[]) {
    const order = new Map(ids.map((id, index) => [id, index]));
    const rows = await this.prisma.collection.findMany({
      where: { id: { in: ids } },
      include: collectionListingInclude,
    });
    return this.toListings(rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)));
  }

  // Guides worth following: public collections ranked by how complete a
  // guide they are, then by saves, then by the latest update. Completeness is
  // one point each for a description, two or more sections, three or more
  // links, no empty section, notes on at least half the links, and a fetched
  // title and description on at least half the links (a link to another
  // collection shows that collection's own). There is no minimum: the best
  // available are shown. A collection with no links is never recommended.
  async discoverGuides(limit: number) {
    const ranked = await this.prisma.$queryRaw<Array<{ id: string }>>`
      WITH items AS (
        SELECT r.collection_id, r.kind, r.note,
               LEAD(r.kind) OVER (PARTITION BY r.collection_id ORDER BY r.position) AS next_kind,
               r.kind = ${ResourceKind.COLLECTION_LINK} OR (
                 m.state = 'ready'
                 AND btrim(coalesce(m.title, '')) <> ''
                 AND btrim(coalesce(m.description, '')) <> ''
               ) AS described
        FROM resources r
        JOIN collections c ON c.id = r.collection_id AND c.visibility = 'public'
        LEFT JOIN link_metadata m ON m.url = r.url
      ), stats AS (
        SELECT collection_id,
               COUNT(*) FILTER (WHERE kind = ${ResourceKind.HEADING}) AS sections,
               COUNT(*) FILTER (WHERE kind <> ${ResourceKind.HEADING}) AS links,
               COUNT(*) FILTER (WHERE kind <> ${ResourceKind.HEADING} AND btrim(coalesce(note, '')) <> '') AS noted,
               COUNT(*) FILTER (WHERE kind <> ${ResourceKind.HEADING} AND described) AS described,
               COUNT(*) FILTER (
                 WHERE kind = ${ResourceKind.HEADING} AND (next_kind IS NULL OR next_kind = ${ResourceKind.HEADING})
               ) AS empty_sections
        FROM items
        GROUP BY collection_id
      )
      SELECT c.id
      FROM collections c
      JOIN stats s ON s.collection_id = c.id
      JOIN hubs h ON h.id = c.hub_id
      JOIN users u ON u.id = h.owner_user_id AND u.account_state = 'active'
      LEFT JOIN collection_holds hold ON hold.collection_id = c.id AND hold.active
      WHERE c.visibility = 'public' AND hold.collection_id IS NULL AND s.links > 0
      ORDER BY
        (btrim(coalesce(c.description, '')) <> '')::int
          + (s.sections >= 2)::int
          + (s.links >= 3)::int
          + (s.sections > 0 AND s.empty_sections = 0)::int
          + (s.noted * 2 >= s.links)::int
          + (s.described * 2 >= s.links)::int DESC,
        (SELECT COUNT(*) FROM collection_saves cs WHERE cs.collection_id = c.id) DESC,
        c.updated_at DESC,
        c.id DESC
      LIMIT ${limit}
    `;
    return this.listingsInOrder(ranked.map(({ id }) => id));
  }

  async getHubPage(hubId: string, query: CursorQueryDto, viewer: AuthUser | null = null) {
    const hub = await this.prisma.hub.findUnique({ where: { id: hubId } });
    return this.buildHubPage(hub, query, viewer);
  }

  // Handle resolution for /@handle pages. The handle is the handy way in; the
  // payload carries the immutable hubId, which is what clients keep. Handle
  // semantics stay in the hubs module.
  async getHubPageByHandle(handle: string, query: CursorQueryDto, viewer: AuthUser | null = null) {
    const hub = await this.hubs.getHubByHandle(handle);
    return this.buildHubPage(hub, query, viewer);
  }

  private async buildHubPage(
    hub: Hub | null,
    query: CursorQueryDto,
    viewer: AuthUser | null,
  ): Promise<HubPage & { meta: CursorMeta }> {
    const visible =
      hub &&
      (await this.prisma.hub.findFirst({
        where: { id: hub.id, owner: { accountState: "active" } },
        select: { owner: { select: { id: true } } },
      }));
    if (!hub || !visible) throw new NotFoundException("Hub not found");
    const [collections, publicCollectionCount, saves] = await Promise.all([
      this.listPublicCollections(query, { hubId: hub.id }),
      this.prisma.collection.count({
        where: { hubId: hub.id, visibility: "public", ...availableCollections() },
      }),
      this.hubSaves([hub.id]),
    ]);
    // ADR-0069: a hub is public only while it has a public collection; until
    // then only its owner can open it, and everyone else gets not found.
    if (!publicCollectionCount && viewer?.userId !== visible.owner.id)
      throw new NotFoundException("Hub not found");
    return {
      hub: {
        id: hub.id,
        handle: hub.handle,
        name: hub.name,
        description: hub.description,
        publicCollectionCount,
        collectionSaves: saves.get(hub.id) ?? 0,
        createdAt: hub.createdAt.toISOString(),
        updatedAt: hub.updatedAt.toISOString(),
      },
      collections: collections.items,
      meta: collections.meta,
    };
  }

  async listHubCollections(hubId: string, viewer: AuthUser | null, query: CursorQueryDto) {
    const hub = await this.prisma.hub.findUnique({
      where: { id: hubId },
      select: { id: true },
    });
    if (
      !hub ||
      !(await this.prisma.hub.findFirst({
        where: { id: hub.id, owner: { accountState: "active" } },
      }))
    ) {
      throw new NotFoundException("Hub not found");
    }

    const isOwner = viewer !== null && (await this.hubs.isOwner(hubId, viewer.userId));

    // The owner sees every collection; everyone else sees the public subset.
    const page = await this.listCollectionsKeyset(query, {
      hubId,
      ...(isOwner
        ? availableCollections(viewer?.userId)
        : { visibility: "public", ...availableCollections() }),
    });
    if (!isOwner || !viewer) return page;
    // The owner's rows show who else shapes each collection.
    const others = await this.contributorsOf(
      page.items.map((item) => item.id),
      viewer.userId,
    );
    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        contributors: others.get(item.id) ?? { people: [], total: 0 },
      })),
    };
  }

  // Everyone but `except` who has shaped each collection's content, most recent
  // first (up to five each), for a page of collections at once.
  private async contributorsOf(collectionIds: string[], except: string) {
    const groups = await this.prisma.auditLog.groupBy({
      by: ["collectionId", "actorUserId"],
      where: {
        collectionId: { in: collectionIds },
        actorUserId: { not: except },
        category: "content",
        action: { in: [...contentActions] },
      },
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: "desc" } },
    });
    const people = await personRefs(
      this.prisma,
      groups.map((group) => group.actorUserId),
    );
    const byCollection = new Map<string, PersonRef[]>();
    for (const group of groups) {
      const person = people.get(group.actorUserId ?? "");
      if (!person || !group.collectionId) continue;
      byCollection.set(group.collectionId, [
        ...(byCollection.get(group.collectionId) ?? []),
        person,
      ]);
    }
    return new Map(
      [...byCollection].map(([id, list]) => [id, { people: list.slice(0, 5), total: list.length }]),
    );
  }

  async getById(id: string, viewer: AuthUser | null, linkKey?: string) {
    const collection = await this.requireCollection(id);
    return this.readCollectionView(collection, viewer, linkKey);
  }

  // The reader's map (CollectionOutline). Reading the collection proves access
  // to it; everything else shown is public or the viewer's own.
  async outline(id: string, viewer: AuthUser | null, linkKey?: string): Promise<CollectionOutline> {
    const collection = await this.requireCollection(id);
    const access = await this.policy.requireRead(collection, viewer, linkKey);
    const hub = await this.prisma.hub.findFirst({
      where: { id: collection.hubId, owner: { accountState: "active" } },
      select: { id: true, handle: true, name: true, publicCollectionCount: true },
    });
    const visible = Boolean(hub && (access.isOwner || hub.publicCollectionCount > 0));
    const siblings = visible
      ? await this.prisma.collection.findMany({
          where: {
            hubId: collection.hubId,
            ...(access.isOwner
              ? availableCollections(viewer?.userId)
              : { OR: [{ id }, { visibility: "public", ...availableCollections() }] }),
          },
          select: { id: true, title: true, visibility: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 100,
        })
      : [{ id: collection.id, title: collection.title, visibility: collection.visibility }];
    if (!siblings.some((row) => row.id === id))
      siblings.push({
        id: collection.id,
        title: collection.title,
        visibility: collection.visibility,
      });
    const [headings, saved] = await Promise.all([
      this.prisma.resource.findMany({
        where: { collectionId: id, kind: ResourceKind.HEADING },
        select: { id: true, titleOverride: true },
        orderBy: { position: "asc" },
      }),
      viewer
        ? this.prisma.collectionSave.count({ where: { collectionId: id, userId: viewer.userId } })
        : 0,
    ]);
    return {
      hub: visible && hub ? { id: hub.id, handle: hub.handle, name: hub.name } : null,
      collections: siblings.map((row) => ({
        id: row.id,
        title: row.title,
        current: row.id === id,
        visibility: wireToken(row.visibility, ["public", "link", "private"]),
      })),
      sections: headings.map((heading) => ({ id: heading.id, title: heading.titleOverride ?? "" })),
      saved: saved > 0,
    };
  }

  // The address to share: anyone who may read a link-only collection gets its link (prototype);
  // a private one opens only for people with access.
  async getShareContext(id: string, viewer: AuthUser | null, linkKey?: string) {
    const collection = await this.requireCollection(id);
    const access = await this.policy.requireRead(collection, viewer, linkKey);
    // What a recipient of the address gets, by the policy (holds and the owner's account included).
    const key = visibleLinkKey(collection);
    const recipient = await this.policy.resolve(collection, null, key ?? undefined);
    const recipientAccess: ShareDescriptor["access"] = !recipient.canRead
      ? "restricted"
      : collection.visibility === "public"
        ? "public"
        : "link";
    return {
      id: collection.id,
      title: collection.title,
      linkKey: recipient.canRead ? key : null,
      access: recipientAccess,
      canManageAccess: access.canManage,
    };
  }

  private async readCollectionView(
    collection: CollectionWithTags,
    viewer: AuthUser | null,
    linkKey?: string,
  ) {
    const access = await this.policy.requireRead(collection, viewer, linkKey);

    const reason = access.isOwner ? await this.policy.holdReason(collection) : null;
    const creator = collection.creatorUserId
      ? await this.prisma.user.findFirst({
          where: { id: collection.creatorUserId, accountState: "active" },
          select: { id: true, username: true },
        })
      : null;
    const [contributors, items, sectionCount] = await Promise.all([
      this.contributors(collection.id),
      this.prisma.resource.count({ where: { collectionId: collection.id } }),
      this.prisma.resource.count({
        where: { collectionId: collection.id, kind: ResourceKind.HEADING },
      }),
    ]);
    return {
      collection: {
        ...this.toPublicCollection(collection),
        contributors,
        sectionCount,
        resourceCount: items - sectionCount,
        creator: creator ? { userId: creator.id, username: creator.username } : null,
        capabilities: { canManage: access.isOwner, canEdit: access.canWriteContent },
        ...(reason
          ? {
              restriction: {
                reason: reason as OperationReason,
                supportUrl: emailConfig().supportUrl,
              },
            }
          : {}),
      },
      etag: toVersionEtag(Number(collection.version)),
      lastModified: collection.updatedAt.toUTCString(),
    };
  }

  async listPeople(user: AuthUser, query: CursorQueryDto) {
    const hubId = await this.hubs.getUserHubId(user.userId);
    const limit = query.limit ?? 20;
    if (!hubId) {
      if (query.cursor) throw appError("invalid_cursor");
      return { items: [], meta: { limit, nextCursor: null } };
    }
    const cursor = query.cursor ? decodeCursor<{ id: string; hubId: string }>(query.cursor) : null;
    if (query.cursor && (!cursor || !isUUID(cursor.id) || cursor.hubId !== hubId))
      throw appError("invalid_cursor");
    const shares: Prisma.CollectionShareWhereInput = {
      collection: { hubId },
    };
    const rows = await this.prisma.user.findMany({
      where: { shares: { some: shares }, ...(cursor ? { id: { lt: cursor.id } } : {}) },
      orderBy: { id: "desc" },
      take: limit + 1,
      select: { id: true, username: true, _count: { select: { shares: { where: shares } } } },
    });
    const items: HubPerson[] = rows.slice(0, limit).map((person) => ({
      userId: person.id,
      username: person.username,
      collectionCount: person._count.shares,
    }));
    return {
      items,
      meta: {
        limit,
        nextCursor: rows.length > limit ? encodeCursor({ id: items.at(-1)?.userId, hubId }) : null,
      },
    };
  }

  private async mutateOwned<T>(
    collection: Collection,
    user: AuthUser,
    event: AuditEvent | AuditEvent[] | undefined,
    mutate: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT c.id FROM collections c JOIN hubs h ON h.id = c.hub_id
        WHERE c.id = ${collection.id}::uuid AND c.hub_id = ${collection.hubId}::uuid
          AND h.owner_user_id = ${user.userId}::uuid FOR UPDATE OF c`;
      if (locked.length !== 1) throw new NotFoundException("Collection not found");
      const result = await mutate(tx);
      for (const each of event === undefined ? [] : [event].flat())
        await recordAudit(tx, {
          ...each,
          hubId: collection.hubId,
          actorUserId: user.userId,
          collectionId: collection.id,
        });
      return result;
    });
  }

  // The collection's history for its contributors (owner and contributors), newest
  // first: who did what to which item (ADR-0015). Items show as they are now;
  // a removed item keeps its entry with no item. Not found for those who
  // can't read the collection; forbidden for readers. Contributors see content and
  // moderation only: sharing, link and transfer entries name who has access,
  // which only the owner may see (listing shares is owner-only).
  async activity(id: string, user: AuthUser, query: CursorQueryDto) {
    const collection = await this.requireCollection(id);
    const access = await this.policy.resolve(collection, user);
    if (!access.canRead) throw new NotFoundException("Collection not found");
    if (!access.canWriteContent) throw new ForbiddenException("Forbidden");
    const limit = query.limit ?? 20;
    const cursor = query.cursor ? decodeCursor<{ id: string }>(query.cursor) : null;
    if (
      query.cursor &&
      (!cursor ||
        typeof cursor.id !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(cursor.id) ||
        !(await this.prisma.auditLog.findFirst({
          where: { id: cursor.id, collectionId: id, category: "content" },
        })))
    )
      throw appError("invalid_cursor");
    const rows = await this.prisma.auditLog.findMany({
      where: {
        collectionId: id,
        category: "content",
        action: access.isOwner
          ? { not: "audit.read" }
          : { in: [...contentActions, ...moderationActions] },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    const [people, items] = await Promise.all([
      personRefs(
        this.prisma,
        page.flatMap((row) => [row.actorUserId, row.targetUserId]),
      ),
      this.prisma.resource.findMany({
        where: {
          collectionId: id,
          id: { in: page.flatMap((row) => (row.resourceId ? [row.resourceId] : [])) },
        },
      }),
    ]);
    const titles = new Map(
      (
        await this.prisma.linkMetadata.findMany({
          where: { url: { in: items.flatMap((item) => (item.url ? [item.url] : [])) } },
          select: { url: true, title: true },
        })
      ).map((row) => [row.url, row.title]),
    );
    const itemViews = new Map<string, NonNullable<ActivityEntry["item"]>>();
    for (const item of items) {
      let title: string | null = null;
      if (item.kind === "heading") title = item.titleOverride;
      else if (item.kind === "external_link") title = titles.get(item.url ?? "") ?? item.url;
      else if (item.linkedCollectionId) {
        const target = await this.prisma.collection.findUnique({
          where: { id: item.linkedCollectionId },
        });
        if (
          target &&
          target.hubId === collection.hubId &&
          (await this.policy.resolve(target, user)).canRead
        )
          title = target.title;
      }
      itemViews.set(item.id, {
        id: item.id,
        kind: wireToken(item.kind, ["external_link", "collection_link", "heading"]),
        title,
      });
    }
    return {
      items: page.map(
        (row): ActivityEntry => ({
          id: row.id,
          action: wireToken(row.action, auditActions),
          actor: people.get(row.actorUserId ?? "") ?? null,
          target: (row.targetUserId && people.get(row.targetUserId)) || null,
          item: (row.resourceId && itemViews.get(row.resourceId)) || null,
          createdAt: row.createdAt.toISOString(),
        }),
      ),
      meta: {
        limit,
        nextCursor: rows.length > limit ? encodeCursor({ id: page.at(-1)?.id }) : null,
      },
    };
  }

  // Everyone who has shaped the collection's content (creation, details, items),
  // most recent first, from its activity entries (ADR-0015). Suspended accounts
  // are left out, as everywhere people are shown.
  private async contributors(collectionId: string) {
    const groups = await this.prisma.auditLog.groupBy({
      by: ["actorUserId"],
      where: { collectionId, category: "content", action: { in: [...contentActions] } },
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: "desc" } },
    });
    const people = await personRefs(
      this.prisma,
      groups.map((group) => group.actorUserId),
    );
    const ordered = groups.flatMap((group) => people.get(group.actorUserId ?? "") ?? []);
    return { people: ordered.slice(0, 5), total: ordered.length };
  }

  private async createInHub(user: AuthUser, hubId: string, dto: CreateCollectionDto) {
    const saved = await this.prisma.$transaction(async (tx) => {
      const visibility = dto.visibility ?? "public";
      const created = await tx.collection.create({
        include: collectionTags,
        data: {
          hubId,
          // Immutable creator/provenance: unchanged if ownership is later
          // transferred (the owning hubId changes, the creator does not).
          creatorUserId: user.userId,
          title: dto.title,
          description: dto.description,
          visibility,
          linkNonce: visibility === "link" ? newLinkNonce() : null,
        },
      });
      const event = { hubId, actorUserId: user.userId, collectionId: created.id };
      await recordAudit(tx, { ...event, action: "collection.created" });
      return created;
    });
    return this.toPublicCollection(saved);
  }

  private async listPublicCollections(
    query: CursorQueryDto,
    extraWhere: Prisma.CollectionWhereInput,
  ) {
    return this.listCollectionsKeyset(query, {
      visibility: "public",
      ...availableCollections(),
      ...extraWhere,
    });
  }

  private async listCollectionsKeyset(query: CursorQueryDto, where: Prisma.CollectionWhereInput) {
    const limit = query.limit ?? 20;
    const cursor = query.cursor ? decodeCursor<{ u: string; id: string }>(query.cursor) : null;
    if (
      query.cursor &&
      (cursor === null ||
        typeof cursor.u !== "string" ||
        typeof cursor.id !== "string" ||
        !isUUID(cursor.id) ||
        Number.isNaN(Date.parse(cursor.u)))
    ) {
      throw appError("invalid_cursor");
    }

    const rows = await this.prisma.collection.findMany({
      where: {
        AND: [
          where,
          ...(cursor
            ? [
                {
                  OR: [
                    { updatedAt: { lt: new Date(cursor.u) } },
                    { updatedAt: new Date(cursor.u), id: { lt: cursor.id } },
                  ],
                },
              ]
            : []),
        ],
      },
      include: collectionListingInclude,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });

    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    const nextCursor =
      rows.length > limit && last ? encodeCursor({ u: last.updatedAt, id: last.id }) : null;
    return { items: await this.toListings(items), meta: { limit, nextCursor } };
  }

  private async toListings(items: CollectionListingRow[]) {
    // Sections are heading items; everything else in the collection is a resource.
    const sections = new Map(
      (
        await this.prisma.resource.groupBy({
          by: ["collectionId"],
          where: { collectionId: { in: items.map((item) => item.id) }, kind: ResourceKind.HEADING },
          _count: { _all: true },
        })
      ).map((row) => [row.collectionId, row._count._all]),
    );
    const saves = new Map(
      (
        await this.prisma.collectionSave.groupBy({
          by: ["collectionId"],
          where: { collectionId: { in: items.map((item) => item.id) } },
          _count: { _all: true },
        })
      ).map((row) => [row.collectionId, row._count._all]),
    );
    return items.map((item) => ({
      ...this.toPublicCollection(item),
      saveCount: saves.get(item.id) ?? 0,
      sectionCount: sections.get(item.id) ?? 0,
      resourceCount: item._count.resources - (sections.get(item.id) ?? 0),
      hub: {
        id: item.hub.id,
        handle: item.hub.handle,
        name: item.hub.name,
      },
    }));
  }

  private async requireCollection(
    id: string,
    message = "Collection not found",
  ): Promise<CollectionWithTags> {
    const collection = await this.prisma.collection.findUnique({
      where: { id },
      include: collectionTags,
    });
    if (!collection) {
      throw new NotFoundException(message);
    }
    return collection;
  }

  private toPublicCollection(collection: CollectionWithTags): WireCollection {
    return {
      id: collection.id,
      hubId: collection.hubId,
      title: collection.title,
      description: collection.description,
      tags: collection.tags.map(({ tag }) => tag.name),
      visibility: wireToken(collection.visibility, ["public", "link", "private"]),
      // Only callers that may read the collection build this view, so they may copy its link.
      linkKey: visibleLinkKey(collection),
      commentsEnabled: collection.commentsEnabled,
      version: Number(collection.version),
      createdAt: collection.createdAt.toISOString(),
      updatedAt: collection.updatedAt.toISOString(),
    };
  }
}

type AuditEvent = Omit<AuditInput, "hubId" | "actorUserId" | "collectionId">;

const moderationActions = [
  "comment.hidden",
  "comment.shown",
  "comment.answer_marked",
  "comment.answer_unmarked",
] as const;

const collectionTags = {
  tags: {
    select: { tag: { select: { name: true } } },
    orderBy: [{ itemCount: "desc" as const }, { tag: { name: "asc" as const } }],
  },
};
type CollectionWithTags = Collection & { tags: { tag: { name: string } }[] };
const hubListing = { select: { id: true, handle: true, name: true } } as const;
const collectionListingInclude = {
  ...collectionTags,
  hub: hubListing,
  _count: { select: { resources: true } },
} satisfies Prisma.CollectionInclude;
type CollectionListingRow = Prisma.CollectionGetPayload<{
  include: typeof collectionListingInclude;
}>;
