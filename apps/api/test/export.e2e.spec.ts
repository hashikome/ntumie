import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomBytes } from "node:crypto";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { gzipSync, unzipSync } from "fflate";
import request, { Response as SupertestResponse } from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { calendarDay } from "../src/common/utils/time-zone";
import { PrismaService } from "../src/database/prisma.service";
import { emailConfig } from "../src/email/config";
import { emailKey, unseal } from "../src/email/outbox";
import { ExportJobs } from "../src/modules/exports/export-jobs";
import { signIn, withSession } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

// Collects binary bodies (pdf/docx/zip) that supertest would otherwise drop.
function binaryParser(res: SupertestResponse, callback: (err: null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on("data", (chunk: Buffer) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
}
const text = (files: Record<string, Uint8Array>, name: string) =>
  new TextDecoder().decode(files[name]);

// A collection's own Export (one document, for its keepers) and Manage's export of the current hub
// (its owner and managers; at once up to 1,000 links, else prepared, emailed and kept 7 days).
describe("Export (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let bearer: string;
  let otherBearer: string;
  let ownerId: string;
  let otherId: string;
  let guide: string;
  let section: string;
  let ownerHub: string;
  const sfx = Date.now().toString(36);
  const webOrigin =
    process.env.WEB_ORIGIN || process.env.API_PUBLIC_ORIGIN || "http://localhost:3004";

  const signUp = async (email: string, name: string) => {
    const res = await signIn(app.getHttpServer(), { email, name }, { plan: "premium" });
    return res.token;
  };
  const createCollection = async (title: string, token = bearer) => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/collections")
      .set(withSession(token))
      .send({ title, visibility: "private" })
      .expect(201);
    return (res.body as { data: { id: string } }).data.id;
  };
  const addLink = (collectionId: string, url: string, position: number) =>
    request(app.getHttpServer())
      .post(`/api/v1/collections/${collectionId}/resources/external`)
      .set(withSession(bearer))
      .send({ url, position });
  const post = (path: string, body: Record<string, unknown>, token = bearer) =>
    request(app.getHttpServer())
      .post(path)
      .set(withSession(token))
      .send(body)
      .buffer(true)
      .parse(binaryParser);
  const exportAs = (body: Record<string, unknown>, token = bearer) =>
    post("/api/v1/exports", body, token);
  const exportHub = (body: Record<string, unknown>, token = bearer) =>
    post("/api/v1/exports/hub", { hubId: ownerHub, ...body }, token);
  const get = (path: string, token = bearer) =>
    request(app.getHttpServer()).get(path).set(withSession(token)).buffer(true).parse(binaryParser);
  const today = (zone = "UTC") => calendarDay(new Date(), zone);

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication<INestApplication<App>>({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    bearer = await signUp(`exp_${sfx}@example.com`, `exp ${sfx}`);
    otherBearer = await signUp(`exp2_${sfx}@example.com`, `exp2 ${sfx}`);
    const userId = (email: string) =>
      prisma.user.findFirstOrThrow({ where: { email }, select: { id: true } }).then((u) => u.id);
    ownerId = await userId(`exp_${sfx}@example.com`);
    otherId = await userId(`exp2_${sfx}@example.com`);

    guide = await createCollection(`guide-${sfx}`);
    section = await createCollection(`section-${sfx}`);
    ownerHub = (await prisma.collection.findUniqueOrThrow({ where: { id: guide } })).hubId;
    await addLink(guide, `https://fixture-links.dev/top-${sfx}`, 0).expect(201);
    await addLink(section, `https://fixture-links.dev/sec-${sfx}`, 0).expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/collections/${guide}/resources/collection`)
      .set(withSession(bearer))
      .send({ linkedCollectionId: section, position: 1 })
      .expect(201);
  });

  beforeEach(async () => {
    // Each export scenario gets its own budget; rate limiting is tested separately.
    await prisma.requestBudget.deleteMany();
  });

  afterAll(async () => {
    await app.close();
  }, 15000);

  describe("a collection's own Export", () => {
    it("writes one dated Markdown document, its references as links to them", async () => {
      const res = await exportAs({ format: "markdown", collectionId: guide }).expect(201);
      expect(res.headers["content-type"]).toContain("text/markdown");
      expect(res.headers["content-disposition"]).toContain(`guide-${sfx}-${today()}.md`);
      expect(res.headers["cache-control"]).toBe("private, no-store");
      const content = (res.body as Buffer).toString("utf8");
      expect(content).toContain(`# guide-${sfx}`);
      expect(content).toContain(`https://fixture-links.dev/top-${sfx}`);
      expect(content).toContain(`[section-${sfx}](<${webOrigin}/c/${section}>)`);
      expect(content).not.toContain(`https://fixture-links.dev/sec-${sfx}`);
    });

    it("renders outside the global write lock", async () => {
      // Hold the authority lock the way a long write would; a read-only export
      // must still complete instead of queueing behind it or timing out.
      await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(74201931)`;
          const started = Date.now();
          await exportAs({ format: "markdown", collectionId: guide }).expect(201);
          expect(Date.now() - started).toBeLessThan(5000);
        },
        { timeout: 20000 },
      );
    }, 25000);

    it("renders pdf and docx", async () => {
      const pdf = await exportAs({ format: "pdf", collectionId: guide }).expect(201);
      expect(pdf.headers["content-type"]).toContain("application/pdf");
      expect((pdf.body as Buffer).subarray(0, 4).toString("latin1")).toBe("%PDF");
      const docx = await exportAs({ format: "docx", collectionId: guide }).expect(201);
      expect(docx.headers["content-type"]).toContain("wordprocessingml");
      const xml = text(unzipSync(docx.body), "word/document.xml");
      expect(xml).toContain(`guide-${sfx}`);
      expect(text(unzipSync(docx.body), "word/_rels/document.xml.rels")).toContain(`/c/${section}`);
    });

    it("keeps sections in order with their descriptions, in every format", async () => {
      const a = await createCollection(`guide-order-${sfx}`);
      const first = await addLink(a, "https://fixture-links.dev/start", 0).expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${a}/resources/heading`)
        .set(withSession(bearer))
        .send({
          title: "Start here",
          description: "Context for this section.",
          firstItemId: first.body.data.id,
          firstItemVersion: first.body.data.version,
        })
        .expect(201);
      await addLink(a, "https://fixture-links.dev/later", 2).expect(201);
      const md = (
        await exportAs({ format: "markdown", collectionId: a }).expect(201)
      ).body.toString();
      expect(md).toContain("## Start here\n\nContext for this section.");
      expect(md.indexOf("## Start here")).toBeLessThan(md.indexOf("fixture-links.dev/later"));
      const docx = await exportAs({ format: "docx", collectionId: a }).expect(201);
      const xml = text(unzipSync(docx.body), "word/document.xml");
      expect(xml).toContain('w:val="Heading2"');
      expect(xml.indexOf("Start here")).toBeLessThan(xml.indexOf("Context for this section."));
      const pdf = await exportAs({ format: "pdf", collectionId: a }).expect(201);
      expect(pdf.body.subarray(0, 4).toString()).toBe("%PDF");
    });

    it("says a reference isn't available rather than naming it, and drops a deleted one", async () => {
      const source = await createCollection(`public-reference-${sfx}`);
      const target = await createCollection(`private-secret-${sfx}`);
      await addLink(target, "https://fixture-links.dev/private-secret", 0).expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${source}/resources/collection`)
        .set(withSession(bearer))
        .send({ linkedCollectionId: target, position: 0 })
        .expect(201);
      await setVisibility(app.getHttpServer(), bearer, source, "public");
      // A reader can't export someone's curation; a contributor can, seeing only what they may read.
      await exportAs({ format: "markdown", collectionId: source }, otherBearer).expect(403);
      await prisma.collectionShare.create({
        data: { collectionId: source, userId: otherId, role: "contributor" },
      });
      const md = (
        await exportAs({ format: "markdown", collectionId: source }, otherBearer).expect(201)
      ).body.toString();
      expect(md).toContain("- A collection that isn't available to you.");
      expect(md).not.toContain("private-secret");
      expect(md).not.toContain(target);
      const impact = await request(app.getHttpServer())
        .get(`/api/v1/collections/${target}/impact`)
        .set(withSession(bearer))
        .expect(200);
      await request(app.getHttpServer())
        .delete(`/api/v1/collections/${target}`)
        .send({ impactToken: impact.body.data.token })
        .set(withSession(bearer))
        .expect(200);
      const after = (
        await exportAs({ format: "markdown", collectionId: source }).expect(201)
      ).body.toString();
      expect(after).not.toContain("isn't available");
    });

    it("writes each link's title, page description and note, and leaves empty sections out", async () => {
      const c = await createCollection(`notes-${sfx}`);
      const url = `https://fixture-links.dev/noted-${sfx}`;
      const link = (await addLink(c, url, 0).expect(201)).body.data;
      await prisma.linkMetadata.update({
        where: { url },
        data: { title: "A noted page", description: "What the page is about" },
      });
      await prisma.resource.update({ where: { id: link.id }, data: { note: "Why it's here" } });
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${c}/resources/heading`)
        .set(withSession(bearer))
        .send({ title: "Planned later" })
        .expect(201);
      const md = (
        await exportAs({ format: "markdown", collectionId: c }).expect(201)
      ).body.toString();
      expect(md).toContain(
        `- [A noted page](<${url}>) — What the page is about\n  Note: Why it's here`,
      );
      expect(md).not.toContain("Planned later");
      // A title someone gave the link wins over the page's own.
      await prisma.resource.update({ where: { id: link.id }, data: { titleOverride: "Ours" } });
      expect(
        (await exportAs({ format: "markdown", collectionId: c }).expect(201)).body.toString(),
      ).toContain(`- [Ours](<${url}>)`);
    });

    it("never leaves a long title's file name with a dash before its date", async () => {
      // The 80th character of the slug falls on the dash between two words.
      const long = await createCollection(`${"a".repeat(79)} tail`);
      const res = await exportAs({ format: "markdown", collectionId: long }).expect(201);
      expect(res.headers["content-disposition"]).toContain(`${"a".repeat(79)}-${today()}.md`);
    });

    it("dates the file in the person's zone, else the browser's, else UTC", async () => {
      // 25 hours apart: these two zones are never on the same day.
      const named = async (body: Record<string, unknown>) =>
        (await exportAs({ format: "markdown", collectionId: guide, ...body }).expect(201)).headers[
          "content-disposition"
        ];
      await prisma.user.update({
        where: { id: ownerId },
        data: { timeZone: "Pacific/Kiritimati" },
      });
      const east = await named({ timeZone: "Pacific/Pago_Pago" });
      await prisma.user.update({ where: { id: ownerId }, data: { timeZone: "Pacific/Pago_Pago" } });
      const west = await named({});
      expect(east).toContain(today("Pacific/Kiritimati"));
      expect(west).toContain(today("Pacific/Pago_Pago"));
      expect(east).not.toBe(west);
      // Automatic: the zone the form sent, and UTC when it isn't one.
      await prisma.user.update({ where: { id: ownerId }, data: { timeZone: null } });
      expect(await named({ timeZone: "Pacific/Kiritimati" })).toContain(
        today("Pacific/Kiritimati"),
      );
      expect(await named({ timeZone: "+14:00" })).toContain(today());
    });

    it("answers an unreadable collection as a missing one", async () => {
      await exportAs({ format: "markdown", collectionId: guide }, otherBearer).expect(404);
    });
  });

  describe("Manage's export of the hub", () => {
    it("writes every collection as an Excel workbook: an overview, then a sheet each", async () => {
      const res = await exportHub({ format: "xlsx" }).expect(200);
      expect(res.headers["content-type"]).toContain("spreadsheetml");
      expect(res.headers["content-disposition"]).toContain(`ntumie-collections-${today()}.xlsx`);
      const files = unzipSync(res.body);
      const workbook = text(files, "xl/workbook.xml");
      expect(workbook).toContain('<sheet name="Overview"');
      expect(workbook).toContain(`name="guide-${sfx}"`);
      const overview = text(files, "xl/worksheets/sheet1.xml");
      expect(overview).toContain(`guide-${sfx}`);
      expect(overview).toContain("Only people with access");
      const sheets = Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
      const guideSheet = sheets.map((n) => text(files, n)).find((x) => x.includes(`top-${sfx}`));
      expect(guideSheet).toContain(`See “section-${sfx}”`);
      expect(guideSheet).not.toContain("<f>");
      // Each link says who added it.
      const { username } = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
      expect(guideSheet).toContain(`<t xml:space="preserve">${username}</t>`);
      const audit = await prisma.auditLog.findFirstOrThrow({
        where: { actorUserId: ownerId, action: "collections.export" },
        orderBy: { createdAt: "desc" },
      });
      expect(audit.hubId).toBe(ownerHub);
      expect(audit.collectionId).toBeNull();
      expect(audit.facts).toEqual({
        format: "xlsx",
        scope: "all",
        delivery: "download",
        collections: await prisma.collection.count({ where: { hubId: ownerHub } }),
        referenced: 0,
        links: expect.any(Number),
      });
    });

    it("offers the hub's collections with their links and references, for those who run it", async () => {
      const page = JSON.parse(
        (await get(`/api/v1/exports/hub?hubId=${ownerHub}`).expect(200)).body.toString(),
      ).data;
      const of = (id: string) => page.collections.find((c: { id: string }) => c.id === id);
      expect(of(guide)).toMatchObject({ references: expect.arrayContaining([section]) });
      expect(of(guide).links).toBeGreaterThan(0);
      expect(of(section).references).toEqual([]);
      expect(Array.isArray(page.recent)).toBe(true);
      await get(`/api/v1/exports/hub?hubId=${ownerHub}`, otherBearer).expect(403);
    });

    it("adds the collections they reference when asked, one level", async () => {
      const names = async (refs: boolean) =>
        text(
          unzipSync(
            (await exportHub({ format: "xlsx", collectionIds: [guide], refs }).expect(200)).body,
          ),
          "xl/workbook.xml",
        );
      expect(await names(false)).not.toContain(`section-${sfx}`);
      expect(await names(true)).toContain(`name="section-${sfx}"`);
      // Markdown: a document each, zipped, the reference linking to its file.
      const md = await exportHub({ format: "markdown", collectionIds: [guide], refs: true }).expect(
        200,
      );
      expect(md.headers["content-disposition"]).toContain(`ntumie-documents-${today()}.zip`);
      const files = unzipSync(md.body);
      expect(Object.keys(files).sort()).toEqual([`guide-${sfx}.md`, `section-${sfx}.md`]);
      expect(text(files, `guide-${sfx}.md`)).toContain(`[section-${sfx}](<section-${sfx}.md>)`);
      // One collection is its own document, not a zip.
      const one = await exportHub({ format: "markdown", collectionIds: [section] }).expect(200);
      expect(one.headers["content-disposition"]).toContain(`section-${sfx}-${today()}.md`);
    });

    it("writes browser bookmarks and the CSV Import reads back", async () => {
      const tagged = await createCollection(`tagged-${sfx}`);
      const link = (await addLink(tagged, `https://fixture-links.dev/tagged-${sfx}`, 0).expect(201))
        .body.data;
      await request(app.getHttpServer())
        .patch(`/api/v1/collections/${tagged}/resources/${link.id}`)
        .set(withSession(bearer))
        .send({ tags: ["soil", "planning"], note: '=HYPERLINK("x")', version: link.version })
        .expect(200);
      const html = (
        await exportHub({ format: "bookmarks", collectionIds: [tagged] }).expect(200)
      ).body.toString();
      expect(html).toStartWith("<!DOCTYPE NETSCAPE-Bookmark-file-1>");
      expect(html).toContain(`<DT><H3>tagged-${sfx}</H3>`);
      expect(html).toContain('TAGS="soil,planning"');
      expect(html).toContain('NOTE="=HYPERLINK(&quot;x&quot;)"');
      const csv = await exportHub({ format: "csv", collectionIds: [tagged] }).expect(200);
      expect(csv.headers["content-disposition"]).toContain(`ntumie-links-${today()}.csv`);
      const lines = csv.body.toString().trimEnd().split("\n");
      expect(lines[0]).toBe(
        "collection,collection description,section,section description,url,title,tags,note",
      );
      // A cell a spreadsheet would run as a formula is written as text.
      expect(lines[1]).toContain('"soil;planning","\'=HYPERLINK(""x"")"');
    });

    it("is the owner's and managers', for the hub's own collections only", async () => {
      // Someone with no role in the hub, and an editor of it, are refused.
      await exportHub({ format: "csv" }, otherBearer).expect(403);
      const hubId = ownerHub;
      await prisma.hubMember.create({ data: { hubId, userId: otherId, role: "editor" } });
      await exportHub({ format: "csv" }, otherBearer).expect(403);
      await prisma.hubMember.update({
        where: { hubId_userId: { hubId, userId: otherId } },
        data: { role: "manager" },
      });
      await exportHub({ format: "csv", collectionIds: [guide] }, otherBearer).expect(200);
      await prisma.hubMember.delete({ where: { hubId_userId: { hubId, userId: otherId } } });
      // A collection of another hub fails the whole request, and the hub named is the one exported,
      // whatever the person's current hub is.
      const elsewhere = await createCollection(`elsewhere-${sfx}`, otherBearer);
      await exportHub({ format: "csv", collectionIds: [guide, elsewhere] }).expect(404);
      const otherHub = (await prisma.collection.findUniqueOrThrow({ where: { id: elsewhere } }))
        .hubId;
      await prisma.user.update({ where: { id: ownerId }, data: { currentHubId: otherHub } });
      await exportHub({ format: "csv", collectionIds: [guide] }).expect(200);
      await exportHub({ hubId: otherHub, format: "csv" }).expect(403);
      await prisma.user.update({ where: { id: ownerId }, data: { currentHubId: ownerHub } });
    });

    it("prepares a big export, emails its link and keeps it 7 days, only for its owner", async () => {
      const big = await createCollection(`big-${sfx}`);
      await prisma.resource.createMany({
        data: Array.from({ length: 1001 }, (_, i) => ({
          collectionId: big,
          kind: "external_link",
          url: `https://fixture-links.dev/big-${sfx}/${i}`,
          position: i,
        })),
      });
      const asked = await exportHub({ format: "csv", collectionIds: [big] }).expect(202);
      const job = JSON.parse(asked.body.toString()).data;
      expect(job).toMatchObject({ kind: "export", label: `big-${sfx}`, state: "preparing" });
      // One waits at a time.
      await exportHub({ format: "csv", collectionIds: [big] }).expect(429);
      await get(`/api/v1/exports/${job.id}/file`).expect(404);
      const listed = JSON.parse(
        (await get(`/api/v1/exports/hub?hubId=${ownerHub}`).expect(200)).body.toString(),
      ).data.recent;
      expect(listed.map((x: { id: string }) => x.id)).toContain(job.id);

      const jobs = new ExportJobs(prisma);
      expect(await jobs.runOne()).toBe(true);
      const ready = JSON.parse(
        (await get(`/api/v1/exports/${job.id}`).expect(200)).body.toString(),
      ).data;
      expect(ready).toMatchObject({ state: "ready", fileName: `ntumie-links-${today()}.csv` });
      const file = await get(`/api/v1/exports/${job.id}/file`).expect(200);
      expect(file.headers["content-disposition"]).toContain(`ntumie-links-${today()}.csv`);
      expect(file.body.toString().trimEnd().split("\n")).toHaveLength(1002);

      const queued = await prisma.emailOutbox.findFirstOrThrow({
        where: {
          challengeKey: emailKey(emailConfig().secret, "challenge", `export-ready:${job.id}`),
        },
      });
      const mail = unseal(queued.payload as string, emailConfig().secret);
      expect(mail.text).toContain(`${webOrigin}/exports/${job.id}`);
      expect(mail?.subject).toBe("Your export is ready");
      expect(mail?.text).toContain(`Your export is ready to download: big-${sfx}, as CSV.`);
      expect(mail?.to).toBe(`exp_${sfx}@example.com`);

      // Nobody else, and not once it has expired; the purge then deletes it.
      await get(`/api/v1/exports/${job.id}`, otherBearer).expect(404);
      await get(`/api/v1/exports/${job.id}/file`, otherBearer).expect(404);
      await prisma.exportJob.update({
        where: { id: job.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await get(`/api/v1/exports/${job.id}/file`).expect(404);
      await jobs.purge();
      expect(await prisma.exportJob.count({ where: { id: job.id } })).toBe(0);
    }, 30000);

    it("writes an export bigger than one batch whole, a batch of collections at a time", async () => {
      // Two collections of 3,000 links are two batches; the workbook still has both, in order.
      const parts = [
        await createCollection(`part-a-${sfx}`),
        await createCollection(`part-b-${sfx}`),
      ];
      for (const [k, part] of parts.entries())
        await prisma.$executeRaw`
          INSERT INTO resources (collection_id, kind, url, position)
          SELECT ${part}::uuid, 'external_link', 'https://fixture-links.dev/part-' || ${k}::text || '/' || n, n
          FROM generate_series(0, 2999) AS n`;
      const asked = await exportHub({ format: "xlsx", collectionIds: parts }).expect(202);
      const job = JSON.parse(asked.body.toString()).data;
      expect(await new ExportJobs(prisma).runOne()).toBe(true);
      const files = unzipSync((await get(`/api/v1/exports/${job.id}/file`).expect(200)).body);
      const sheet = (n: number) => text(files, `xl/worksheets/sheet${n}.xml`);
      expect(text(files, "xl/workbook.xml")).toContain(`<sheet name="part-b-${sfx}" sheetId="3"`);
      for (const [k, n] of [2, 3].entries()) {
        expect(sheet(n)).toContain(`https://fixture-links.dev/part-${k}/2999`);
        expect(sheet(n).match(/<row /g)).toHaveLength(3001);
      }
      expect(sheet(1)).toContain(`<v>3000</v>`);
      // CSV and bookmarks too: every link once, each collection whole.
      const prepared = async (format: string) => {
        const made = JSON.parse(
          (await exportHub({ format, collectionIds: parts }).expect(202)).body.toString(),
        ).data;
        expect(await new ExportJobs(prisma).runOne()).toBe(true);
        const body = (await get(`/api/v1/exports/${made.id}/file`).expect(200)).body.toString();
        await prisma.exportJob.delete({ where: { id: made.id } });
        return body;
      };
      const csv = (await prepared("csv")).trimEnd().split("\n");
      expect(csv).toHaveLength(6001);
      expect(new Set(csv).size).toBe(6001);
      const bookmarks = await prepared("bookmarks");
      expect(bookmarks.match(/<DT><A /g)).toHaveLength(6000);
      expect(bookmarks.indexOf(`<H3>part-a-${sfx}</H3>`)).toBeLessThan(
        bookmarks.indexOf(`<H3>part-b-${sfx}</H3>`),
      );
      expect(bookmarks.trimEnd().endsWith("</DL><p>")).toBe(true);
      await prisma.exportJob.delete({ where: { id: job.id } });
      await prisma.resource.deleteMany({ where: { collectionId: { in: parts } } });
    }, 30000);

    it("refuses a collection of more than 5,000 rows, or more text than can be made at once", async () => {
      const huge = await createCollection(`huge-${sfx}`);
      await prisma.$executeRaw`
        INSERT INTO resources (collection_id, kind, url, position)
        SELECT ${huge}::uuid, 'external_link', 'https://fixture-links.dev/huge/' || n, n
        FROM generate_series(0, 5000) AS n`;
      await exportHub({ format: "csv", collectionIds: [huge] }).expect(413);
      // A collection's own document has the same ceiling.
      await post("/api/v1/exports", { collectionId: huge, format: "markdown" }).expect(413);
      // A job that grew past the cap after it was asked for fails before anything is loaded.
      const grown = await prisma.exportJob.create({
        data: {
          userId: ownerId,
          hubId: ownerHub,
          kind: "export",
          label: "Grown",
          format: "xlsx",
          collectionIds: [huge],
          timeZone: "UTC",
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      expect(await new ExportJobs(prisma).runOne()).toBe(true);
      const after = await prisma.exportJob.findUniqueOrThrow({ where: { id: grown.id } });
      expect(after.state).toBe("failed");
      expect(after.file).toBeNull();
      await prisma.exportJob.delete({ where: { id: grown.id } });
      await prisma.resource.deleteMany({ where: { collectionId: huge } });
      // 600 links are few, but at 2,000 characters each they are more text than the cap.
      await prisma.$executeRaw`
        INSERT INTO resources (collection_id, kind, url, position)
        SELECT ${huge}::uuid, 'external_link',
          'https://fixture-links.dev/long/' || n || '/' || repeat('a', 1950), n
        FROM generate_series(0, 599) AS n`;
      await exportHub({ format: "csv", collectionIds: [huge] }).expect(413);
      await prisma.resource.deleteMany({ where: { collectionId: huge } });
    }, 30000);

    it("gives up on a job after 3 attempts, and on one whose owner no longer runs the hub", async () => {
      const hubId = ownerHub;
      const base = {
        hubId,
        kind: "export",
        label: "Stuck",
        format: "csv",
        collectionIds: [guide],
        timeZone: "UTC",
        expiresAt: new Date(Date.now() + 86_400_000),
      };
      const stuck = await prisma.exportJob.create({
        data: { ...base, userId: ownerId, attempts: 3, leasedUntil: new Date(Date.now() - 1000) },
      });
      // A last attempt that threw leaves no lease behind.
      const thrown = await prisma.exportJob.create({
        data: { ...base, userId: ownerId, attempts: 3, leasedUntil: null },
      });
      const outsider = await prisma.exportJob.create({ data: { ...base, userId: otherId } });
      const jobs = new ExportJobs(prisma);
      while (await jobs.runOne()) {}
      const states = await prisma.exportJob.findMany({
        where: { id: { in: [stuck.id, thrown.id, outsider.id] } },
        select: { id: true, state: true },
      });
      expect(states.map((s) => s.state)).toEqual(["failed", "failed", "failed"]);
      await prisma.exportJob.deleteMany({
        where: { id: { in: [stuck.id, thrown.id, outsider.id] } },
      });
    });

    it("serves a stored file near the 50 MB cap byte for byte", async () => {
      const hubId = ownerHub;
      const body = randomBytes(49 * 1024 * 1024);
      const job = await prisma.exportJob.create({
        data: {
          userId: ownerId,
          hubId,
          kind: "export",
          label: "Big file",
          format: "markdown",
          collectionIds: [guide],
          timeZone: "UTC",
          state: "ready",
          fileName: "ntumie-documents-2026-12-23.zip",
          file: gzipSync(new Uint8Array(body), { level: 1 }),
          size: body.length,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
        select: { id: true },
      });
      const res = await get(`/api/v1/exports/${job.id}/file`).expect(200);
      expect(res.headers["content-type"]).toContain("application/zip");
      expect(Buffer.compare(res.body, body)).toBe(0);
      await prisma.exportJob.delete({ where: { id: job.id } });
    }, 60000);
  });
  // Settings › Account › Download your data: everything that is the person's, one zip, emailed.
  describe("Download your data", () => {
    it("prepares one zip of what is theirs, emails it, and keeps only the newest", async () => {
      const { username } = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
      const data = async (token = bearer) =>
        JSON.parse((await get("/api/v1/exports/data", token).expect(200)).body.toString()).data;
      expect(await data()).toBeNull();
      // Theirs: a comment and its reply, a save, a subscription; in another's hub, a collection they
      // made and can still open (editor), and one they made there before it went private to them.
      const otherHub = (await prisma.hub.findFirstOrThrow({ where: { ownerUserId: otherId } })).id;
      await prisma.hubMember.create({ data: { hubId: otherHub, userId: ownerId, role: "editor" } });
      await prisma.collection.create({
        data: { hubId: otherHub, title: `made-there-${sfx}`, creatorUserId: ownerId },
      });
      const lostHub = await prisma.hub.create({
        data: { ownerUserId: otherId, handle: `lost-${sfx}`, name: "Lost" },
      });
      await prisma.collection.create({
        data: {
          hubId: lostHub.id,
          title: `lost-${sfx}`,
          creatorUserId: ownerId,
          visibility: "private",
        },
      });
      const theirs = await prisma.collection.create({
        data: { hubId: otherHub, title: `theirs-${sfx}`, visibility: "public" },
      });
      const comment = await prisma.collectionComment.create({
        data: { collectionId: theirs.id, authorUserId: ownerId, body: `A question ${sfx}` },
      });
      await prisma.collectionComment.createMany({
        data: [
          {
            collectionId: theirs.id,
            authorUserId: ownerId,
            parentId: comment.id,
            body: `=A reply ${sfx}`,
          },
          {
            collectionId: theirs.id,
            authorUserId: ownerId,
            body: `Hidden ${sfx}`,
            state: "hidden",
            hiddenByUserId: otherId,
          },
        ],
      });
      await prisma.collectionSave.create({
        data: { collectionId: theirs.id, userId: ownerId, title: `theirs-${sfx}` },
      });
      await prisma.hubSubscription.create({ data: { hubId: otherHub, userId: ownerId } });

      const asked = JSON.parse(
        (
          await post("/api/v1/exports/data", { timeZone: "Africa/Dar_es_Salaam" }).expect(202)
        ).body.toString(),
      ).data;
      expect(asked).toMatchObject({
        kind: "data",
        label: "Your data",
        format: "zip",
        state: "preparing",
      });
      // Asked again while it is prepared, it is the same one.
      const again = JSON.parse(
        (await post("/api/v1/exports/data", {}).expect(202)).body.toString(),
      ).data;
      expect(again.id).toBe(asked.id);
      const jobs = new ExportJobs(prisma);
      while (await jobs.runOne()) {}
      // Named by the day where it was asked (UTC's differs for three hours each evening).
      const name = `ntumie-data-${username}-${today("Africa/Dar_es_Salaam")}.zip`;
      expect(await data()).toMatchObject({ id: asked.id, state: "ready", fileName: name });
      const file = await get(`/api/v1/exports/${asked.id}/file`).expect(200);
      expect(file.headers["content-disposition"]).toContain(name);
      const files = unzipSync(file.body);
      expect(Object.keys(files)).toEqual([
        "collections.csv",
        "comments.csv",
        "saved.csv",
        "subscriptions.csv",
        "account.json",
        "audit-log.csv",
        "README.txt",
      ]);
      const collections = text(files, "collections.csv");
      expect(collections.split("\n")[0]).toBe(
        "collection,collection description,section,section description,url,title,tags,note",
      );
      expect(collections).toContain(`guide-${sfx}`);
      // With no links, a collection still has its row.
      expect(collections).toContain(`"made-there-${sfx}",""\n`);
      expect(collections).not.toContain(`lost-${sfx}`);
      expect(collections).not.toContain(`theirs-${sfx}`);
      const comments = text(files, "comments.csv");
      expect(comments).toContain(`"theirs-${sfx}","comment"`);
      expect(comments).toContain(`A question ${sfx}`);
      // A cell a spreadsheet would run stays text.
      expect(comments).toContain(`"'=A reply ${sfx}"`);
      expect(comments).not.toContain(`Hidden ${sfx}`);
      expect(text(files, "saved.csv")).toContain(`"theirs-${sfx}"`);
      expect(text(files, "saved.csv")).toContain(`/c/${theirs.id}`);
      const otherHandle = (await prisma.hub.findUniqueOrThrow({ where: { id: otherHub } })).handle;
      expect(text(files, "subscriptions.csv")).toContain(`"${otherHandle}","no"`);
      const account = JSON.parse(text(files, "account.json"));
      expect(account).toMatchObject({ username, email: `exp_${sfx}@example.com` });
      expect(account.hubs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: "owner" }),
          expect.objectContaining({ handle: `@${otherHandle}`, role: "editor" }),
        ]),
      );
      expect(text(files, "audit-log.csv").split("\n")[0]).toBe(
        '"when","action","hub","collection"',
      );
      expect(text(files, "README.txt")).toContain("collections.csv");

      const queued = await prisma.emailOutbox.findFirstOrThrow({
        where: {
          challengeKey: emailKey(emailConfig().secret, "challenge", `data-ready:${asked.id}`),
        },
      });
      const mail = unseal(queued.payload as string, emailConfig().secret);
      expect(mail?.subject).toBe("Your data is ready to download");
      expect(mail?.text).toContain(`${webOrigin}/settings/account`);
      // Only for them.
      expect(await data(otherBearer)).toBeNull();
      await get(`/api/v1/exports/${asked.id}/file`, otherBearer).expect(404);

      // A new one replaces it; two a day.
      const next = JSON.parse(
        (await post("/api/v1/exports/data", {}).expect(202)).body.toString(),
      ).data;
      expect(next.id).not.toBe(asked.id);
      expect(await prisma.exportJob.count({ where: { id: asked.id } })).toBe(0);
      while (await jobs.runOne()) {}
      await post("/api/v1/exports/data", {}).expect(429);
      expect((await data()).id).toBe(next.id);
    }, 30000);
  });
});
