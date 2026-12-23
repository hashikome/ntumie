import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { HubRole } from "@ntumie/types";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { PrismaService } from "src/database/prisma.service";
import { Collection, Resource } from "src/generated/prisma/client";
import { appError } from "../../common/errors/app-exception";
import { recentlyVerifiedViewer } from "../../common/verified-viewer";
import { acceptsLinkKey } from "../collections/link-key";
import { availableCollections } from "./availability";
import { hubRoleSql, runsHub } from "./current-hub";
import { readOnlyCollection } from "./plan";

export interface CollectionAccess {
  canRead: boolean;
  canWriteContent: boolean; // resources, tags (a hub role or a direct contributor), unless read-only or the hub is deleted
  keeps: boolean; // a hub role or a direct contributor, read-only or not (moderation, export)
  readOnly: boolean; // private on its hub owner's free plan: no content changes, no new people
  canManage: boolean; // imports, read setting, share, settings: those who run the hub
  canDelete: boolean; // those who run the hub, and an editor for a collection they made
  viaLinkKey: boolean; // access came only from a presented link key (not added, not public)
  hubRole: HubRole | null; // the viewer's role in the hub holding this collection
}

const NO_ACCESS: CollectionAccess = {
  canRead: false,
  canWriteContent: false,
  keeps: false,
  readOnly: false,
  canManage: false,
  canDelete: false,
  viaLinkKey: false,
  hubRole: null,
};

