import { createHash, randomBytes } from "node:crypto";
import { Injectable, NotFoundException } from "@nestjs/common";
import { publicOrigins } from "@ntumie/config/public-origins";
import type {
  CollectionAccessList,
  CollectionImpact,
  CollectionKeeper,
  CollectionOutline,
  CreateShareResult,
  CursorMeta,
  DiscoverOverview,
  HubCard,
  HubPage,
  PopularTag,
  SavedCollection,
  ShareDescriptor,
  SharedCollection,
  SubscriptionsView,
  Collection as WireCollection,
} from "@ntumie/types";
import { isUUID } from "class-validator";
import { CursorQueryDto } from "src/common/dto/cursor-query.dto";
import { ResourceKind } from "src/common/enums/resource-kind.enum";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { spendSharingEmails } from "src/common/sharing-emails";
import { decodeCursor, encodeCursor } from "src/common/utils/cursor.util";
import { toVersionEtag } from "src/common/utils/etag.util";
import { PrismaService } from "src/database/prisma.service";
import { Collection, Hub, Prisma } from "src/generated/prisma/client";
import { type AuditInput, recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { invitationLifetime } from "../../common/invitations";
import { wireToken } from "../../common/utils/wire-token";
import { emailConfig } from "../../email/config";
import { officialIds } from "../../operations/official-guides";
import {
  availableCollections,
  hubInSight,
  notHeld,
  openCollections,
  openHub,
  openHubJoin,
} from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { hubRole, hubsOf, lockHubAs, runsHub } from "../hubs/current-hub";
import { blockedIn } from "../hubs/hub-blocks.service";
import { hubState, startHubDeletion } from "../hubs/hub-lifecycle.service";
import { ensurePersonalHub } from "../hubs/hub-onboarding";
import { activeHubPeople, hubPeopleOf, ownedHubLinks } from "../hubs/hub-people";
import { HubsService } from "../hubs/hubs.service";
import { hubOwnerPlan, requireHubPlan, requireUnlocked } from "../hubs/plan";
import { notify, publishOnce } from "../notifications/notify";
import { applyCollectionImpact, collectionImpact } from "./collection-impact";
import { CollectionImpactDto } from "./dto/collection-impact.dto";
import { CreateCollectionDto } from "./dto/create-collection.dto";
import { CreateShareDto } from "./dto/create-share.dto";
import { HubCollectionsQueryDto } from "./dto/hub-collections-query.dto";
import { UpdateCollectionDto } from "./dto/update-collection.dto";
import { visibilities } from "./dto/visibility";
import { linkKey, newLinkNonce, visibleLinkKey } from "./link-key";
import { afterRecent, recentCursor, recentFirst } from "./recent-page";
import { isShownSection, shownSectionsSql } from "./sections-shown";
import { cancelInvitationMail, invitationMail, queueShareMail } from "./share-mail";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const invitationUrl = (token: string) =>
  new URL(`/c/invite#token=${token}`, publicOrigins(process.env).webOrigin).href;

@Injectable()
export class CollectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hubs: HubsService,
    private readonly policy: CollectionPolicyService,
  ) {}

  async create(user: AuthUser, dto: CreateCollectionDto) {
    const hubId = (await ensurePersonalHub(this.prisma, user.userId)).id;
    return this.createInHub(user, hubId, dto);
  }

  async update(id: string, user: AuthUser, dto: UpdateCollectionDto) {
    const collection = await this.requireCollection(id);
    // Contributors change the title and description; the read setting is the owner's.
    const access = await this.policy.resolve(collection, user);
    if (!access.keeps) throw appError("forbidden");
    if (dto.visibility !== undefined && !access.canManage) throw appError("forbidden");

    const visibility = dto.visibility ?? collection.visibility;
    // Details that shape the collection's content make its owner a contributor
    // (ADR-0015); the read setting is recorded on its own.
    const detailsChanged =
      (dto.title !== undefined && dto.title !== collection.title) ||
      (dto.description !== undefined && dto.description !== collection.description);
    // A read-only collection takes no new details while it stays private; its owner may still make
    // it public or link-only, which unlocks it.
    if (detailsChanged && access.readOnly && visibility === "private")
      throw appError("collection_read_only");
    // Choosing private is premium on the hub owner's plan; a collection already private may stay so.
    if (visibility === "private" && collection.visibility !== "private")
      await requireHubPlan(this.prisma, collection.hubId, visibility);
    // A held collection can't be opened to more readers.
    if (visibility !== "private" && visibility !== collection.visibility)
      await this.policy.requireUnrestricted(collection);
    if (Number(dto.version) !== Number(collection.version)) {
      throw appError("version_conflict");
    }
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
    const saved = await this.mutate(
      collection,
      user,
      access.canManage ? "run" : null,
      events,
      async (tx) => {
        const current = await tx.collection.findUniqueOrThrow({
          where: { id: collection.id, hubId: collection.hubId },
        });
        if (current.version !== collection.version) throw appError("version_conflict");
        const updated = await tx.collection.update({
          include: collectionTags,
          where: { id: collection.id, hubId: collection.hubId, version: collection.version },
          data: {
            title: dto.title ?? collection.title,
            description: dto.description ?? collection.description,
            visibility,
            // The nonce outlives a change of setting, so Undo restores the same link.
            linkNonce:
              visibility === "link" ? (current.linkNonce ?? newLinkNonce()) : current.linkNonce,
            version: { increment: 1 },
          },
        });
        if (visibility === "public") await publishOnce(tx, collection.id);
        return updated;
      },
    );
    return this.toPublicCollection(saved);
  }

  async impact(id: string, user: AuthUser): Promise<CollectionImpact> {
    return this.prisma.withAuthority(async () => {
      const collection = await this.requireCollection(id);
      await this.policy.requireDelete(collection, user);
      const { view } = await collectionImpact(this.prisma, collection, user.userId);
      return { ...view, lastInHub: await this.lastInHub(collection, user) };
    });
  }

  // A hub is never empty (ADR-0079): its last collection goes only with the hub, by its owner
  // ("Delete both"), which starts the hub's 30 days and leaves the collection in it until then.
  // The hub's row is locked before it is counted, so two deletes can't both pass as not the last.
  async remove(id: string, user: AuthUser, dto: CollectionImpactDto = {}) {
    const collection = await this.requireCollection(id);
    await this.policy.requireDelete(collection, user);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM hubs WHERE id = ${collection.hubId}::uuid FOR UPDATE`;
      const last = (await tx.collection.count({ where: { hubId: collection.hubId } })) === 1;
      if (last) {
        if (!dto.withHub) throw appError("hub_never_empty");
        if ((await hubRole(tx, user.userId, collection.hubId)) !== "owner")
          throw appError("forbidden");
        const hub = await tx.hub.findUniqueOrThrow({ where: { id: collection.hubId } });
        const deleting = hub.deletedAt ? hub : await startHubDeletion(tx, hub.id, user.userId);
        return { id, deleted: false, hubDeleteAfter: deleting.deleteAfter?.toISOString() ?? null };
      }
      // Delete both was asked for a collection that is no longer the hub's last.
      if (dto.withHub) throw appError("version_conflict");
      await this.mutate(
        collection,
        user,
        "delete",
        { action: "collection.deleted" },
        async (tx) => {
          const current = await tx.collection.findUniqueOrThrow({
            where: { id, hubId: collection.hubId },
          });
          await applyCollectionImpact(tx, current, user.userId, dto.impactToken);
          await tx.collection.delete({ where: { id: collection.id, hubId: collection.hubId } });
        },
      );
      return { id, deleted: true, hubDeleteAfter: null };
    });
  }

  // Whether this is its hub's last collection, and so whether its delete offers Delete both (the
  // hub's owner) or says why it can't go (everyone else).
  private async lastInHub(collection: Collection, user: AuthUser) {
    if ((await this.prisma.collection.count({ where: { hubId: collection.hubId } })) !== 1)
      return null;
    const hub = await this.prisma.hub.findUniqueOrThrow({
      where: { id: collection.hubId },
      select: {
        name: true,
        ownerUserId: true,
        subscriberCount: true,
        owner: { select: { name: true } },
      },
    });
    return {
      hubId: collection.hubId,
      hubName: hub.name,
      ownerName: hub.owner.name,
      owner: hub.ownerUserId === user.userId,
      subscriberCount: hub.subscriberCount,
    };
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
  // invited; both get the email, with the person's message. A read-only collection adds nobody.
  async createShare(id: string, user: AuthUser, dto: CreateShareDto): Promise<CreateShareResult> {
    const collection = await this.requireCollection(id);
    const access = await this.policy.requireManage(collection, user);
    if (access.readOnly) throw appError("collection_read_only");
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
      // Under the row lock, so a change of setting can't slip in between.
      await requireUnlocked(tx, collection.id);
      // The hub's people already have every collection in it: nobody to add or invite.
      const inHub = new Set(
        (await hubPeopleOf(tx, collection.hubId)).map((person) => person.email.toLowerCase()),
      );
      const fresh = emails.filter((email) => email !== inviter.email && !inHub.has(email));
      // Someone blocked in the hub is never given access to it; the sharer is told why.
      if (
        await tx.hubBlock.findFirst({
          where: {
            hubId: collection.hubId,
            userId: { in: fresh.flatMap((email) => byEmail.get(email) ?? []) },
          },
          select: { userId: true },
        })
      )
        throw appError("person_blocked");
      const existing = await tx.collectionShare.findMany({
        where: { collectionId: collection.id, userId: { in: [...byEmail.values()] } },
      });
      // Each new person, and each changed role, gets an email; today's allowance must cover them.
      const mails = fresh.filter((email) => {
        const userId = byEmail.get(email);
        return !userId || existing.find((share) => share.userId === userId)?.role !== role;
      }).length;
      await spendSharingEmails(tx, user.userId, mails);
      const origin = publicOrigins(process.env).webOrigin;
      for (const email of fresh) {
        const userId = byEmail.get(email);
        let collectionUrl: string;
        let identifier: string;
        const expiresAt = new Date(Date.now() + invitationLifetime);
        if (userId) {
          const previous = existing.find((share) => share.userId === userId);
          await tx.collectionShare.upsert({
            where: { collectionId_userId: { collectionId: collection.id, userId } },
            update: { role },
            create: { collectionId: collection.id, userId, role },
          });
          // The share replaces any invitation to the same address, so an old link can't bring
          // the person back after they're removed.
          await this.dropInvitations(tx, { collectionId: collection.id, email });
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
          await notify(tx, [userId], {
            kind: "share",
            actorUserId: user.userId,
            hubId: collection.hubId,
            collectionId: collection.id,
            detail: { role },
          });
          collectionUrl = new URL(`/c/${collection.id}`, origin).href;
          identifier = `collection-share:${collection.id}:${userId}`;
        } else {
          const token = randomBytes(32).toString("base64url");
          const fields = {
            role,
            message: dto.message?.trim() || null,
            invitedById: user.userId,
            tokenHash: hashToken(token),
            expiresAt,
          };
          const row = await tx.collectionInvitation.upsert({
            where: { collectionId_email: { collectionId: collection.id, email } },
            update: fields,
            create: { collectionId: collection.id, email, ...fields },
          });
          events.push({ action: "share.invited", role });
          invited.push(email);
          collectionUrl = invitationUrl(token);
          identifier = invitationMail(row.id);
        }
        await queueShareMail(tx, {
          to: email,
          identifier,
          collectionUrl,
          collectionTitle: collection.title,
          role,
          message: dto.message,
          inviter,
          expiresAt,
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
        const invitation = await tx.collectionInvitation.findFirst({
          where: { id: invitationId, collectionId: collection.id, expiresAt: { gt: new Date() } },
        });
        if (!invitation) throw new NotFoundException("Invitation not found");
        // An email still waiting names the old role: it's replaced by one with the new role and a
        // new link (only the token's hash is kept). One already sent stays sent; its link takes the
        // invitation's role when it's accepted. The new email is this person's invitation now.
        const unsent = (await cancelInvitationMail(tx, [invitation.id])) > 0;
        const token = randomBytes(32).toString("base64url");
        await tx.collectionInvitation.update({
          where: { id: invitation.id },
          data: {
            role,
            ...(unsent ? { tokenHash: hashToken(token), invitedById: user.userId } : {}),
          },
        });
        if (!unsent) return;
        const inviter = await tx.user.findUniqueOrThrow({
          where: { id: user.userId },
          select: { name: true, email: true },
        });
        await queueShareMail(tx, {
          to: invitation.email,
          identifier: invitationMail(invitation.id),
          collectionUrl: invitationUrl(token),
          collectionTitle: collection.title,
          role,
          message: invitation.message,
          inviter,
          expiresAt: invitation.expiresAt,
        });
      },
    );
    return { collectionId: collection.id, invitationId, role };
  }

  async removeInvitation(id: string, user: AuthUser, invitationId: string) {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    await this.mutateOwned(collection, user, { action: "share.invitation_revoked" }, async (tx) => {
      const removed = await this.dropInvitations(tx, {
        id: invitationId,
        collectionId: collection.id,
      });
      if (!removed) throw new NotFoundException("Invitation not found");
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
      // The row is locked first, so of two accepts of one token the second finds it gone.
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM collection_invitations WHERE token_hash = ${hashToken(token)} FOR UPDATE`;
      const invitation =
        locked &&
        (await tx.collectionInvitation.findUnique({
          where: { id: locked.id },
          include: { collection: { select: { hubId: true } } },
        }));
      if (
        !invitation ||
        invitation.expiresAt <= new Date() ||
        !account.emailVerified ||
        invitation.email !== account.email.toLowerCase()
      )
        throw appError("not_found");
      // A hold, on the collection or its hub, stops new people joining, an accepted invitation
      // included.
      const [held, hubHeld] = await Promise.all([
        tx.collectionHold.findUnique({
          where: { collectionId: invitation.collectionId },
          select: { active: true },
        }),
        tx.hubHold.findUnique({
          where: { hubId: invitation.collection.hubId },
          select: { active: true },
        }),
      ]);
      if (held?.active || hubHeld?.active) throw appError("collection_held");
      // Nor someone blocked in the hub, neutrally: the invitation simply isn't there for them.
      if (await blockedIn(tx, invitation.collection.hubId, user.userId))
        throw appError("not_found");
      // Nor does a read-only collection take anyone new; the invitation waits for it to unlock.
      await requireUnlocked(tx, invitation.collectionId);
      // The hub's people already have the collection; a share is for everyone else.
      if (!(await hubRole(tx, user.userId, invitation.collection.hubId)))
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
        await this.dropInvitations(tx, {
          collectionId: collection.id,
          email: target.email.trim().toLowerCase(),
        });
      return tx.collectionShare.deleteMany({
        where: { collectionId: collection.id, userId: targetUserId },
      });
    });
    return { collectionId: collection.id, userId: targetUserId, removed: true };
  }

  // Deletes these invitations and cancels their unsent emails; returns how many went.
  private async dropInvitations(
    tx: Prisma.TransactionClient,
    where: Prisma.CollectionInvitationWhereInput,
  ) {
    const rows = await tx.collectionInvitation.findMany({ where, select: { id: true } });
    if (!rows.length) return 0;
    const ids = rows.map((row) => row.id);
    await tx.collectionInvitation.deleteMany({ where: { id: { in: ids } } });
    await cancelInvitationMail(tx, ids);
    return ids.length;
  }

  async listShares(id: string, user: AuthUser): Promise<CollectionAccessList> {
    const collection = await this.requireCollection(id);
    await this.policy.requireManage(collection, user);
    const [hubPeople, shares, invitations] = await Promise.all([
      hubPeopleOf(this.prisma, collection.hubId),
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
    // A share kept for someone now in the hub stays, unlisted, while their hub role covers it.
    const inHub = new Set(hubPeople.map((person) => person.userId));
    return {
      hubPeople: hubPeople
        .filter((person) => person.active)
        .map((person) => ({
          userId: person.userId,
          displayName: person.name,
          username: person.username,
          role: person.role,
        })),
      people: shares
        .filter((share) => !inHub.has(share.userId))
        .map((share) => ({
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

  // Anyone who can read a collection can save it, a link reader included (prototype).
  async save(id: string, user: AuthUser, linkKey?: string) {
    const collection = await this.requireCollection(id);
    const access = await this.policy.requireRead(collection, user, linkKey);
    // Read through the key alone: the save keeps the link's nonce, and opens only while it works.
    const linkNonce = access.viaLinkKey ? collection.linkNonce : null;
    await this.prisma.collectionSave.upsert({
      where: { collectionId_userId: { collectionId: collection.id, userId: user.userId } },
      update: { linkNonce, title: collection.title },
      // Whether it is a reader's save is decided now, once: a role given later changes no count.
      create: {
        collectionId: collection.id,
        userId: user.userId,
        linkNonce,
        title: collection.title,
        byKeeper: access.keeps,
      },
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
    // A hub you have a role in shows its collections through that role, not here.
    const ownHubs = (await hubsOf(this.prisma, user.userId)).map((hub) => hub.id);
    const shares = await this.prisma.collectionShare.findMany({
      where: {
        userId: user.userId,
        collection: {
          ...(await availableCollections(this.prisma, user.userId)),
          hubId: { notIn: ownHubs },
        },
      },
      include: { collection: { include: collectionListingInclude } },
      orderBy: { createdAt: "desc" },
    });
    // Shared with me lists only collections people were added to (prototype).
    const listings = await this.toListings(shares.map((s) => s.collection));
    return shares.map((s, at) => ({
      ...listings[at],
      shareRole: wireToken(s.role, ["viewer", "contributor"]),
    }));
  }

  async listSaved(user: AuthUser): Promise<SavedCollection[]> {
    const saves = await this.prisma.collectionSave.findMany({
      where: { userId: user.userId },
      include: { collection: { include: collectionListingInclude } },
      orderBy: { savedAt: "desc" },
    });
    // Dormant handling: a save the person can no longer read (made private, held, its link reset)
    // stays listed but unavailable, and revives when it opens again. The policy decides; a save made
    // through a link presents the key of the nonce it kept.
    const access = await this.policy.resolveMany(
      saves.map((s) => s.collection),
      user,
    );
    const listings = new Map(
      (await this.toListings(saves.map((s) => s.collection))).map((row) => [row.id, row]),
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
        const savedAt = s.savedAt.toISOString();
        // Revoked: only what they saw. Readable: the live collection, its title kept as last seen.
        if (!available) return { id: s.collection.id, title: s.title, savedAt, available };
        if (s.title !== s.collection.title)
          await this.prisma.collectionSave.update({
            where: { collectionId_userId: { collectionId: s.collectionId, userId: user.userId } },
            data: { title: s.collection.title },
          });
        return { ...(listings.get(s.collection.id) as WireCollection), savedAt, available };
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
      ${openHubJoin}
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
      ${openHubJoin}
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
          pictureSeed: hub.pictureSeed,
          publicCollectionCount: hub.publicCollectionCount,
          collectionSaves: saves.get(hub.id) ?? 0,
          subscriberCount: hub.subscriberCount,
        },
      ];
    });
  }

  /**
   * Your home › Subscriptions: the hubs followed that are open to everyone (a held, hidden or deleting
   * hub leaves the list, its subscription kept), newest first, and their 5 newest public collections.
   */
  async subscriptions(userId: string): Promise<SubscriptionsView> {
    const rows = await this.prisma.hubSubscription.findMany({
      where: { userId, hub: openHub },
      orderBy: [{ createdAt: "desc" }, { hubId: "desc" }],
      select: { hubId: true, muted: true, createdAt: true },
    });
    const ids = rows.map((row) => row.hubId);
    const [cards, latest] = await Promise.all([
      this.hubCards(ids),
      this.prisma.collection.findMany({
        where: { hubId: { in: ids }, visibility: "public", ...openCollections },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: 5,
        select: { id: true },
      }),
    ]);
    const byId = new Map(cards.map((card) => [card.id, card]));
    return {
      hubs: rows.flatMap((row) => {
        const hub = byId.get(row.hubId);
        return hub ? [{ hub, muted: row.muted, subscribedAt: row.createdAt.toISOString() }] : [];
      }),
      latest: await this.listingsInOrder(latest.map((c) => c.id)),
    };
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
      ${openHubJoin}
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
      ${openHubJoin}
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

  async getHubPage(hubId: string, viewer: AuthUser | null, query: HubCollectionsQueryDto) {
    const hub = await this.prisma.hub.findUnique({ where: { id: hubId } });
    return this.buildHubPage(hub, viewer, query);
  }

  // Handle resolution for /@handle pages. The handle is the handy way in; the
  // payload carries the immutable hubId, which is what clients keep. Handle
  // semantics stay in the hubs module.
  async getHubPageByHandle(handle: string, viewer: AuthUser | null, query: HubCollectionsQueryDto) {
    const hub = await this.hubs.getHubByHandle(handle);
    return this.buildHubPage(hub, viewer, query);
  }

  // The same page for everyone, also while the hub has no public collection. A hub out
  // of sight (hidden, deleted, its owner stopped) is not found, except by its people, who see it as
  // visitors would with its state; a held collection is never listed here.
  private async buildHubPage(
    hub: Hub | null,
    viewer: AuthUser | null,
    query: HubCollectionsQueryDto,
  ): Promise<HubPage & { meta: CursorMeta }> {
    const inSight =
      hub &&
      (await this.prisma.hub.findFirst({
        where: { id: hub.id, ...hubInSight(viewer?.userId) },
        select: { id: true },
      }));
    if (!hub || !inSight) throw new NotFoundException("Hub not found");
    const listed: Prisma.CollectionWhereInput = { hubId: hub.id, visibility: "public", ...notHeld };
    const [collections, publicCollectionCount, saves, role, subscription] = await Promise.all([
      this.listCollectionsKeyset(query, listed),
      this.prisma.collection.count({ where: listed }),
      this.hubSaves([hub.id]),
      viewer ? hubRole(this.prisma, viewer.userId, hub.id) : null,
      viewer
        ? this.prisma.hubSubscription.findUnique({
            where: { hubId_userId: { hubId: hub.id, userId: viewer.userId } },
            select: { muted: true },
          })
        : null,
    ]);
    return {
      hub: {
        id: hub.id,
        handle: hub.handle,
        name: hub.name,
        description: hub.description,
        pictureSeed: hub.pictureSeed,
        publicCollectionCount,
        collectionSaves: saves.get(hub.id) ?? 0,
        subscriberCount: hub.subscriberCount,
        createdAt: hub.createdAt.toISOString(),
        updatedAt: hub.updatedAt.toISOString(),
      },
      collections: collections.items,
      state: role ? await hubState(this.prisma, hub) : null,
      // Anyone outside a hub may report it, except the product's own.
      reportable: !role && hub.id !== officialIds.hub,
      subscribed: viewer && !role ? Boolean(subscription) : null,
      meta: collections.meta,
    };
  }

  async listHubCollections(hubId: string, viewer: AuthUser | null, query: HubCollectionsQueryDto) {
    if (
      !(await this.prisma.hub.findFirst({
        where: { id: hubId, ...hubInSight(viewer?.userId) },
        select: { id: true },
      }))
    )
      throw new NotFoundException("Hub not found");

    const inHub = viewer !== null && (await hubRole(this.prisma, viewer.userId, hubId)) !== null;

    // The hub's people see every collection that isn't held from them; everyone else sees the public subset.
    return this.listCollectionsKeyset(query, {
      hubId,
      ...(inHub
        ? await availableCollections(this.prisma, viewer?.userId)
        : { visibility: "public", ...openCollections }),
    });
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
      where: { id: collection.hubId, ...hubInSight(viewer?.userId) },
      select: { id: true, handle: true, name: true },
    });
    const visible = Boolean(hub);
    const siblings = visible
      ? await this.prisma.collection.findMany({
          where: {
            hubId: collection.hubId,
            ...(access.hubRole
              ? await availableCollections(this.prisma, viewer?.userId)
              : { OR: [{ id }, { visibility: "public", ...openCollections }] }),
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
    const [rows, saved] = await Promise.all([
      this.prisma.resource.findMany({
        where: { collectionId: id },
        select: { id: true, kind: true, titleOverride: true },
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
        visibility: wireToken(row.visibility, visibilities),
      })),
      // Readers don't see a section until it holds a link (Editing shows it with a hint).
      sections: rows
        .filter((_, index) => isShownSection(rows, index))
        .map((heading) => ({ id: heading.id, title: heading.titleOverride ?? "" })),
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

    const reason = access.hubRole ? await this.policy.holdReason(collection) : null;
    const creator = collection.creatorUserId
      ? await this.prisma.user.findFirst({
          where: { id: collection.creatorUserId, accountState: "active" },
          select: { id: true, username: true },
        })
      : null;
    const [keepers, links, shown] = await Promise.all([
      this.keepers(collection),
      this.prisma.resource.count({
        where: { collectionId: collection.id, kind: { not: ResourceKind.HEADING } },
      }),
      this.sectionsShown([collection.id]),
    ]);
    return {
      collection: {
        ...this.toPublicCollection(collection),
        keepers,
        sectionCount: shown.get(collection.id) ?? 0,
        resourceCount: links,
        creator: creator ? { userId: creator.id, username: creator.username } : null,
        // What anyone can read is reportable by those who don't keep it, never the product's own.
        reportable:
          !access.keeps &&
          collection.visibility !== "private" &&
          collection.hubId !== officialIds.hub,
        capabilities: {
          canManage: access.canManage,
          canDelete: access.canDelete,
          canEdit: access.canWriteContent,
          ...(access.keeps && access.readOnly ? { readOnly: true } : {}),
          ...(access.canManage
            ? { premiumHub: (await hubOwnerPlan(this.prisma, collection.hubId)) === "premium" }
            : {}),
        },
        ...(reason
          ? {
              restriction: {
                reason,
                supportUrl: emailConfig().supportUrl,
              },
            }
          : {}),
      },
      etag: toVersionEtag(Number(collection.version)),
      lastModified: collection.updatedAt.toUTCString(),
    };
  }

  private mutateOwned<T>(
    collection: Collection,
    user: AuthUser,
    event: AuditEvent | AuditEvent[] | undefined,
    mutate: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.mutate(collection, user, "run", event, mutate);
  }

  // Changes that need a hub role ("run": owner or manager; "delete": those, or an editor for a
  // collection they made) lock the row only while the role still holds; a contributor's (already
  // authorized by the policy) lock it as it is.
  private async mutate<T>(
    collection: Collection,
    user: AuthUser,
    need: "run" | "delete" | null,
    event: AuditEvent | AuditEvent[] | undefined,
    mutate: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string; creator_user_id: string | null }>>`
        SELECT c.id, c.creator_user_id FROM collections c
        WHERE c.id = ${collection.id}::uuid AND c.hub_id = ${collection.hubId}::uuid FOR UPDATE`;
      const role = need ? await hubRole(tx, user.userId, collection.hubId) : null;
      const allowed =
        need === null ||
        runsHub(role) ||
        (need === "delete" && role === "editor" && locked[0]?.creator_user_id === user.userId);
      if (locked.length !== 1 || !allowed) throw new NotFoundException("Collection not found");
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

  // Everyone who can edit the collection: the hub's owner, managers and editors, then the people
  // added to it as contributors who aren't in the hub. Each name links to the oldest hub its person
  // owns.
  private async keepers(collection: Collection): Promise<CollectionKeeper[]> {
    const [hubPeople, contributors] = await Promise.all([
      activeHubPeople(this.prisma, collection.hubId),
      this.prisma.collectionShare.findMany({
        where: {
          collectionId: collection.id,
          role: "contributor",
          user: { accountState: "active" },
        },
        select: { user: { select: { id: true, username: true } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const inHub = new Set(hubPeople.map((person) => person.userId));
    const rows = [
      ...hubPeople.map((person) => ({
        userId: person.userId,
        username: person.username,
        role: person.role,
      })),
      ...contributors
        .filter(({ user }) => !inHub.has(user.id))
        .map(({ user }) => ({
          userId: user.id,
          username: user.username,
          role: "contributor" as const,
        })),
    ];
    const links = await ownedHubLinks(
      this.prisma,
      rows.map((row) => row.userId),
    );
    return rows.map((row) => ({ ...row, hubId: links.get(row.userId) ?? null }));
  }

  /** A new collection in a hub the person has a role in; one being deleted takes none. */
  async createInHub(user: AuthUser, hubId: string, dto: CreateCollectionDto) {
    await requireHubPlan(this.prisma, hubId, dto.visibility);
    const saved = await this.prisma.$transaction(async (tx) => {
      const { hub } = await lockHubAs(tx, hubId, user.userId);
      if (hub.deletedAt) throw appError("forbidden");
      const visibility = dto.visibility ?? "public";
      const created = await tx.collection.create({
        include: collectionTags,
        data: {
          hubId,
          // Immutable provenance: who created it (collections never change hubs).
          creatorUserId: user.userId,
          title: dto.title,
          description: dto.description,
          visibility,
          linkNonce: visibility === "link" ? newLinkNonce() : null,
        },
      });
      const event = { hubId, actorUserId: user.userId, collectionId: created.id };
      await recordAudit(tx, { ...event, action: "collection.created" });
      await publishOnce(tx, created.id);
      return created;
    });
    return this.toPublicCollection(saved);
  }

  private async listPublicCollections(
    query: HubCollectionsQueryDto,
    extraWhere: Prisma.CollectionWhereInput,
  ) {
    return this.listCollectionsKeyset(query, {
      visibility: "public",
      ...openCollections,
      ...extraWhere,
    });
  }

  // A page of collections, most recently updated first (the default) or by name; a cursor holds its
  // own order, so one from the other order is refused.
  private async listCollectionsKeyset(
    query: HubCollectionsQueryDto,
    where: Prisma.CollectionWhereInput,
  ) {
    const limit = query.limit ?? 20;
    const byName = query.sort === "name";
    const after = byName ? afterName(query.cursor) : await afterRecent(this.prisma, query.cursor);
    const rows = await this.prisma.collection.findMany({
      where: { AND: [where, after] },
      include: collectionListingInclude,
      orderBy: byName ? [{ title: "asc" }, { id: "asc" }] : recentFirst,
      take: limit + 1,
    });

    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    const nextCursor =
      rows.length > limit && last
        ? byName
          ? encodeCursor({ n: last.title, id: last.id })
          : await recentCursor(this.prisma, last)
        : null;
    return { items: await this.toListings(items), meta: { limit, nextCursor } };
  }

  // Sections as readers see them: a heading counts once a link follows it (ADR-0076).
  private async sectionsShown(collectionIds: string[]) {
    if (!collectionIds.length) return new Map<string, number>();
    const rows = await this.prisma.$queryRaw<Array<{ collection_id: string; n: number }>>`
      SELECT collection_id, COUNT(*)::int AS n FROM (${shownSectionsSql(collectionIds)}) s
      GROUP BY collection_id`;
    return new Map(rows.map((row) => [row.collection_id, row.n]));
  }

  private async toListings(items: CollectionListingRow[]) {
    const sections = await this.sectionsShown(items.map((item) => item.id));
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
      resourceCount: item._count.resources,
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
      visibility: wireToken(collection.visibility, visibilities),
      // Only callers that may read the collection build this view, so they may copy its link.
      linkKey: visibleLinkKey(collection),
      version: Number(collection.version),
      createdAt: collection.createdAt.toISOString(),
      updatedAt: collection.updatedAt.toISOString(),
    };
  }
}

type AuditEvent = Omit<AuditInput, "hubId" | "actorUserId" | "collectionId">;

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
  // Links only: headings are sections, counted on their own.
  _count: { select: { resources: { where: { kind: { not: ResourceKind.HEADING } } } } },
} satisfies Prisma.CollectionInclude;
type CollectionListingRow = Prisma.CollectionGetPayload<{
  include: typeof collectionListingInclude;
}>;

function afterName(cursor: string | undefined): Prisma.CollectionWhereInput {
  if (!cursor) return {};
  const at = decodeCursor<{ n?: unknown; id?: unknown }>(cursor);
  if (typeof at?.n !== "string" || typeof at.id !== "string" || !isUUID(at.id))
    throw appError("invalid_cursor");
  return { OR: [{ title: { gt: at.n } }, { title: at.n, id: { gt: at.id } }] };
}
