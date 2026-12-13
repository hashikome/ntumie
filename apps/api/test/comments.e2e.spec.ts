import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { CommentThreads, CommentView } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { signInWithCode } from "./fixtures/sign-in";

describe("collection comments", () => {
  let app: INestApplication, prisma: PrismaService;
  type Person = { id: string; email: string; token: string };
  let owner: Person, editor: Person, reader: Person, stranger: Person;
  const server = () => app.getHttpServer();
  const auth = (r: request.Test, who?: Person) =>
    who ? r.set("Authorization", `Bearer ${who.token}`) : r;
  const threads = async (id: string, who?: Person, token?: string, status = 200) =>
    (
      await auth(
        request(server()).get(`/api/v1/collections/${id}/comments${token ? `?k=${token}` : ""}`),
        who,
      ).expect(status)
    ).body.data as CommentThreads;
  const post = (id: string, who: Person, body: object, token?: string) =>
    auth(
      request(server()).post(`/api/v1/collections/${id}/comments${token ? `?k=${token}` : ""}`),
      who,
    ).send(body);
  const act = (comment: string, action: string, who: Person) =>
    auth(request(server()).post(`/api/v1/comments/${comment}/${action}`), who);
  const collection = async (isPublic: boolean) =>
    (
      await auth(request(server()).post("/api/v1/collections"), owner)
        .send({ title: "Talk", visibility: isPublic ? "public" : "private" })
        .expect(201)
    ).body.data.id as string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const person = async (name: string): Promise<Person> => {
      const email = `${name}-${randomUUID()}@example.com`;
      const r = await signInWithCode(server(), { email, name });
      return { id: r.body.user.id, email, token: r.headers["set-auth-token"] as string };
    };
    owner = await person("owner");
    editor = await person("editor");
    reader = await person("reader");
    stranger = await person("stranger");
  });
  beforeAll(async () => {
    await prisma.requestBudget.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it("lets signed-in readers discuss a public collection; anyone can reply; contributors are labelled and mark answers", async () => {
    const id = await collection(true);
    await auth(request(server()).post(`/api/v1/collections/${id}/shares`), owner)
      .send({ emails: [editor.email], role: "contributor" })
      .expect(201);

    const anonymous = await threads(id);
    expect(anonymous).toMatchObject({ comments: [], enabled: true, canComment: false });
    await request(server())
      .post(`/api/v1/collections/${id}/comments`)
      .send({ body: "hi" })
      .expect(401);

    const question = (await post(id, reader, { body: "  Which link first?  " }).expect(201)).body
      .data as CommentView;
    expect(question.body).toBe("Which link first?");
    expect(question.author?.role).toBeNull();
    const helper = (
      await post(id, stranger, { body: "Start with the tutorial.", parentId: question.id }).expect(
        201,
      )
    ).body.data as CommentView;
    const answer = (
      await post(id, owner, { body: "The tutorial, then the book.", parentId: question.id }).expect(
        201,
      )
    ).body.data as CommentView;
    expect(answer.author?.role).toBe("owner");
    // The owner's name links to their hub while it is public.
    expect(answer.author?.hubId).toEqual(expect.any(String));
    const editorReply = (
      await post(id, editor, { body: "Agreed.", parentId: question.id }).expect(201)
    ).body.data as CommentView;
    expect(editorReply.author?.role).toBe("contributor");

    // Replies are one level deep.
    await post(id, reader, { body: "nested", parentId: helper.id }).expect(400);

    // The question's author marks its answer, as do owners and editors; nobody else. One per
    // question, shown first.
    expect((await threads(id, reader)).comments[0].canMarkAnswer).toBe(true);
    expect((await threads(id, stranger)).comments[0].canMarkAnswer).toBe(false);
    await act(helper.id, "accept", stranger).expect(403);
    await act(helper.id, "accept", reader).expect(200);
    await act(helper.id, "accept", editor).expect(200);
    await act(answer.id, "accept", owner).expect(200);
    const after = await threads(id, reader);
    const replies = after.comments[0].replies;
    expect(replies[0].id).toBe(answer.id);
    expect(replies.filter((r) => r.accepted).map((r) => r.id)).toEqual([answer.id]);
    await act(question.id, "accept", owner).expect(400);
  });

  it("lets the owner pin one question to the top; hiding or deleting it unpins it", async () => {
    const id = await collection(true);
    await auth(request(server()).post(`/api/v1/collections/${id}/shares`), owner)
      .send({ emails: [editor.email], role: "contributor" })
      .expect(201);
    const ask = async (who: Person, body: string) =>
      (await post(id, who, { body }).expect(201)).body.data as CommentView;
    const first = await ask(reader, "First question");
    const second = await ask(stranger, "Second question");
    const third = await ask(reader, "Third question");
    expect((await threads(id, owner)).canPin).toBe(true);
    expect((await threads(id, editor)).canPin).toBe(false);
    // Only the owner pins, and only a question.
    await act(first.id, "pin", editor).expect(403);
    await act(first.id, "pin", reader).expect(403);
    const reply = (await post(id, owner, { body: "A reply", parentId: second.id }).expect(201)).body
      .data as CommentView;
    await act(reply.id, "pin", owner).expect(400);
    // The pinned question comes first, once, for everyone; pinning another replaces it.
    await act(first.id, "pin", owner).expect(200);
    const order = async () => (await threads(id, stranger)).comments.map((c) => [c.id, c.pinned]);
    expect(await order()).toEqual([
      [first.id, true],
      [third.id, false],
      [second.id, false],
    ]);
    await act(second.id, "pin", owner).expect(200);
    expect((await order())[0]).toEqual([second.id, true]);
    expect((await order()).filter(([, pinned]) => pinned)).toHaveLength(1);
    // Hiding it unpins it; a hidden question can't be pinned.
    await act(second.id, "hide", editor).expect(200);
    expect((await threads(id, owner)).comments.some((c) => c.pinned)).toBe(false);
    await act(second.id, "pin", owner).expect(400);
    // Deleting it unpins it, and unpin takes it off the top.
    await act(third.id, "pin", owner).expect(200);
    await act(third.id, "unpin", owner).expect(200);
    expect((await threads(id, owner)).comments.some((c) => c.pinned)).toBe(false);
    await act(third.id, "pin", owner).expect(200);
    await auth(request(server()).delete(`/api/v1/comments/${third.id}`), reader).expect(200);
    expect((await threads(id, owner)).comments.some((c) => c.pinned)).toBe(false);
  });

  it("pages every question around the pin, keeps one pin under racing pins, and pins only an open discussion", async () => {
    const id = await collection(true);
    const ask = async (body: string) =>
      (await post(id, reader, { body }).expect(201)).body.data as CommentView;
    const oldest = await ask("Oldest");
    const middle = await ask("Middle");
    const newest = await ask("Newest");
    await act(oldest.id, "pin", owner).expect(200);
    // One to a page: the pin rides with the first page, and no question is skipped after it.
    const seen: string[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const res = await auth(
        request(server()).get(
          `/api/v1/collections/${id}/comments?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
        ),
        stranger,
      ).expect(200);
      seen.push(...(res.body.data as CommentThreads).comments.map((c) => c.id));
      cursor = res.body.meta?.nextCursor ?? null;
    }
    expect(seen).toEqual([oldest.id, newest.id, middle.id]);
    // Two pins at once: no error, and one question pinned.
    const both = await Promise.all([act(middle.id, "pin", owner), act(newest.id, "pin", owner)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await threads(id, owner)).comments.filter((c) => c.pinned)).toHaveLength(1);
    // With comments off, nothing is pinned.
    await prisma.collection.update({ where: { id }, data: { commentsEnabled: false } });
    await act(oldest.id, "pin", owner).expect(403);
  });

  it("follows the collection's own access: added people comment, link readers only read", async () => {
    const id = await collection(false);
    await threads(id, stranger, undefined, 404);
    await post(id, stranger, { body: "hello" }).expect(404);
    await auth(request(server()).post(`/api/v1/collections/${id}/shares`), owner)
      .send({ emails: [reader.email], role: "viewer" })
      .expect(201);
    await post(id, reader, { body: "From a direct share" }).expect(201);
    const current = await auth(request(server()).get(`/api/v1/collections/${id}`), owner);
    const link = await auth(request(server()).patch(`/api/v1/collections/${id}`), owner)
      .send({ visibility: "link", version: current.body.data.version })
      .expect(200);
    const token = link.body.data.linkKey as string;
    expect((await threads(id, undefined, token)).canComment).toBe(false);
    // A signed-in link reader who wasn't added reads the discussion but can't write in it.
    const linkReader = await threads(id, stranger, token);
    expect(linkReader.canComment).toBe(false);
    expect(linkReader.comments.map((c) => c.body)).toEqual(["From a direct share"]);
    const refused = await post(id, stranger, { body: "Via the shared link" }, token).expect(403);
    expect(refused.body.error.code).toBe("comment_needs_access");
    // Someone added still comments, key or no key.
    expect((await threads(id, reader, token)).canComment).toBe(true);
    await post(id, reader, { body: "Added and linked" }, token).expect(201);
    expect((await threads(id, owner)).comments.map((c) => c.body)).toEqual([
      "Added and linked",
      "From a direct share",
    ]);
  });

  it("lets authors edit and delete, moderators hide, and respects the comments switch", async () => {
    const id = await collection(true);
    const mine = (await post(id, reader, { body: "first draft" }).expect(201)).body
      .data as CommentView;
    await auth(request(server()).patch(`/api/v1/comments/${mine.id}`), stranger)
      .send({ body: "hijack", version: mine.version })
      .expect(403);
    await auth(request(server()).patch(`/api/v1/comments/${mine.id}`), reader)
      .send({ body: "edited", version: mine.version + 5 })
      .expect(409);
    const edited = (
      await auth(request(server()).patch(`/api/v1/comments/${mine.id}`), reader)
        .send({ body: "edited", version: mine.version })
        .expect(200)
    ).body.data as CommentView;
    expect(edited.editedAt).not.toBeNull();

    await act(mine.id, "hide", stranger).expect(403);
    await act(mine.id, "hide", owner).expect(200);
    expect((await threads(id, stranger)).comments).toEqual([]);
    expect((await threads(id, owner)).comments[0]).toMatchObject({
      state: "hidden",
      body: "edited",
    });
    await act(mine.id, "show", owner).expect(200);

    // A question with replies leaves a placeholder; one without disappears.
    await post(id, stranger, { body: "a reply", parentId: mine.id }).expect(201);
    await auth(request(server()).delete(`/api/v1/comments/${mine.id}`), reader).expect(200);
    const kept = (await threads(id, stranger)).comments[0];
    expect(kept).toMatchObject({ state: "deleted", body: null });
    expect(kept.replies.map((r) => r.body)).toEqual(["a reply"]);
    const solo = (await post(id, reader, { body: "solo" }).expect(201)).body.data as CommentView;
    await auth(request(server()).delete(`/api/v1/comments/${solo.id}`), reader).expect(200);
    expect(await prisma.collectionComment.findUnique({ where: { id: solo.id } })).toBeNull();

    const current = (
      await auth(request(server()).get(`/api/v1/collections/${id}`), owner).expect(200)
    ).body.data;
    await auth(request(server()).patch(`/api/v1/collections/${id}`), owner)
      .send({ commentsEnabled: false, version: current.version })
      .expect(200);
    expect(await threads(id, reader)).toMatchObject({ enabled: false, canComment: false });
    const off = await post(id, reader, { body: "still?" }).expect(403);
    expect(off.body.error.code).toBe("comments_disabled");
  });
  it("pages replies per thread, pins late answers, and keeps hidden/deleted replies out of reader pages", async () => {
    const id = await collection(true);
    const first = await prisma.collectionComment.create({
      data: { collectionId: id, authorUserId: owner.id, body: "Busy question" },
    });
    const second = await prisma.collectionComment.create({
      data: { collectionId: id, authorUserId: owner.id, body: "Quiet question" },
    });
    const base = Date.now() - 1000000;
    await prisma.collectionComment.createMany({
      data: Array.from({ length: 205 }, (_, n) => ({
        collectionId: id,
        parentId: first.id,
        authorUserId: owner.id,
        body: `Reply ${n}`,
        createdAt: new Date(base + n * 1000),
        accepted: n === 204,
        state: n === 50 ? "hidden" : n === 60 ? "deleted" : "visible",
      })),
    });
    const only = await prisma.collectionComment.create({
      data: { collectionId: id, parentId: second.id, authorUserId: owner.id, body: "Only reply" },
    });
    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query = cursor ? `?replyTo=${first.id}&replyCursor=${encodeURIComponent(cursor)}` : "";
      const response = await request(server())
        .get(`/api/v1/collections/${id}/comments${query}`)
        .expect(200);
      const data = response.body.data as CommentThreads;
      expect(data.comments.find((c) => c.id === second.id)?.replies.map((c) => c.id)).toEqual([
        only.id,
      ]);
      const question = data.comments.find((c) => c.id === first.id);
      if (!question) throw new Error("Missing question");
      expect(question.replies.length).toBeLessThanOrEqual(100);
      expect(question.replies[0]).toMatchObject({ accepted: true, body: "Reply 204" });
      for (const reply of question.replies) {
        expect(reply.state).toBe("visible");
        if (!reply.accepted) expect(seen.has(reply.id)).toBe(false);
        seen.add(reply.id);
      }
      cursor = question.repliesNextCursor;
      pages++;
      expect(pages).toBeLessThan(5);
    } while (cursor);
    expect(seen.size).toBe(203);
    expect(pages).toBe(3);
    const initial = await threads(id);
    const continuation = initial.comments.find((c) => c.id === first.id)?.repliesNextCursor;
    if (!continuation) throw new Error("Missing continuation");
    await request(server())
      .get(
        `/api/v1/collections/${id}/comments?replyTo=${second.id}&replyCursor=${encodeURIComponent(continuation)}`,
      )
      .expect(400);
    await prisma.collection.update({ where: { id }, data: { visibility: "private" } });
    await request(server())
      .get(
        `/api/v1/collections/${id}/comments?replyTo=${first.id}&replyCursor=${encodeURIComponent(continuation)}`,
      )
      .expect(404);
  });
});
