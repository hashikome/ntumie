import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { ImportRowView, ImportView } from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { ensurePersonalHub } from "../src/modules/hubs/hub-onboarding";
import { importJobService } from "../src/modules/imports/import-jobs";
import { expireImportDrafts } from "../src/modules/imports/import-maintenance";
import { IMPORT_ROWS } from "../src/modules/imports/import-parser";
import { IMPORT_BATCH, IMPORT_JOB_ATTEMPTS } from "../src/modules/imports/imports.service";
import { ResourcesService } from "../src/modules/resources/resources.service";
import { signIn, withSession } from "./fixtures/sign-in";

let app: INestApplication, db: PrismaService;
const api = () => request(app.getHttpServer());
const link = () => `https://fixture-links.dev/import-${randomUUID()}`;

type Person = { token: string; id: string; hubId: string };
async function person(plan: "premium" | "free" = "premium"): Promise<Person> {
  const result = await signIn(
    app.getHttpServer(),
    { email: `import-${randomUUID()}@example.com`, name: "Importer" },
    { plan },
  );
  const id = result.id as string;
  const hub = await db.$transaction((tx) => ensurePersonalHub(tx, id));
  return { token: result.token as string, id, hubId: hub.id };
}
async function collection(who: Person, title: string, sections: string[] = []) {
  const id = (
    await api()
      .post("/api/v1/collections")
      .set(withSession(who.token))
      .send({ title, visibility: "public" })
      .expect(201)
  ).body.data.id as string;
  for (const section of sections)
    await api()
      .post(`/api/v1/collections/${id}/resources/heading`)
      .set(withSession(who.token))
      .send({ title: section })
      .expect((r) => {
        if (r.status !== 201) throw new Error(`${r.status}: ${JSON.stringify(r.body)}`);
      });
  return id;
}
/** A bookmarks file: folders of links, each folder optionally holding section folders. */
type Folder = { name: string; about?: string; links?: string[]; sections?: Folder[] };
const folderHtml = (f: Folder): string =>
  `<DT><H3>${f.name}</H3>${f.about ? `<DD>${f.about}` : ""}<DL><p>${(f.links ?? [])
    .map((u, i) => `<DT><A HREF="${u}" TAGS="t${i}" NOTE="note ${i}">File title ${i}</A>`)
    .join("")}${(f.sections ?? []).map(folderHtml).join("")}</DL><p>`;
const bookmarks = (folders: Folder[]) =>
  `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>${folders.map(folderHtml).join("")}</DL><p>`;

async function start(who: Person, file: string, name = "bookmarks.html", status = 201) {
  return (
    await api()
      .post("/api/v1/imports")
      .set(withSession(who.token))
      .field("hubId", who.hubId)
      .attach("file", Buffer.from(file), name)
      .expect((r) => {
        if (r.status !== status) throw new Error(`${r.status}: ${JSON.stringify(r.body)}`);
      })
  ).body;
}
async function read(who: Person, id: string): Promise<ImportView> {
  return (await api().get(`/api/v1/imports/${id}`).set(withSession(who.token)).expect(200)).body
    .data;
}
async function rows(who: Person, id: string, status: string): Promise<ImportRowView[]> {
  return (
    await api()
      .get(`/api/v1/imports/${id}/rows?status=${status}&limit=100`)
      .set(withSession(who.token))
      .expect(200)
  ).body.data.rows;
}
async function change(who: Person, id: string, body: Record<string, unknown>, status = 201) {
  const { version } = await read(who, id);
  return (
    await api()
      .post(`/api/v1/imports/${id}/rows`)
      .set(withSession(who.token))
      .send({ version, ...body })
      .expect(status)
  ).body.data as ImportView;
}
async function step(who: Person, id: string, what: "review" | "commit" | "undo", status = 201) {
  const { version } = await read(who, id);
  return (
    await api()
      .post(`/api/v1/imports/${id}/${what}`)
      .set(withSession(who.token))
      .send({ version })
      .expect(status)
  ).body;
}
/** Every page looked up, as the lookup worker leaves them; those in `fail` couldn't be reached. */
async function lookUp(fail: string[] = []) {
  await db.linkMetadata.updateMany({
    where: { state: { not: "ready" }, url: { notIn: fail } },
    data: { state: "ready", title: "Page title", attempts: 1, fetchedAt: new Date() },
  });
  await db.linkMetadata.updateMany({
    where: { url: { in: fail } },
    data: { state: "failed", attempts: 3 },
  });
}
/** Runs the import worker until it has nothing left to do; a job that never ends fails the test. */
async function work() {
  const worker = importJobService(db);
  for (let i = 0; i < 200; i++) if (!(await worker.runJobBatch())) return;
  throw new Error("The import job never finished");
}
const itemsOf = (collectionId: string) =>
  db.resource.findMany({
    where: { collectionId },
    orderBy: { position: "asc" },
    select: { kind: true, url: true, titleOverride: true, note: true, sectionDescription: true },
  });

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication({ bodyParser: false });
  configureApp(app);
  await app.init();
  db = app.get(PrismaService);
});
afterAll(async () => {
  await app?.close();
});
beforeEach(async () => {
  await db.requestBudget.deleteMany();
});

