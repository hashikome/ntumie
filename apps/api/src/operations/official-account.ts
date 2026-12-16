import { Injectable, OnModuleInit } from "@nestjs/common";
import { publicOrigins } from "@ntumie/config/public-origins";
import { emitEvent } from "../common/observability/telemetry";
import { PrismaService } from "../database/prisma.service";
import { itemTags } from "../modules/resources/item-tags";
import { usernameOwner } from "../modules/users/username";
import { prepareAdminInvitation } from "./invitations";
import { officialAccount, officialGuides, officialIds } from "./official-guides";

export type OfficialOutcome = "created" | "present" | "conflict";

// The ntumie. account, its @ntumie hub and the five guides, created in one transaction when the
// account's fixed ID is missing; present, nothing is touched (the admin edits them live). A name
// someone else already holds is reported and skipped, never taken over. The account has no way in
// until its admin invitation is accepted.
export async function ensureOfficialAccount(
  prisma: PrismaService,
  webOrigin: string,
): Promise<OfficialOutcome> {
  if (await prisma.user.findUnique({ where: { id: officialIds.user }, select: { id: true } }))
    return "present";
  // Usernames compare without hyphens (users_username_identity_key): "ntu-mie" holds it too.
  const taken =
    (await usernameOwner(prisma, officialAccount.username)) ??
    (await prisma.user.findUnique({
      where: { email: officialAccount.email },
      select: { id: true },
    }));
  // A handle stays reserved after its hub is gone (hub_handle_reservations), even an earlier
  // official hub's: deleted on purpose, it isn't brought back.
  const handle = await prisma.hubHandleReservation.findUnique({
    where: { handle: officialAccount.handle },
    select: { id: true },
  });
  if (taken || handle) return "conflict";
  return prisma.$transaction(
    async (tx) => {
      // One replica at a time; the one that waited finds it made.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('official-account'))`;
      if (await tx.user.findUnique({ where: { id: officialIds.user }, select: { id: true } }))
        return "present";
      await tx.user.create({
        data: {
          id: officialIds.user,
          name: officialAccount.name,
          username: officialAccount.username,
          email: officialAccount.email,
          emailVerified: true,
        },
      });
      await tx.hub.create({
        data: {
          id: officialIds.hub,
          ownerUserId: officialIds.user,
          handle: officialAccount.handle,
          name: officialAccount.hubName,
          description: officialAccount.hubDescription,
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
            creatorUserId: officialIds.user,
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
              addedByUserId: officialIds.user,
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
                addedByUserId: officialIds.user,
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
export class OfficialAccountStartup implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}
  async onModuleInit() {
    // Test databases start empty; the journeys that need the guides create them.
    if (process.env.NODE_ENV === "test") return;
    try {
      const outcome = await ensureOfficialAccount(
        this.prisma,
        publicOrigins(process.env).webOrigin,
      );
      emitEvent("official_account.ensured", { outcome }, outcome === "conflict" ? "warn" : "info");
      // The account is Ntumie's admin; its invitation sets up how it signs in, once, and again only
      // if that one lapsed unaccepted.
      if (outcome !== "conflict") await prepareAdminInvitation(this.prisma, officialAccount.email);
    } catch {
      emitEvent("official_account.failed", {}, "warn");
    }
  }
}
