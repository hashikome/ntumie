import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { CaptureDestination, CaptureResult } from "@ntumie/types";
import { isUUID } from "class-validator";
import { ResourceKind } from "../../common/enums/resource-kind.enum";
import { appError } from "../../common/errors/app-exception";
import { AuthUser } from "../../common/interfaces/auth-user.interface";
import { normalizeTags } from "../../common/utils/tags.util";
import { canonicalizeUrl, savableLinkUrl } from "../../common/utils/url.util";
import { wireToken } from "../../common/utils/wire-token";
import { PrismaService } from "../../database/prisma.service";
import { availableCollections } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { inHubOf } from "../hubs/current-hub";
import { ensurePersonalHub } from "../hubs/hub-onboarding";
import { hubOwnerPlan, rememberedVisibility, unlockedCollections } from "../hubs/plan";
import { ResourcesService } from "../resources/resources.service";
import { CollectionsService } from "./collections.service";
import { CaptureDto } from "./dto/capture.dto";
import { visibilities } from "./dto/visibility";

@Injectable()
export class CaptureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
    private readonly collections: CollectionsService,
    private readonly resources: ResourcesService,
  ) {}

  // Runs inside the request's authority transaction (AuthorityInterceptor).
  async save(user: AuthUser, dto: CaptureDto): Promise<CaptureResult> {
    // Validate and canonicalise the link. Titles are never input: they are
    // resolved from the page after saving.
    const parsed = new URL(dto.link.url);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.href.length > 2048
    )
      throw appError("bad_request");
    const link = {
      url: canonicalizeUrl(parsed.href),
      tags: normalizeTags(dto.link.tags),
      ...(dto.link.note?.trim() ? { note: dto.link.note.trim() } : {}),
    };
    if (!["first", "new"].includes(dto.destination) && !isUUID(dto.destination))
      throw appError("bad_request");
    const name = dto.collectionTitle?.trim() || null;
    const newSection = dto.newSectionTitle?.trim() || null;
    if (newSection && dto.sectionId) throw appError("bad_request");
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          link,
          dto.destination,
          dto.sectionId ?? null,
          name,
          newSection,
          ...(!isUUID(dto.destination) && dto.visibility && dto.visibility !== "public"
            ? [dto.visibility]
            : []),
        ]),
      )
      .digest("hex");
    const receipt = await this.prisma.captureReceipt.findUnique({
      where: { userId_operationId: { userId: user.userId, operationId: dto.operationId } },
    });
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) throw appError("conflict");
      const collection = await this.prisma.collection.findFirst({
        where: { id: receipt.collectionId },
      });
      if (!collection) throw appError("not_found");
      await this.policy.requireRead(collection, user);
      await this.policy.requireWriteContent(collection, user);
      const [resourceId] = receipt.resourceIds;
      const saved =
        resourceId &&
        (await this.prisma.resource.count({
          where: { collectionId: collection.id, id: resourceId },
        }));
      if (!saved) throw appError("not_found");
      return {
        collectionId: collection.id,
        resourceId,
        ...(receipt.alreadySaved ? { alreadySaved: true } : {}),
      };
    }
    // Completed operations replay their immutable saved IDs even if an old URL
    // shape has since been retired. Only new saves validate current address rules.
    savableLinkUrl(link.url);
    const hub = isUUID(dto.destination) ? null : await ensurePersonalHub(this.prisma, user.userId);
    let id = isUUID(dto.destination) ? dto.destination : null;
    if (dto.destination === "first" && hub) {
      if (hub.firstCaptureCollectionId) {
        const first = await this.prisma.collection.findFirst({
          where: {
            id: hub.firstCaptureCollectionId,
            hubId: hub.id,
            visibility: dto.visibility ?? "public",
            shares: { none: {} },
          },
        });
        if (!first || first.createdAt.getTime() < dto.startedAt)
          throw appError("capture_destination_required");
        id = first.id;
      } else if (await this.prisma.collection.count({ where: { hubId: hub.id } }))
        throw appError("capture_destination_required");
    }
    if (!id) {
      if (!hub) throw appError("bad_request");
      // An explicit choice is remembered for the next new collection; without
      // one, the last remembered choice applies, else Public (remembered private too
      // when the hub's owner is on the free plan: it's premium).
      const remembered = await this.prisma.user.findUnique({
        where: { id: user.userId },
        select: { newCollectionVisibility: true },
      });
      const visibility =
        dto.visibility ??
        wireToken(
          rememberedVisibility(
            remembered?.newCollectionVisibility,
            await hubOwnerPlan(this.prisma, hub.id),
          ),
          visibilities,
        );
      const collection = await this.collections.create(user, {
        title: name ?? (await this.defaultTitle(hub.id)),
        visibility,
      });
      if (dto.visibility !== undefined && dto.visibility !== remembered?.newCollectionVisibility)
        await this.prisma.user.update({
          where: { id: user.userId },
          data: { newCollectionVisibility: dto.visibility },
        });
      id = collection.id;
      if (dto.destination === "first" && hub)
        await this.prisma.hub.update({
          where: { id: hub.id },
          data: { firstCaptureCollectionId: id },
        });
    }
    const collection = await this.prisma.collection.findUnique({ where: { id } });
    if (!collection) throw appError("not_found");
    await this.policy.requireRead(collection, user);
    await this.policy.requireWriteContent(collection, user);
    // A section must be one of this collection's own headings.
    const headings = await this.prisma.resource.findMany({
      where: { collectionId: id, kind: ResourceKind.HEADING },
      orderBy: { position: "asc" },
      select: { id: true, position: true },
    });
    const sectionAt = headings.findIndex((heading) => heading.id === dto.sectionId);
    if (dto.sectionId && sectionAt < 0) throw appError("capture_section_missing");
    // A link already in the collection is kept as it is, not duplicated or moved.
    const linkedCollectionId = await this.resources.referenceTarget(collection, user, link.url);
    const existing = await this.prisma.resource.findFirst({
      where: {
        collectionId: id,
        OR: [{ url: link.url }, ...(linkedCollectionId ? [{ linkedCollectionId }] : [])],
      },
      select: { id: true },
    });
    let resourceId = existing?.id;
    if (!resourceId && newSection) {
      // A new section goes after the last one, holding the link.
      const end = await this.endOf(id);
      const heading = await this.prisma.resource.create({
        data: {
          collectionId: id,
          kind: ResourceKind.HEADING,
          titleOverride: newSection,
          position: end,
          addedByUserId: user.userId,
        },
      });
      await this.resources.record(collection, user, "item.section_added", heading.id);
      const saved = await this.resources.insertLink(
        collection,
        user,
        link.url,
        linkedCollectionId,
        link.tags,
        end + 1,
        link.note,
      );
      resourceId = saved.id;
    } else if (!resourceId) {
      // It lands at the end of its section, in the place of the heading that
      // follows; without a section, among the links before the first one.
      const next = headings[sectionAt + 1];
      const position = next
        ? await this.resources.openSlot(id, next.position)
        : await this.endOf(id);
      const saved = await this.resources.insertLink(
        collection,
        user,
        link.url,
        linkedCollectionId,
        link.tags,
        position,
        link.note,
      );
      resourceId = saved.id;
    }
    await this.prisma.captureReceipt.create({
      data: {
        userId: user.userId,
        operationId: dto.operationId,
        collectionId: id,
        fingerprint,
        resourceIds: [resourceId],
        alreadySaved: Boolean(existing),
      },
    });
    return { collectionId: id, resourceId, ...(existing ? { alreadySaved: true } : {}) };
  }

  /**
   * Where a link can be saved: every collection the person may write (those in their hubs, and those
   * shared with them as a contributor; none in a hub being deleted), most recently updated first, with `here` first of all. Each says how many
   * links it holds, whether the person's last save went there, and where in it they last saved.
   */
  async destinations(user: AuthUser, here?: string): Promise<CaptureDestination[]> {
    const rows = await this.prisma.collection.findMany({
      where: {
        AND: [
          await availableCollections(this.prisma, user.userId),
          // A read-only collection takes no new links.
          unlockedCollections,
          { hub: { deletedAt: null } },
          {
            OR: [
              { hub: inHubOf(user.userId) },
              { shares: { some: { userId: user.userId, role: "contributor" } } },
            ],
          },
        ],
      },
      select: { id: true, title: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
    const at = rows.findIndex((row) => row.id === here);
    if (at > 0) rows.unshift(...rows.splice(at, 1));
    const ids = rows.map((row) => row.id);
    const [items, receipts] = await Promise.all([
      this.prisma.resource.findMany({
        where: { collectionId: { in: ids } },
        select: { id: true, collectionId: true, kind: true, titleOverride: true, position: true },
        orderBy: { position: "asc" },
      }),
      // The newest save into each collection, newest first: the first is the last used.
      this.prisma.captureReceipt.findMany({
        where: { userId: user.userId, collectionId: { in: ids } },
        select: { collectionId: true, resourceIds: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        distinct: ["collectionId"],
      }),
    ]);
    const lastUsed = receipts[0]?.collectionId;
    return rows.map((row) => {
      const own = items.filter((item) => item.collectionId === row.id);
      const sections: CaptureDestination["sections"] = [];
      for (const item of own)
        if (item.kind === ResourceKind.HEADING)
          sections.push({ id: item.id, title: item.titleOverride ?? "", links: 0 });
        else if (sections.length) sections[sections.length - 1].links++;
      const saved = receipts.find((receipt) => receipt.collectionId === row.id);
      const link = saved && own.find((item) => item.id === saved.resourceIds[0]);
      const heading = link
        ? own
            .filter((item) => item.kind === ResourceKind.HEADING && item.position < link.position)
            .at(-1)
        : undefined;
      return {
        id: row.id,
        title: row.title,
        here: row.id === here,
        lastUsed: row.id === lastUsed,
        links: own.filter((item) => item.kind !== ResourceKind.HEADING).length,
        lastSection: link ? (heading?.id ?? "above") : null,
        sections,
      };
    });
  }

  // "Saved links, 7 Oct", then "Saved links, 7 Oct (2)" … so a default name
  // never repeats one already in the hub. Names people type may repeat.
  private async defaultTitle(hubId: string | null) {
    const base = `Saved links, ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date())}`;
    const taken = new Set(
      hubId
        ? (
            await this.prisma.collection.findMany({
              where: { hubId, title: { startsWith: base } },
              select: { title: true },
            })
          ).map((row) => row.title)
        : [],
    );
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`)) return `${base} (${n})`;
  }

  // The position after the collection's last line.
  private async endOf(collectionId: string) {
    const last = await this.prisma.resource.aggregate({
      where: { collectionId },
      _max: { position: true },
    });
    return (last._max.position ?? -1) + 1;
  }
}