describe("an import, from file to Done", () => {
  it("matches folders and sections, reviews, adds in batches and makes what's missing", async () => {
    const me = await person();
    const garden = await collection(me, "Starting a kitchen garden", ["Planning"]);
    const compost = await collection(me, "Composting at home");
    const [a, b, c, d, e] = [link(), link(), link(), link(), link()];
    const body = await start(
      me,
      bookmarks([
        { name: "Kitchen garden", links: [a], sections: [{ name: "Planning", links: [b] }] },
        { name: "Compost", links: [c] },
        {
          name: "Misc",
          about: "Odds and ends.",
          links: [d],
          sections: [
            { name: "Later", about: "To read later.", links: [e] },
            { name: "Empty one", links: [] },
          ],
        },
      ]),
    );
    const view: ImportView = body.data;
    expect(view.stage).toBe("found");
    expect(view.sourceKind).toBe("bookmarks");
    expect(view.fileName).toBe("bookmarks.html");
    expect(view.found.links).toBe(5);
    expect(view.found.folders.map((f) => [f.folder, f.title, f.isNew])).toEqual([
      ["Kitchen garden", "Starting a kitchen garden", false],
      ["Compost", "Composting at home", false],
      ["Misc", "Misc", true],
    ]);
    // Every page is looked up first.
    expect(view.counts.checking).toBe(5);
    await lookUp();
    const found = await read(me, view.id);
    expect(found.counts).toMatchObject({ checking: 0, ready: 5, attention: 0 });
    // The ready notice goes out once, opening this import.
    await importJobService(db).notifyReadyDrafts();
    await importJobService(db).notifyReadyDrafts();
    const notices = await db.notification.findMany({
      where: { recipientUserId: me.id, kind: "import_ready" },
    });
    expect(notices).toHaveLength(1);
    expect(notices[0].detail).toMatchObject({ importId: view.id, ready: 5, attention: 0 });

    const planning = (await rows(me, view.id, "ready")).find((r) => r.url === b);
    expect(planning).toMatchObject({ collectionId: garden, newSection: null });
    expect(planning?.sectionId).toBeString();
    await step(me, view.id, "review");
    await step(me, view.id, "commit");
    expect((await read(me, view.id)).job).toBe("commit");
    await work();
    const done = await read(me, view.id);
    expect(done).toMatchObject({ stage: "done", job: null, undoable: true });
    expect(done.done.added).toBe(5);
    expect(done.done.newCollections).toBe(1);
    expect(done.done.newCollectionsRead).toBe("private");
    expect(done.done.where.map((w) => [w.title, w.links]).sort()).toEqual([
      ["Composting at home", 1],
      ["Misc", 2],
      ["Starting a kitchen garden", 2],
    ]);
    // Above the sections, and at the end of the section the file named; the note travels.
    expect(await itemsOf(garden)).toMatchObject([
      { kind: "external_link", url: a, note: "note 0" },
      { kind: "heading", titleOverride: "Planning" },
      { kind: "external_link", url: b },
    ]);
    expect((await itemsOf(compost)).map((i) => i.url)).toEqual([c]);
    const misc = await db.collection.findFirstOrThrow({
      where: { hubId: me.hubId, title: "Misc" },
    });
    expect(misc).toMatchObject({ visibility: "private", description: "Odds and ends." });
    expect(await itemsOf(misc.id)).toMatchObject([
      { kind: "external_link", url: d },
      { kind: "heading", titleOverride: "Later", sectionDescription: "To read later." },
      { kind: "external_link", url: e },
      { kind: "heading", titleOverride: "Empty one" },
    ]);
    const completed = await db.auditLog.findMany({
      where: { hubId: me.hubId, action: "import.complete" },
    });
    // What it held, counted: never the file's name or the collections' titles.
    expect(completed.map((e) => e.facts)).toEqual([
      {
        source: "bookmarks",
        links: 5,
        collections: 3,
        madeCollections: 1,
        madeSections: 2,
        attention: 0,
      },
    ]);
    expect(
      await db.notification.count({ where: { recipientUserId: me.id, kind: "import_done" } }),
    ).toBe(1);
  });

  it("starts link-only collections on the free plan and adds more than one batch", async () => {
    const me = await person("free");
    const many = Array.from({ length: IMPORT_BATCH + 20 }, () => link());
    const { data } = await start(
      me,
      `url,collection\n${many.map((u) => `${u},Reading`).join("\n")}\n`,
      "links.csv",
    );
    expect(data.sourceKind).toBe("csv");
    await lookUp();
    await step(me, data.id, "commit");
    const worker = importJobService(db);
    await worker.runJobBatch();
    // One batch in, the rest still to come.
    expect(
      await db.importRow.count({ where: { draftId: data.id, resourceId: { not: null } } }),
    ).toBe(IMPORT_BATCH);
    await work();
    const reading = await db.collection.findFirstOrThrow({
      where: { hubId: me.hubId, title: "Reading" },
    });
    expect(reading.visibility).toBe("link");
    expect((await itemsOf(reading.id)).map((i) => i.url)).toEqual(many);
    // Made once, though two batches added to it.
    expect(await db.collection.count({ where: { hubId: me.hubId, title: "Reading" } })).toBe(1);
  });
});

