import { Injectable, OnModuleInit } from "@nestjs/common";
import { publicOrigins } from "@ntumie/config/public-origins";
import { emitEvent } from "../common/observability/telemetry";
import { PrismaService } from "../database/prisma.service";
import { itemTags } from "../modules/resources/item-tags";
import { officialGuides, officialHub, officialIds } from "./official-guides";

export type OfficialOutcome = "created" | "present" | "conflict" | "no_admin";

/** The admin's account, if there is one: it owns the ntumie. hub. */
async function adminId(prisma: Pick<PrismaService, "teamMember">) {
  const row = await prisma.teamMember.findFirst({
    where: { role: "admin" },
    select: { userId: true },
  });
  return row?.userId ?? null;
}

// The ntumie. hub and its five guides, created in one transaction when the hub's fixed ID is
// missing, owned by the admin; present, nothing is touched (the admin edits them live). With no
// admin yet they wait for the first one; a handle someone else holds is reported and skipped,
// never taken over.
export async function ensureOfficialHub(
  prisma: PrismaService,
  webOrigin: string,
): Promise<OfficialOutcome> {
  if (await prisma.hub.findUnique({ where: { id: officialIds.hub }, select: { id: true } }))
    return "present";
  const owner = await adminId(prisma);
  if (!owner) return "no_admin";
  // A handle stays reserved after its hub is gone (hub_handle_reservations), even an earlier
  // official hub's: deleted on purpose, it isn't brought back.
  const taken =
    (await prisma.hub.findUnique({
      where: { handle: officialHub.handle },
      select: { id: true },
    })) ??
    (await prisma.hubHandleReservation.findUnique({
      where: { handle: officialHub.handle },
      select: { id: true },
    }));
  if (taken) return "conflict";
  return prisma.$transaction(
    async (tx) => {
      // One replica at a time; the one that waited finds it made.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('official-hub'))`;
      if (await tx.hub.findUnique({ where: { id: officialIds.hub }, select: { id: true } }))
        return "present";
      await tx.hub.create({
        data: {
          id: officialIds.hub,
          ownerUserId: owner,
          handle: officialHub.handle,
          name: officialHub.name,
          description: officialHub.description,
        },
      });
      const help = (topic: string) => new URL(`/help/${topic}`, webOrigin).href;
      const links = officialGuides.flatMap((guide) =>
        guide.sections.flatMap((section) => section.links),
      );
      // Help's pages describe themselves: no lookup is needed for them.
      await tx.linkMetadata.createMany({
        data: [...new Map(links.map((l) => [help(l.topic), l])).entries()].map(([url, l]) => ({
          url,
          title: l.title,
          description: l.description,
          siteName: "Ntumie Help",
          state: "ready",
          fetchedAt: new Date(),
        })),
        skipDuplicates: true,
      });
      for (const guide of officialGuides) {
        await tx.collection.create({
          data: {
            id: guide.id,
            hubId: officialIds.hub,
            title: guide.title,
            description: guide.about,
            visibility: "public",
            // Published as it is made, so a later edit never announces it as new.
            publishedAt: new Date(),
            creatorUserId: owner,
          },
        });
        let position = 0;
        for (const section of guide.sections) {
          await tx.resource.create({
            data: {
              collectionId: guide.id,
              kind: "heading",
              titleOverride: section.title,
              sectionDescription: section.description,
              position: position++,
              addedByUserId: owner,
            },
          });
          for (const item of section.links)
            await tx.resource.create({
              data: {
                collectionId: guide.id,
                kind: "external_link",
                url: help(item.topic),
                titleOverride: item.title,
                note: item.note,
                tags: await itemTags(tx, item.tags),
                position: position++,
                addedByUserId: owner,
              },
            });
        }
      }
      return "created";
    },
    { maxWait: 60_000, timeout: 120_000 },
  );
}

@Injectable()
export class OfficialHubStartup implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}
  async onModuleInit() {
    // Test databases start empty; the journeys that need the guides create them.
    if (process.env.NODE_ENV === "test") return;
    try {
      const outcome = await ensureOfficialHub(this.prisma, publicOrigins(process.env).webOrigin);
      emitEvent(
        "official_hub.ensured",
        { outcome },
        outcome === "created" || outcome === "present" ? "info" : "warn",
      );
      // Every start with no admin says so; the first comes only from the server.
      if (!(await adminId(this.prisma))) emitEvent("admin.missing", { hint: noAdminHint }, "warn");
    } catch {
      emitEvent("official_hub.failed", {}, "warn");
    }
  }
}

/** What the startup log and the status say while there's no admin. */
export const noAdminHint = "no admin: run bootstrap-admin EMAIL";
