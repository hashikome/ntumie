import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { PrismaService } from "src/database/prisma.service";
import { Collection, Resource } from "src/generated/prisma/client";
import { appError } from "../../common/errors/app-exception";
import { recentlyVerifiedViewer } from "../../common/verified-viewer";
import { acceptsLinkKey } from "../collections/link-key";
import { availableCollections } from "./availability";
import { readOnlyCollection } from "./plan";

export interface CollectionAccess {
  canRead: boolean;
  canWriteContent: boolean; // resources, tags (owner or direct contributor), unless read-only
  keeps: boolean; // owner or direct contributor, read-only or not (moderation, export)
  readOnly: boolean; // private on its owner's free plan: no content changes, no new people
  canManage: boolean; // imports, read setting, share, delete, settings (owner only)
  viaLinkKey: boolean; // access came only from a presented link key (not added, not public)
  isOwner: boolean; // the viewer owns the hub holding this collection
}

const NO_ACCESS: CollectionAccess = {
  canRead: false,
  canWriteContent: false,
  keeps: false,
  readOnly: false,
  canManage: false,
  viaLinkKey: false,
  isOwner: false,
};

// Collection access is independent: owner, direct share, a link-only collection's key, public.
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
  // ownership, hold and share state; link keys never enter batch resolution.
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
          availableCollections(viewer?.userId),
        ],
      },
    });
    if (!available.length) return result;
    // Each hub's owner and their plan, in one query (a private collection on the free plan is
    // read-only).
    const hubIds = [...new Set(available.map((collection) => collection.hubId))];
    const hubs = viewer
      ? await this.prisma.$queryRaw<{ id: string; owner_user_id: string; plan: string }[]>`
          SELECT h.id, h.owner_user_id, u.plan FROM hubs h JOIN users u ON u.id = h.owner_user_id
          WHERE h.id = ANY(${hubIds}::uuid[])`
      : [];
    const owned = new Set(
      hubs.filter((hub) => hub.owner_user_id === viewer?.userId).map((hub) => hub.id),
    );
    const plans = new Map(hubs.map((hub) => [hub.id, hub.plan]));
    const sharedIds = available
      .filter((collection) => !owned.has(collection.hubId))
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
      if (owned.has(collection.hubId)) {
        result.set(collection.id, {
          canRead: true,
          canWriteContent: !readOnly,
          keeps: true,
          readOnly,
          canManage: true,
          viaLinkKey: false,
          isOwner: true,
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
          viaLinkKey: !share && !isPublic && keyed,
          isOwner: false,
        });
    }
    return result;
  }

  // References authorize their own destination and require current same-hub
  // ownership. Return only readable targets, keyed by the referring resource.
  async readableReferences(
    items: Resource[],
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

  async holdReason(collection: Collection): Promise<string | null> {
    const hold = await this.prisma.collectionHold.findUnique({
      where: { collectionId: collection.id },
    });
    return hold?.active ? hold.reason : null;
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
}