describe("what needs attention", () => {
  it("flags saved, repeated, unreachable and invalid links, and clears them as the person chooses", async () => {
    const me = await person();
    const garden = await collection(me, "Garden");
    const saved = link();
    await api()
      .post(`/api/v1/collections/${garden}/resources/external`)
      .set(withSession(me.token))
      .send({ url: saved, position: 0 })
      .expect(201);
    const [twice, dead] = [link(), link()];
    const { data } = await start(
      me,
      `url,title,collection\n${saved},Saved,Garden\n${twice},A,Garden\n${twice},B,Garden\n${dead},Dead page,Garden\njavascript:alert(1),Bad,Garden\n`,
      "links.csv",
    );
    await lookUp([dead]);
    const attention = await rows(me, data.id, "attention");
    expect(attention.map((r) => [r.reason, r.savedIn])).toEqual([
      ["already_saved", "Garden"],
      ["duplicate", null],
      ["unreachable", null],
      ["invalid_address", null],
    ]);
    const view = await read(me, data.id);
    expect(view.found).toMatchObject({ alreadySaved: 2, unreachable: 1 });
    // Another collection clears "already saved"; the file's title readies an unreachable page.
    const other = await collection(me, "Other");
    await change(me, data.id, {
      rowIds: [attention[0].id],
      action: "collection",
      collectionId: other,
    });
    await change(me, data.id, { rowIds: [attention[2].id], action: "file_title" });
    const ready = await rows(me, data.id, "ready");
    expect(ready.find((r) => r.id === attention[2].id)).toMatchObject({
      title: "Dead page",
      fromFile: true,
    });
    expect(ready.find((r) => r.id === attention[0].id)?.collectionId).toBe(other);
    // Left out goes; back in returns.
    await change(me, data.id, { rowIds: [attention[3].id], action: "leave_out" });
    expect((await rows(me, data.id, "left_out")).map((r) => r.id)).toEqual([attention[3].id]);
    await change(me, data.id, { rowIds: [attention[3].id], action: "restore" });
    expect((await read(me, data.id)).counts.left_out).toBe(0);
    // Retry asks for the page again.
    await change(me, data.id, { rowIds: [attention[2].id], action: "retry" });
    expect((await db.linkMetadata.findUniqueOrThrow({ where: { url: dead } })).state).toBe(
      "pending",
    );
    await step(me, data.id, "commit");
    await work();
    const item = await db.resource.findFirst({ where: { collectionId: other, url: saved } });
    expect(item).not.toBeNull();
  });

  it("pages a status's links in the file's order", async () => {
    const me = await person();
    const all = Array.from({ length: 25 }, () => link());
    const { data } = await start(me, `url\n${all.join("\n")}\n`, "many.csv");
    await lookUp();
    const page = (cursor?: string) =>
      api()
        .get(
          `/api/v1/imports/${data.id}/rows?status=ready&limit=10${cursor ? `&cursor=${cursor}` : ""}`,
        )
        .set(withSession(me.token))
        .expect(200)
        .then((r) => r.body.data as { rows: ImportRowView[]; nextCursor: string | null });
    const seen: string[] = [];
    let next: string | null | undefined;
    do {
      const result = await page(next ?? undefined);
      seen.push(...result.rows.map((r) => r.url as string));
      next = result.nextCursor;
    } while (next);
    expect(seen).toEqual(all);
    await api()
      .get(`/api/v1/imports/${data.id}/rows?status=ready&cursor=x`)
      .set(withSession(me.token))
      .expect(400);
  });

  it("ends a commit whose only links are in their collection already", async () => {
    const me = await person();
    const twice = link();
    const { data } = await start(
      me,
      `url,collection\n${twice},Reading\n${twice},Reading\n`,
      "a.csv",
    );
    await lookUp();
    await step(me, data.id, "commit");
    await work();
    // The copy is aimed at the collection the import just made, by its ID rather than its name.
    const reading = await db.collection.findFirstOrThrow({
      where: { hubId: me.hubId, title: "Reading" },
    });
    const [copy] = await rows(me, data.id, "attention");
    expect(copy.reason).toBe("duplicate");
    await change(me, data.id, {
      rowIds: [copy.id],
      action: "collection",
      collectionId: reading.id,
    });
    await step(me, data.id, "review");
    await step(me, data.id, "commit");
    await work();
    expect(await read(me, data.id)).toMatchObject({ stage: "done", job: null });
    expect(await db.resource.count({ where: { collectionId: reading.id, url: twice } })).toBe(1);
  });

  it("finds a link's section again in the collection chosen, or makes it new", async () => {
    const me = await person();
    await collection(me, "First", ["Soups"]);
    const second = await collection(me, "Second", ["soups", "Bread"]);
    const { data } = await start(
      me,
      bookmarks([{ name: "First", sections: [{ name: "Soups", links: [link()] }] }]),
    );
    const [row] = await rows(me, data.id, "checking");
    const moved = await change(me, data.id, {
      rowIds: [row.id],
      action: "collection",
      collectionId: second,
    });
    const soups = moved.candidates.find((c) => c.id === second)?.sections[0];
    const [after] = await rows(me, data.id, "checking");
    expect(after).toMatchObject({ collectionId: second, sectionId: soups?.id, newSection: null });
    await change(me, data.id, { rowIds: [row.id], action: "collection", newCollection: "Third" });
    expect((await rows(me, data.id, "checking"))[0]).toMatchObject({
      collectionId: null,
      newCollection: "Third",
      sectionId: null,
      newSection: "Soups",
    });
    // A section from another collection is refused; above the sections is allowed.
    await change(me, data.id, { rowIds: [row.id], action: "section", sectionId: soups?.id }, 400);
    await change(me, data.id, { rowIds: [row.id], action: "section" });
    expect((await rows(me, data.id, "checking"))[0]).toMatchObject({
      sectionId: null,
      newSection: null,
    });
    // An old version is refused.
    await api()
      .post(`/api/v1/imports/${data.id}/rows`)
      .set(withSession(me.token))
      .send({ version: data.version, rowIds: [row.id], action: "leave_out" })
      .expect(409);
  });
});

