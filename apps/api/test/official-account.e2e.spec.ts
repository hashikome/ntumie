import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { ensureOfficialAccount } from "../src/operations/official-account";
import { officialGuides, officialIds } from "../src/operations/official-guides";
import { signInHubOwner } from "./fixtures/sign-in";

describe("the ntumie. account on deploy", () => {
  let app: INestApplication, prisma: PrismaService;
  const origin = "https://ntumie.link";
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.requestBudget.deleteMany();
    // Earlier files may boot the production stack, which creates it; start from none.
    // Items first: the tag triggers can't follow a cascade from the account.
    await prisma.resource.deleteMany({ where: { collection: { hubId: officialIds.hub } } });
    await prisma.collection.deleteMany({ where: { hubId: officialIds.hub } });
    await prisma.user.deleteMany({ where: { id: officialIds.user } });
    await prisma.hubHandleReservation.deleteMany({ where: { handle: "ntumie" } });
  });
  afterAll(async () => {
    await app.close();
  });

  it("skips when someone else holds the name, and creates nothing", async () => {
    const holder = await prisma.user.create({
      data: {
        name: "Holder",
        username: "ntumie",
        email: `holder-${crypto.randomUUID()}@example.com`,
      },
    });
    expect(await ensureOfficialAccount(prisma, origin)).toBe("conflict");
    expect(await prisma.user.count({ where: { id: officialIds.user } })).toBe(0);
    await prisma.user.delete({ where: { id: holder.id } });
    // Usernames compare without hyphens: "ntu-mie" holds it as well.
    const hyphenated = await prisma.user.create({
      data: {
        name: "Hyphen",
        username: "ntu-mie",
        email: `hyphen-${crypto.randomUUID()}@example.com`,
      },
    });
    expect(await ensureOfficialAccount(prisma, origin)).toBe("conflict");
    await prisma.user.delete({ where: { id: hyphenated.id } });
    // A handle reserved by a hub that's gone (even an earlier official one) isn't taken back.
    const reservation = await prisma.hubHandleReservation.create({
      data: { handle: "ntumie", hubId: crypto.randomUUID() },
    });
    expect(await ensureOfficialAccount(prisma, origin)).toBe("conflict");
    await prisma.hubHandleReservation.delete({ where: { id: reservation.id } });
  });

  it("creates the account, its hub and five guides once, however often it starts", async () => {
    const runs = await Promise.all([
      ensureOfficialAccount(prisma, origin),
      ensureOfficialAccount(prisma, origin),
    ]);
    expect(runs.sort()).toEqual(["created", "present"]);
    expect(await ensureOfficialAccount(prisma, origin)).toBe("present");
    expect(await prisma.user.count({ where: { username: "ntumie" } })).toBe(1);
    expect(await prisma.hub.count({ where: { handle: "ntumie" } })).toBe(1);
    const guides = await prisma.collection.findMany({
      where: { hubId: officialIds.hub },
      include: { resources: { orderBy: { position: "asc" } } },
      orderBy: { id: "asc" },
    });
    expect(guides.map((g) => g.title)).toEqual(officialGuides.map((g) => g.title));
    expect(guides.every((g) => g.visibility === "public")).toBe(true);
    const first = guides[0].resources;
    expect(first[0]).toMatchObject({ kind: "heading", titleOverride: "Your first collection" });
    expect(first[1]).toMatchObject({
      kind: "external_link",
      url: "https://ntumie.link/help/start",
      titleOverride: "Start a collection",
      note: "Start with the link you'd send a friend first.",
    });
    const meta = await prisma.linkMetadata.findUniqueOrThrow({
      where: { url: "https://ntumie.link/help/start" },
    });
    expect(meta).toMatchObject({ state: "ready", siteName: "Ntumie Help" });
  });

  it("keeps an edited guide as the admin left it", async () => {
    const [guide] = officialGuides;
    await prisma.collection.update({ where: { id: guide.id }, data: { title: "Start here" } });
    expect(await ensureOfficialAccount(prisma, origin)).toBe("present");
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: guide.id } })).title).toBe(
      "Start here",
    );
  });

  it("reserves ntumie for everyone else's username and hub handle", async () => {
    const r = await signInHubOwner(app.getHttpServer(), {
      email: `someone-${crypto.randomUUID()}@example.com`,
      name: "Someone",
    });
    const token = r.headers["set-auth-token"] as string;
    const { currentHubId } = (
      await request(app.getHttpServer())
        .get("/api/v1/session")
        .set("Authorization", `Bearer ${token}`)
        .expect(200)
    ).body.data;
    for (const [path, value] of [
      ["profile/username-availability?username=ntumie", "ntumie"],
      ["profile/username-availability?username=ntu-mie", "ntu-mie"],
      [`hubs/${currentHubId}/handle-availability?handle=ntumie`, "ntumie"],
    ]) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/${path}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(res.body.data.status, value).toBe("reserved");
    }
  });
});