// Collection access, in order: the viewer's role in the collection's hub, a direct share, a link-only
// collection's key, public. A direct share is kept while a hub role covers it, and counts again
// once the role ends (ADR-0079).
@Injectable()
export class CollectionPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    collection: Collection,
    viewer: AuthUser | null,
    linkKey?: string,
  ): Promise<CollectionAccess> {
    return (await this.resolveBatch([collection], viewer, linkKey)).get(collection.id) ?? NO_ACCESS;
  }

  // Results live only for this operation. Every call checks current account,
  // hub role, hold and share state; link keys never enter batch resolution.
  // A read's session resolution moments ago already proved the account active.
  async resolveMany(collections: Collection[], viewer: AuthUser | null) {
    return this.resolveBatch(collections, viewer);
  }

  private async resolveBatch(collections: Collection[], viewer: AuthUser | null, linkKey?: string) {
    const result = new Map(collections.map((collection) => [collection.id, NO_ACCESS]));
    if (!collections.length) return result;
    if (
      viewer &&
      !recentlyVerifiedViewer(viewer) &&
      !(await this.prisma.user.findFirst({
        where: { id: viewer.userId, accountState: "active" },
        select: { id: true },
      }))
    )
      return result;
    const available = await this.prisma.collection.findMany({
      where: {
        AND: [
          { OR: collections.map(({ id, hubId }) => ({ id, hubId })) },
          await availableCollections(this.prisma, viewer?.userId),
        ],
      },
    });
    if (!available.length) return result;
    // Each hub's owner's plan, in one query (a private collection on the free plan is read-only),
    // and the viewer's role in each hub.
    const hubIds = [...new Set(available.map((collection) => collection.hubId))];
    const hubs = viewer
      ? await this.prisma.$queryRaw<
          { id: string; plan: string; deleted: boolean; role: string | null }[]
        >`
          SELECT h.id, u.plan, h.deleted_at IS NOT NULL AS deleted, ${hubRoleSql(viewer.userId)} AS role
          FROM hubs h JOIN users u ON u.id = h.owner_user_id
          WHERE h.id = ANY(${hubIds}::uuid[])`
      : [];
    const plans = new Map(hubs.map((hub) => [hub.id, hub.plan]));
    const roles = new Map(
      hubs.flatMap((hub) => (hub.role ? [[hub.id, hub.role as HubRole] as const] : [])),
    );
    const deleted = new Set(hubs.flatMap((hub) => (hub.deleted ? [hub.id] : [])));
    const sharedIds = available
      .filter((collection) => !roles.has(collection.hubId))
      .map((collection) => collection.id);
    const shares =
      viewer && sharedIds.length
        ? await this.prisma.collectionShare.findMany({
            where: { collectionId: { in: sharedIds }, userId: viewer.userId },
            select: { collectionId: true, role: true },
          })
        : [];
    const byId = new Map(shares.map((share) => [share.collectionId, share]));
    for (const collection of available) {
      const readOnly = readOnlyCollection(collection.visibility, plans.get(collection.hubId));
      const role = roles.get(collection.hubId);
      if (role) {
        const runs = runsHub(role);
        result.set(collection.id, {
          canRead: true,
          // A deleted hub's owner opens it to restore it; it takes no new content until then.
          canWriteContent: !readOnly && !deleted.has(collection.hubId),
          keeps: true,
          readOnly,
          canManage: runs,
          // The one place a collection's creator counts for access: an editor deletes their own.
          canDelete: runs || collection.creatorUserId === viewer?.userId,
          viaLinkKey: false,
          hubRole: role,
        });
        continue;
      }
      const share = byId.get(collection.id);
      const isPublic = collection.visibility === "public";
      const keyed = acceptsLinkKey(collection, linkKey);
      if (share || keyed || isPublic)
        result.set(collection.id, {
          canRead: true,
          canWriteContent: share?.role === "contributor" && !readOnly,
          keeps: share?.role === "contributor",
          readOnly,
          canManage: false,
          canDelete: false,
          viaLinkKey: !share && !isPublic && keyed,
          hubRole: null,
        });
    }
    return result;
  }

  // References authorize their own destination and require current same-hub
  // ownership. Return only readable targets, keyed by the referring resource.
  async readableReferences(
    items: Pick<Resource, "id" | "kind" | "collectionId" | "linkedCollectionId">[],
    viewer: AuthUser | null,
  ): Promise<Map<string, Collection>> {
    const refs = items.filter((item) => item.kind === "collection_link" && item.linkedCollectionId);
    if (!refs.length) return new Map();
    const ids = [
      ...new Set(refs.flatMap((item) => [item.collectionId, item.linkedCollectionId as string])),
    ];
    const collections = await this.prisma.collection.findMany({ where: { id: { in: ids } } });
    const byId = new Map(collections.map((collection) => [collection.id, collection]));
    const targets = new Map<string, Collection>();
    for (const item of refs) {
      const target = byId.get(item.linkedCollectionId as string);
      if (target && byId.get(item.collectionId)?.hubId === target.hubId)
        targets.set(target.id, target);
    }
    const access = await this.resolveMany([...targets.values()], viewer);
    const readable = new Map<string, Collection>();
    for (const item of refs) {
      const target = targets.get(item.linkedCollectionId as string);
      if (
        target &&
        byId.get(item.collectionId)?.hubId === target.hubId &&
        access.get(target.id)?.canRead
      )
        readable.set(item.id, target);
    }
    return readable;
  }

  /** Why the team holds this collection, on its own or with its whole hub; null when it doesn't. */
  async holdReason(collection: Collection): Promise<string | null> {
    // One statement: the collection's own hold first, else its hub's.
    const [row] = await this.prisma.$queryRaw<{ reason: string }[]>`
      SELECT reason FROM (
        SELECT reason, 0 AS rank FROM collection_holds WHERE collection_id = ${collection.id}::uuid AND active
        UNION ALL
        SELECT reason, 1 FROM hub_holds WHERE hub_id = ${collection.hubId}::uuid AND active
      ) holds ORDER BY rank LIMIT 1`;
    return row?.reason ?? null;
  }

  async requireUnrestricted(collection: Collection): Promise<void> {
    if (await this.holdReason(collection)) throw appError("collection_held");
  }

  async requireRead(
    collection: Collection,
    viewer: AuthUser | null,
    linkKey?: string,
  ): Promise<CollectionAccess> {
    const access = await this.resolve(collection, viewer, linkKey);
    if (!access.canRead) {
      // Prefer 404 over 403 for resources the caller cannot know exist.
      throw new NotFoundException("Collection not found");
    }
    return access;
  }

  async requireWriteContent(collection: Collection, user: AuthUser): Promise<CollectionAccess> {
    const access = await this.resolve(collection, user);
    if (!access.canWriteContent) {
      if (access.keeps && access.readOnly) throw appError("collection_read_only");
      throw new ForbiddenException("Forbidden");
    }
    return access;
  }

  async requireManage(collection: Collection, user: AuthUser): Promise<CollectionAccess> {
    const access = await this.resolve(collection, user);
    if (!access.canManage) {
      throw new ForbiddenException("Forbidden");
    }
    return access;
  }

  async requireDelete(collection: Collection, user: AuthUser): Promise<CollectionAccess> {
    const access = await this.resolve(collection, user);
    if (!access.canDelete) throw new ForbiddenException("Forbidden");
    return access;
  }
}