describe("Undo", () => {
  it("takes the links back out, then what the import made, if empty", async () => {
    const me = await person();
    const garden = await collection(me, "Garden");
    const kept = link();
    const { data } = await start(
      me,
      bookmarks([
        { name: "Garden", sections: [{ name: "New bit", links: [link()] }] },
        { name: "Fresh", links: [link()] },
        { name: "Announced", links: [kept] },
        { name: "Shared", links: [link()] },
      ]),
    );
    await lookUp();
    await step(me, data.id, "commit");
    await work();
    // Someone edits a link and makes one new collection Public, so it reaches subscribers.
    const announced = await db.collection.findFirstOrThrow({
      where: { hubId: me.hubId, title: "Announced" },
    });
    await db.collection.update({
      where: { id: announced.id },
      data: { visibility: "public", publishedAt: new Date() },
    });
    await db.resource.updateMany({ where: { url: kept }, data: { titleOverride: "Edited" } });
    // And shares another with a friend.
    const shared = await db.collection.findFirstOrThrow({
      where: { hubId: me.hubId, title: "Shared" },
    });
    const friend = await person();
    await db.collectionShare.create({
      data: { collectionId: shared.id, userId: friend.id, role: "viewer" },
    });
    await step(me, data.id, "undo");
    await work();
    const view = await read(me, data.id);
    expect(view).toMatchObject({ stage: "review", job: null, undoable: false });
    expect(view.counts.ready).toBe(4);
    expect(
      await db.resource.count({
        where: { collection: { hubId: me.hubId }, kind: "external_link" },
      }),
    ).toBe(0);
    // The section it made in Garden goes; Fresh goes; Announced and Shared stay, emptied.
    expect(await itemsOf(garden)).toEqual([]);
    expect(await db.collection.count({ where: { hubId: me.hubId, title: "Fresh" } })).toBe(0);
    expect(await db.collection.count({ where: { id: announced.id } })).toBe(1);
    expect(await db.collection.count({ where: { id: shared.id } })).toBe(1);
    const undone = await db.auditLog.findMany({
      where: { hubId: me.hubId, action: "import.undo" },
    });
    expect(undone.map((e) => e.facts)).toEqual([
      { links: 4, removedCollections: 1, keptCollections: 2 },
    ]);
    // Imported again, the links go back into the collections it kept, and Fresh is made again.
    await step(me, data.id, "commit");
    await work();
    for (const title of ["Announced", "Shared", "Fresh"])
      expect(await db.collection.count({ where: { hubId: me.hubId, title } })).toBe(1);
    expect(
      await db.resource.count({ where: { collectionId: announced.id, kind: "external_link" } }),
    ).toBe(1);
    expect(
      await db.resource.count({ where: { collectionId: shared.id, kind: "external_link" } }),
    ).toBe(1);
  });

  it("keeps a hub's only collection, and ends when the next import starts", async () => {
    const me = await person();
    // A hub always has a collection: the one the import made is its only one.
    await db.collection.deleteMany({ where: { hubId: me.hubId } });
    const { data } = await start(me, `url,collection\n${link()},Only\n`, "a.csv");
    await lookUp();
    await step(me, data.id, "commit");
    await work();
    expect(await db.collection.count({ where: { hubId: me.hubId } })).toBe(1);
    // A second import ends the first one's Undo.
    const next = await start(me, `url,collection\n${link()},Only\n`, "b.csv");
    expect((await read(me, data.id)).undoable).toBe(false);
    await step(me, data.id, "undo", 409);
    // Undoing the second, the only collection stays.
    await lookUp();
    await step(me, next.data.id, "commit");
    await work();
    await step(me, next.data.id, "undo");
    await work();
    expect(await db.collection.count({ where: { hubId: me.hubId, title: "Only" } })).toBe(1);
  });
  it("stays ended once a later import starts, even when the earlier one finishes after it", async () => {
    const me = await person();
    const first = (await start(me, `url\n${link()}\n`, "a.csv")).data;
    await start(me, `url\n${link()}\n`, "b.csv");
    await lookUp();
    await step(me, first.id, "commit");
    await work();
    expect(await read(me, first.id)).toMatchObject({ stage: "done", undoable: false });
    await step(me, first.id, "undo", 409);
  });
});

