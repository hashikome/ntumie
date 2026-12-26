import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { AuditLogEntry, HubAccess, HubComments } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { joinTeam } from "./fixtures/operator";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

// Manage across the hub: Access (everyone with access to the hub's collections, by
// person, and its link-only collections), Comments (every discussion on its collections) and the
// Audit log by role. Each is scoped by the hub it names and the person's role in it.
describe("Manage across the hub: Access, Comments and the Audit log (e2e)", () => {
  let app: INestApplication, prisma: PrismaService;
  type Person = { id: string; email: string; token: string };
  const server = () => app.getHttpServer();
  const person = async (name: string, hub = false): Promise<Person> => {
    const email = `${name}-${randomUUID()}@example.com`;
    const r = await (hub ? signInHubOwner : signIn)(server(), { email, name }, { plan: "premium" });
    // A generated username is two words from a list ("garden" among them), so a search would match
    // it by chance: each person gets one no search here reads.
    await prisma.user.update({
      where: { id: r.id },
      data: { username: `u${randomUUID().replaceAll("-", "").slice(0, 16)}` },
    });
    return { id: r.id, email, token: r.token as string };
  };
  const get = (who: Person, path: string) =>
    request(server()).get(path).set(withSession(who.token));
  const post = (who: Person, path: string, body: object = {}) =>
    request(server()).post(path).set(withSession(who.token)).send(body);
  const hubOf = (owner: Person) =>
    prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.id } });
  const member = (hubId: string, who: Person, role: "manager" | "editor") =>
    prisma.hubMember.create({ data: { hubId, userId: who.id, role } });
  const collection = (hubId: string, title: string, visibility = "private") =>
    prisma.collection.create({ data: { hubId, title, visibility, linkNonce: "n".repeat(32) } });

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });

  it("lists access across the hub by person, for those who run it only", async () => {
    const amina = await person("amina", true);
    const hub = await hubOf(amina);
    const manager = await person("manager");
    const editor = await person("editor");
    const reader = await person("reader");
    const stranger = await person("stranger", true);
    await member(hub.id, manager, "manager");
    await member(hub.id, editor, "editor");
    const garden = await collection(hub.id, "Garden");
    const compost = await collection(hub.id, "Compost", "link");
    for (const id of [garden.id, compost.id])
      await post(amina, `/api/v1/collections/${id}/shares`, {
        emails: [reader.email],
        role: id === garden.id ? "contributor" : "viewer",
      }).expect(201);
    // An address with no account is invited; an editor's own direct share stays unlisted.
    const invited = `invited-${randomUUID()}@example.com`;
    await post(amina, `/api/v1/collections/${garden.id}/shares`, { emails: [invited] }).expect(201);
    await prisma.collectionShare.create({
      data: { collectionId: garden.id, userId: editor.id, role: "viewer" },
    });
    // Another hub's sharing stays out.
    const elsewhere = await collection((await hubOf(stranger)).id, "Someone else's");
    await prisma.collectionShare.create({
      data: { collectionId: elsewhere.id, userId: reader.id, role: "viewer" },
    });

    const path = `/api/v1/hubs/${hub.id}/manage/access`;
    for (const who of [editor, reader, stranger]) {
      const refused = await get(who, path).expect(403);
      expect(refused.body.data).toBeUndefined();
    }
    const access = (await get(manager, path).expect(200)).body.data as HubAccess;
    expect((await get(amina, path).expect(200)).body.data).toEqual(access);
    expect(access.collection).toBeNull();
    expect(access.collections.map((c) => c.title)).toEqual(["Compost", "Garden"]);
    expect(
      access.people.map((p) => [
        p.key,
        p.hubRole,
        p.grants.map((g) => [g.title, g.role, Boolean(g.invitationId)]),
      ]),
    ).toEqual([
      [
        reader.id,
        null,
        [
          ["Compost", "viewer", false],
          ["Garden", "contributor", false],
        ],
      ],
      [invited, null, [["Garden", "viewer", true]]],
      [
        manager.id,
        "manager",
        [
          ["Compost", null, false],
          ["Garden", null, false],
        ],
      ],
      [
        editor.id,
        "editor",
        [
          ["Compost", null, false],
          ["Garden", null, false],
        ],
      ],
    ]);
    expect(access.people.some((p) => p.key === amina.id)).toBe(false);
    expect(access.people[1]).toMatchObject({ userId: null, username: null, name: invited });
    expect(access.links).toHaveLength(1);
    expect(access.links[0]).toMatchObject({ id: compost.id, title: "Compost", version: 1 });
    // The link it shows opens the collection.
    await get(stranger, `/api/v1/collections/${compost.id}`)
      .set("x-link-key", access.links[0].linkKey)
      .expect(200);

    // Filtered to one collection: only its people and link.
    const one = (await get(amina, `${path}?collectionId=${garden.id}`).expect(200)).body
      .data as HubAccess;
    expect(one.collection).toEqual({ id: garden.id, title: "Garden" });
    expect(one.collections).toHaveLength(2);
    expect(one.people.map((p) => [p.key, p.grants.map((g) => g.title)])).toEqual([
      [reader.id, ["Garden"]],
      [invited, ["Garden"]],
      [manager.id, ["Garden"]],
      [editor.id, ["Garden"]],
    ]);
    expect(one.links).toEqual([]);
    // Another hub's collection is missing, title and all.
    const foreign = await get(amina, `${path}?collectionId=${elsewhere.id}`).expect(404);
    expect(JSON.stringify(foreign.body)).not.toContain("Someone else's");
    // Someone else's hub is refused, whatever its collections.
    await get(amina, `/api/v1/hubs/${(await hubOf(stranger)).id}/manage/access`).expect(403);
    await request(server()).get(path).expect(401);
  });

  it("lists the hub's discussions with segments, hides and shows, a page at a time", async () => {
    const amina = await person("amina", true);
    const hub = await hubOf(amina);
    const manager = await person("manager");
    const editor = await person("editor");
    const reader = await person("reader");
    await member(hub.id, manager, "manager");
    await member(hub.id, editor, "editor");
    const garden = await collection(hub.id, "Garden", "public");
    const compost = await collection(hub.id, "Compost", "public");
    const ask = (collectionId: string, body: string, state = "visible", at = 0) =>
      prisma.collectionComment.create({
        data: {
          collectionId,
          authorUserId: reader.id,
          body,
          state,
          createdAt: new Date(Date.now() - 60000 + at * 1000),
        },
      });
    const answered = await ask(garden.id, "Which soil first?", "visible", 1);
    await prisma.collectionComment.create({
      data: {
        collectionId: garden.id,
        authorUserId: amina.id,
        parentId: answered.id,
        body: "Loam.",
        accepted: true,
      },
    });
    await prisma.collectionComment.create({
      data: { collectionId: garden.id, parentId: answered.id, body: "Gone", state: "deleted" },
    });
    const waiting = await ask(compost.id, "Is compost enough?", "visible", 2);
    // Without a "?" it is a comment: it never waits for an answer.
    await ask(compost.id, "Lovely list.", "visible", 2.5);
    await ask(garden.id, "Spam", "hidden", 3);
    await ask(garden.id, "Deleted question", "deleted", 4);
    const newest = await ask(compost.id, "How wet?", "visible", 5);
    // Another hub's discussion stays out.
    const other = await person("other", true);
    await ask((await collection((await hubOf(other)).id, "Elsewhere", "public")).id, "Not here?");

    const path = `/api/v1/hubs/${hub.id}/manage/comments`;
    for (const who of [editor, reader, other]) await get(who, path).expect(403);
    const all = (await get(manager, path).expect(200)).body.data as HubComments;
    expect(all.counts).toEqual({ all: 5, waiting: 2, answered: 1, hidden: 1 });
    expect(all.comments.map((c) => [c.body, c.state, c.replies, c.collectionTitle])).toEqual([
      ["How wet?", "waiting", 0, "Compost"],
      ["Spam", "hidden", 0, "Garden"],
      ["Lovely list.", "comment", 0, "Compost"],
      ["Is compost enough?", "waiting", 0, "Compost"],
      ["Which soil first?", "answered", 1, "Garden"],
    ]);
    const list = async (query: string, who = amina) =>
      (await get(who, `${path}?${query}`).expect(200)).body as {
        data: HubComments;
        meta: { nextCursor: string | null };
      };
    expect((await list("state=waiting")).data.comments.map((c) => c.id)).toEqual([
      newest.id,
      waiting.id,
    ]);
    expect((await list("state=answered")).data.comments.map((c) => c.id)).toEqual([answered.id]);
    expect((await list("state=hidden")).data.comments.map((c) => c.body)).toEqual(["Spam"]);
    // The collection select narrows the rows; the counts stay the hub's.
    const garden1 = await list(`collectionId=${garden.id}`);
    expect(garden1.data.comments.map((c) => c.body)).toEqual(["Spam", "Which soil first?"]);
    expect(garden1.data.counts).toEqual(all.counts);
    await get(amina, `${path}?collectionId=${randomUUID()}`).expect(404);
    await get(amina, `${path}?state=deleted`).expect(400);
    // The search reads the comment, its collection's title and its author; matching counts the rows.
    const wet = await list("q=wet");
    expect(wet.data.comments.map((c) => c.id)).toEqual([newest.id]);
    expect(wet.data.matching).toBe(1);
    expect(wet.data.counts).toEqual(all.counts);
    expect((await list("q=garden")).data.comments.map((c) => c.body)).toEqual([
      "Spam",
      "Which soil first?",
    ]);
    expect((await list("q=compost%20wet&state=waiting")).data.matching).toBe(1);
    expect((await list("q=nothing-like-this")).data.comments).toEqual([]);
    expect(all.matching).toBe(5);
    // A cursor made for one search is refused for another.
    const searched = await list("q=compost&limit=1");
    await get(
      amina,
      `${path}?q=garden&limit=1&cursor=${encodeURIComponent(searched.meta.nextCursor ?? "")}`,
    ).expect(400);

    // A page at a time; the cursor holds to its hub and filters.
    const first = await list("limit=4");
    expect(first.data.comments).toHaveLength(4);
    const cursor = encodeURIComponent(first.meta.nextCursor ?? "");
    const second = await list(`limit=4&cursor=${cursor}`);
    expect(second.data.comments.map((c) => c.id)).toEqual([answered.id]);
    expect(second.meta.nextCursor).toBeNull();
    await get(amina, `${path}?limit=4&state=waiting&cursor=${cursor}`).expect(400);
    await get(
      other,
      `/api/v1/hubs/${(await hubOf(other)).id}/manage/comments?cursor=${cursor}`,
    ).expect(400);

    // Hide and Show go through the discussion's own moderation, for the owner and managers.
    await post(manager, `/api/v1/comments/${newest.id}/hide`).expect(200);
    expect((await list("")).data.counts).toEqual({ all: 5, waiting: 1, answered: 1, hidden: 2 });
    await post(amina, `/api/v1/comments/${newest.id}/show`).expect(200);
    expect((await list("state=waiting")).data.comments[0].id).toBe(newest.id);
    await post(reader, `/api/v1/comments/${newest.id}/hide`).expect(403);
  });

  it("shows the hub's events by role: everyone's to those who run it, an editor their own", async () => {
    const amina = await person("amina", true);
    const hub = await hubOf(amina);
    const manager = await person("manager");
    const editor = await person("editor");
    await member(hub.id, manager, "manager");
    await member(hub.id, editor, "editor");
    const secret = await collection(hub.id, "Secret seed list");
    const event = (actor: Person, action: string, at: number, extra: object = {}) =>
      prisma.auditLog.create({
        data: {
          category: "content",
          hubId: hub.id,
          actorUserId: actor.id,
          collectionId: secret.id,
          action,
          createdAt: new Date(Date.now() - 60000 + at * 1000),
          ...extra,
        },
      });
    await event(amina, "collection.updated", 1);
    await event(manager, "item.link_added", 2);
    await event(editor, "item.section_added", 3);
    await event(editor, "hub.name_changed", 4, { collectionId: null });
    // Each person's sign-ins are their own.
    for (const who of [amina, manager, editor])
      await prisma.auditLog.create({
        data: {
          category: "authentication",
          actorUserId: who.id,
          targetUserId: who.id,
          action: "security.sign_in.email",
          outcome: "success",
        },
      });
    // Another hub's events, private title and all, never show.
    const other = await person("other", true);
    const otherHub = await hubOf(other);
    const hidden = await collection(otherHub.id, "Another hub's plans");
    await prisma.auditLog.create({
      data: {
        category: "content",
        hubId: otherHub.id,
        actorUserId: other.id,
        collectionId: hidden.id,
        action: "collection.updated",
      },
    });

    const log = async (who: Person, query = "") =>
      (await get(who, `/api/v1/manage/audit?limit=100${query}`).expect(200)).body
        .data as AuditLogEntry[];
    const actors = (rows: AuditLogEntry[]) =>
      new Set(rows.filter((e) => e.kind !== "signin").map((e) => e.actorUserId));
    for (const who of [amina, manager]) {
      const rows = await log(who);
      expect(actors(rows)).toEqual(new Set([amina.id, manager.id, editor.id]));
      expect(rows.every((e) => e.hubId === hub.id || e.hubId === null)).toBe(true);
      // Sign-ins: theirs only.
      const signIns = rows.filter((e) => e.kind === "signin");
      expect(signIns.length).toBeGreaterThan(0);
      expect(signIns.every((e) => e.actorUserId === who.id)).toBe(true);
      const link = rows.find((e) => e.action === "item.link_added");
      expect(link).toMatchObject({
        kind: "collections",
        collectionTitle: "Secret seed list",
        actorRole: "manager",
        actorUsername: expect.any(String),
      });
      expect(JSON.stringify(rows)).not.toContain("Another hub's plans");
    }
    const editors = await log(editor);
    expect(actors(editors)).toEqual(new Set([editor.id]));
    expect(editors.find((e) => e.action === "hub.name_changed")).toMatchObject({
      kind: "hub",
      actorRole: "editor",
    });

    // Kind and search: by the collection's title, only where the reader is in its hub.
    const hubKind = await log(amina, "&kind=hub");
    expect(hubKind.map((e) => e.action)).toEqual(["hub.name_changed"]);
    expect(new Set((await log(amina, "&kind=signin")).map((e) => e.actorUserId))).toEqual(
      new Set([amina.id]),
    );
    const found = await log(amina, `&q=${encodeURIComponent("secret seed")}`);
    expect(found.map((e) => e.action).sort()).toEqual([
      "collection.updated",
      "item.link_added",
      "item.section_added",
    ]);
    expect(await log(amina, `&q=${encodeURIComponent("another hub's plans")}`)).toEqual([]);
    await get(amina, "/api/v1/manage/audit?kind=everything").expect(400);

    // The first page names the kinds the reader's log holds, for its Kind filter.
    const kinds = async (who: Person) =>
      (await get(who, "/api/v1/manage/audit?limit=1").expect(200)).body.meta.auditKinds;
    expect(await kinds(amina)).toEqual(["signin", "collections", "hub"]);
    // An event's own address: the page starts at it, if the reader may see it.
    const middle = (await log(amina)).find((e) => e.action === "item.link_added");
    const from = (await get(amina, `/api/v1/manage/audit?limit=2&at=${middle?.id}`).expect(200))
      .body.data as AuditLogEntry[];
    expect(from.map((e) => e.action)).toEqual(["item.link_added", "collection.updated"]);
    const theirs = (await log(other)).find((e) => e.action === "collection.updated");
    const refused = (await get(amina, `/api/v1/manage/audit?at=${theirs?.id}`).expect(200)).body
      .data as AuditLogEntry[];
    expect(refused.some((e) => e.id === theirs?.id)).toBe(false);

    // The team reads its own events, never a hub's private titles, even by search.
    // The team's authority works through its browser session, not a bearer token.
    const signedIn = await signIn(server(), {
      email: `operator-${randomUUID()}@example.com`,
      name: "operator",
    });
    const operator = {
      id: signedIn.id as string,
      cookie: `session=${signedIn.token}`,
    };
    await joinTeam(prisma, operator.id, "moderator");
    const teamLog = async (query: string) =>
      (
        await request(server())
          .get(`/api/v1/manage/audit?limit=100${query}`)
          .set("Cookie", operator.cookie)
          .set("Origin", process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004")
          .expect(200)
      ).body.data as AuditLogEntry[];
    await prisma.auditLog.create({
      data: {
        category: "operation",
        actorUserId: operator.id,
        collectionId: secret.id,
        action: "collection.inspect",
        outcome: "success",
      },
    });
    const team = await teamLog("&kind=hold&action=collection.inspect");
    expect(team).toHaveLength(1);
    expect(team[0]).toMatchObject({ kind: "hold", collectionTitle: null, actorRole: null });
    expect(await teamLog(`&q=${encodeURIComponent("secret seed")}`)).toEqual([]);
  });
});