describe("limits and who may import", () => {
  it("refuses files with no links, more than 5,000, and a fourth waiting import", async () => {
    const me = await person();
    expect((await start(me, "title\nnothing\n", "x.csv", 400)).error.code).toBe("import_no_links");
    const big = `url\n${Array.from({ length: IMPORT_ROWS + 1 }, () => link()).join("\n")}\n`;
    expect((await start(me, big, "big.csv", 413)).error.code).toBe("import_too_many_links");
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await start(me, `url\n${link()}\n`, `${i}.csv`)).data.id);
    expect((await start(me, `url\n${link()}\n`, "4.csv", 409)).error.code).toBe("imports_waiting");
    // Over the day's lookups (three per link a file can hold), a file is refused and leaves nothing.
    const other = await person();
    await db.requestBudget.create({
      data: {
        key: `import-lookups:${other.id}`,
        count: IMPORT_ROWS * 3,
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });
    expect((await start(other, `url\n${link()}\n`, "x.csv", 429)).error.code).toBe(
      "too_many_requests",
    );
    expect(await db.importDraft.count({ where: { userId: other.id } })).toBe(0);
    // Start shows the newest waiting one.
    const current = await api()
      .get(`/api/v1/imports/current?hubId=${me.hubId}`)
      .set(withSession(me.token))
      .expect(200);
    expect(current.body.data).toMatchObject({ id: ids[2], fileName: "2.csv", stage: "found" });
    // Cancelling one makes room.
    const { version } = await read(me, ids[0]);
    await api()
      .delete(`/api/v1/imports/${ids[0]}`)
      .set(withSession(me.token))
      .send({ version })
      .expect(200);
    await start(me, `url\n${link()}\n`, "5.csv");
  });

  it("is for those who run the hub, and an import is its person's alone", async () => {
    const me = await person();
    const editor = await person();
    await db.hubMember.create({ data: { hubId: me.hubId, userId: editor.id, role: "editor" } });
    await start({ ...editor, hubId: me.hubId }, `url\n${link()}\n`, "e.csv", 403);
    const manager = await person();
    await db.hubMember.create({ data: { hubId: me.hubId, userId: manager.id, role: "manager" } });
    const theirs = await start({ ...manager, hubId: me.hubId }, `url\n${link()}\n`, "m.csv");
    await api().get(`/api/v1/imports/${theirs.data.id}`).set(withSession(me.token)).expect(404);
    // Once they stop running the hub, their import is out of reach.
    await db.hubMember.update({
      where: { hubId_userId: { hubId: me.hubId, userId: manager.id } },
      data: { role: "editor" },
    });
    await api()
      .get(`/api/v1/imports/${theirs.data.id}`)
      .set(withSession(manager.token))
      .expect(404);
  });
});

describe("the worker", () => {
  it("adds no more to a collection it made once that can't be written into", async () => {
    const me = await person();
    const many = Array.from({ length: IMPORT_BATCH + 20 }, () => link());
    const { data } = await start(
      me,
      `url,collection\n${many.map((u) => `${u},Garden`).join("\n")}\n`,
      "a.csv",
    );
    await lookUp();
    await step(me, data.id, "commit");
    await importJobService(db).runJobBatch();
    // The owner makes it private, then leaves the paid plan: it is read-only until they open it.
    const garden = await db.collection.findFirstOrThrow({
      where: { hubId: me.hubId, title: "Garden" },
    });
    await db.collection.update({ where: { id: garden.id }, data: { visibility: "private" } });
    await db.user.update({ where: { id: me.id }, data: { plan: "free" } });
    await work();
    expect(await read(me, data.id)).toMatchObject({ stage: "done", job: null });
    expect(await db.resource.count({ where: { collectionId: garden.id } })).toBe(IMPORT_BATCH);
    expect(await db.collection.count({ where: { hubId: me.hubId, title: "Garden" } })).toBe(1);
    const held = await rows(me, data.id, "attention");
    expect(held).toHaveLength(20);
    expect(held.every((r) => r.reason === "collection_unavailable")).toBe(true);
  });

  it("makes a file's empty sections a batch at a time", async () => {
    const me = await person();
    const empty = IMPORT_BATCH + 5;
    const sections = Array.from({ length: empty }, (_, i) => `Garden,Section ${i},`).join("\n");
    const { data } = await start(
      me,
      `collection,section,url\n${sections}\nGarden,,${link()}\n`,
      "a.csv",
    );
    await lookUp();
    await step(me, data.id, "commit");
    await work();
    const garden = await db.collection.findFirstOrThrow({
      where: { hubId: me.hubId, title: "Garden" },
    });
    expect(await db.resource.count({ where: { collectionId: garden.id, kind: "heading" } })).toBe(
      empty,
    );
    expect(await read(me, data.id)).toMatchObject({ stage: "done", job: null });
  });

  it("gives a failing commit three attempts, then stops it with the import as it was", async () => {
    const me = await person();
    const { data } = await start(me, `url,collection\n${link()},Garden\n`, "a.csv");
    await lookUp();
    await step(me, data.id, "commit");
    const failing = spyOn(ResourcesService.prototype, "insertExternal").mockImplementation(
      async () => {
        throw new Error("down");
      },
    );
    try {
      for (let i = 0; i < IMPORT_JOB_ATTEMPTS; i++) await importJobService(db).runJobBatch();
    } finally {
      failing.mockRestore();
    }
    const view = await read(me, data.id);
    expect(view).toMatchObject({ job: null, failedJob: "commit", stage: "found" });
    expect(view.counts.ready).toBe(1);
    // Nothing half-made stays behind: the batch rolled back, collection included.
    expect(await db.collection.count({ where: { hubId: me.hubId, title: "Garden" } })).toBe(0);
    // Import again works.
    await step(me, data.id, "commit");
    await work();
    expect((await read(me, data.id)).stage).toBe("done");
  });

  it("deletes imports 30 days after their last change", async () => {
    const me = await person();
    const { data } = await start(me, `url\n${link()}\n`, "old.csv");
    await db.importDraft.update({
      where: { id: data.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expireImportDrafts(db);
    expect(await db.importDraft.count({ where: { id: data.id } })).toBe(0);
  });
});
