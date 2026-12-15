import { afterAll, beforeAll, beforeEach, describe, expect, it as test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { Visibility } from "@ntumie/types";
import {
  type Browser,
  expect as browserExpect,
  chromium,
  type Locator,
  type Page,
} from "@playwright/test";
import request from "supertest";
import { googleConnectionCookie, stageGoogleConnection } from "../../src/auth/google-connection";
import { requestBudgetKey } from "../../src/common/middleware/request-budget";
import type { PrismaService } from "../../src/database/prisma.service";
import { emailConfig } from "../../src/email/config";
import { emailKey, unseal } from "../../src/email/outbox";
import type { AvatarImage } from "../../src/modules/avatars/gravatar.service";
import { ensurePersonalHub } from "../../src/modules/hubs/hub-onboarding";
import { importJobService } from "../../src/modules/imports/import-jobs";
import { itemTags } from "../../src/modules/resources/item-tags";
import { expectSignIns } from "../fixtures/authentication-audit";
import { signInHubOwner, signInWithCode } from "../fixtures/sign-in";
import { diagnosticContext, withBrowserDiagnostics } from "./browser-diagnostic-test";
import { benchmarkNavigation } from "./navigation-performance";
import { type ApiTiming, measureProduction, routeShape } from "./production-performance";

const apiTimings: ApiTiming[] = [];
let recordApiTimings = false;
let delayedDiscussion:
  | { path: string; started: () => void; released: Promise<void>; fail: boolean }
  | undefined;
const it = Object.assign(
  (name: string, run: () => Promise<void>, timeout?: number) =>
    test(
      name,
      () =>
        withBrowserDiagnostics({
          name,
          output: process.env.BROWSER_ARTIFACT_DIR ?? join(root, "test-results/browser"),
          metadata: () => ({
            browser: browser?.version(),
            webExitCode: web?.exitCode,
            topology: process.env.TEST_DIRECT_API === "1" ? "direct-api" : "ingress",
          }),
          run,
        }),
      timeout,
    ),
  { skip: test.skip },
);

const root = resolve(__dirname, "../../../..");
// Synthetic API responses must preserve the same CORS contract as real responses.
const apiResponseHeaders = () => ({
  "access-control-allow-origin": origin,
  "access-control-allow-credentials": "true",
  "access-control-expose-headers": "retry-after, x-request-id",
});
const gravatarImages = new Map<string, AvatarImage>();
let app: INestApplication;
let prisma: PrismaService;
let browser: Browser;
let web: ReturnType<typeof Bun.spawn>;
let ingress: ReturnType<typeof Bun.serve>;
let directory: string;
let origin: string;
let apiOrigin: string;
let publicApiOrigin: string;
let directApi: ReturnType<typeof Bun.serve> | undefined;
let webOrigin = "";
let owner: string;
let cookie: string;
let otherCookie: string;
let hubId: string;
let handle: string;
const publicHubName = "Curious Readers";
const emptyHandle = `empty-${"long".repeat(13)}`;
let hubMode: "normal" | "failure" | "timeout" = "normal";
const hubReads: { path: string; token?: string }[] = [];
let privateId: string;
let sourceId: string;
let targetId: string;
let linkToken: string;
const longTitle = `A reader's reference library ${"LongTitle".repeat(15)}`;
let failCapture = false;
let googleMethodsDisabled = false;
let discoverMode: "normal" | "empty" | "failure" = "normal";
let captureReferer: string | null = null;
let capture: ReturnType<typeof Bun.serve>;
const publicIds: string[] = [];
let delayedDocument: { path: string; started: () => void; released: Promise<void> } | undefined;

async function create(title: string, visibility: Visibility = "private") {
  const result = await request(app.getHttpServer())
    .post("/api/v1/collections")
    .auth(owner, { type: "bearer" })
    .send({
      title,
      visibility,
      description: "Collected notes and practical references.\nA second line for reading.",
    })
    .expect(201);
  return result.body.data.id as string;
}
/** Changes who can read a collection (PATCH with its current version); returns the collection. */
async function setVisibility(id: string, visibility: Visibility, token = owner) {
  const current = await request(app.getHttpServer())
    .get(`/api/v1/collections/${id}`)
    .auth(token, { type: "bearer" })
    .expect(200);
  const saved = await request(app.getHttpServer())
    .patch(`/api/v1/collections/${id}`)
    .auth(token, { type: "bearer" })
    .send({ visibility, version: current.body.data.version })
    .expect(200);
  return saved.body.data as { id: string; visibility: Visibility; linkKey: string | null };
}
async function freshPage(js = true, timezoneId?: string) {
  const context = await browser.newContext({ javaScriptEnabled: js, timezoneId });
  const close = await diagnosticContext(context);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(10000);
  return { page, close };
}
// The harness sets a 2 s resend gap. Without JavaScript the button only
// enables on a fresh render after the gap, so wait it out and reload.
async function waitForResend(page: Page) {
  await page.waitForTimeout(2100);
  await page.reload();
  await browserExpect(
    page.getByRole("button", { name: "Send a new code", exact: true }),
  ).toBeEnabled();
}
async function ready(page: Page, path = "/discover?tab=newest") {
  const response = await page.goto(origin + path, { waitUntil: "domcontentloaded" });
  // Signed-out public pages may carry the edge policy; everything else is private.
  expect(response?.headers()["cache-control"]).toMatch(
    /no-store|^public, max-age=0, s-maxage=60, stale-while-revalidate=60$/,
  );
  await browserExpect(page.locator("h1")).toBeVisible();
}

async function documentFrom(source: string, headers: Record<string, string> = {}) {
  // Bun's node:http client currently ignores localAddress. Use Node only for
  // this socket fixture so two actual loopback clients reach the production
  // web entry point; the application and test runner still run under Bun.
  const child = Bun.spawn(
    [
      "node",
      "-e",
      `
    const { request } = require("node:http");
    const { origin, source, headers } = JSON.parse(process.argv[1]);
    const req = request(origin, { localAddress: source, headers }, response => {
      response.pipe(process.stdout);
    });
    req.on("error", () => process.exit(1));
    req.setTimeout(10000, () => req.destroy());
    req.end();
  `,
      JSON.stringify({ origin: `${webOrigin}/discover`, source, headers }),
    ],
    {
      stdout: "pipe",
      stderr: "ignore",
    },
  );
  const body = await new Response(child.stdout).text();
  if (await child.exited) throw new Error("Socket fixture request failed");
  return body;
}

beforeAll(async () => {
  if (
    process.env.NODE_ENV !== "test" ||
    process.env.EMAIL_PROVIDER !== "capture" ||
    !new URL(process.env.DATABASE_URL ?? "").pathname.startsWith("/test_")
  )
    throw new Error("Browser tests require isolated capture configuration");
  directory = await mkdtemp(join(tmpdir(), "web-reading-"));
  // Production-shaped path routing: /api reaches Nest; everything else Next.
  ingress = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req, server) {
      const url = new URL(req.url);
      if (delayedDocument?.path === url.pathname) {
        const delayed = delayedDocument;
        delayed.started();
        await delayed.released;
      }
      if (process.env.TEST_DIRECT_API === "1" && url.pathname.startsWith("/api/"))
        return new Response("API belongs to backend", { status: 404 });
      const upstream = url.pathname.startsWith("/api/") ? apiOrigin : webOrigin;
      if (!upstream) return new Response("Starting", { status: 503 });
      try {
        return await fetch(upstream + url.pathname + url.search, {
          method: req.method,
          headers: (() => {
            const headers = new Headers(req.headers);
            headers.set("accept-encoding", "identity");
            headers.set("x-forwarded-for", server.requestIP(req)?.address ?? "127.0.0.1");
            headers.delete("x-web-read-source");
            return headers;
          })(),
          redirect: "manual",
          body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.arrayBuffer(),
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        return new Response("Unavailable", { status: 503 });
      }
    },
  });
  origin = `http://localhost:${ingress.port}`;
  publicApiOrigin = origin;
  if (process.env.TEST_DIRECT_API === "1") {
    directApi = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        return fetch(apiOrigin + url.pathname + url.search, {
          method: req.method,
          headers: req.headers,
          redirect: "manual",
          body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.arrayBuffer(),
        });
      },
    });
    publicApiOrigin = `http://localhost:${directApi.port}`;
  }
  process.env.BETTER_AUTH_URL = publicApiOrigin;
  process.env.WEB_ORIGIN = origin;
  // Synthetic identity-only credentials: the browser intercepts Google navigation.
  process.env.GOOGLE_CLIENT_ID = "browser-fixture-client";
  process.env.GOOGLE_CLIENT_SECRET = "browser-fixture-secret";
  const { AppModule } = await import("../../src/app.module.js");
  const { configureApp } = await import("../../src/app.setup.js");
  const { PrismaService: Prisma } = await import("../../src/database/prisma.service.js");
  const { GravatarService } = await import("../../src/modules/avatars/gravatar.service.js");
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GravatarService)
    .useValue({ resolve: async (email: string) => gravatarImages.get(email) ?? null })
    .compile();
  app = module.createNestApplication({ bodyParser: false, logger: false });
  app.use(
    (
      req: { method: string; url: string; headers: Record<string, string | undefined> },
      res: {
        status: (code: number) => { json: (body: unknown) => void };
        setHeader: (name: string, value: string) => void;
        destroy: () => void;
        statusCode: number;
        once: (event: string, callback: () => void) => void;
      },
      next: () => void,
    ) => {
      if (recordApiTimings || process.env.BROWSER_PERFORMANCE === "1") {
        const start = performance.now();
        res.once("finish", () =>
          apiTimings.push({
            path: routeShape(req.url),
            method: req.method,
            ms: performance.now() - start,
            status: res.statusCode,
          }),
        );
      }
      if (req.method === "GET" && req.url.split("?")[0] === delayedDiscussion?.path) {
        const pending = delayedDiscussion;
        pending.started();
        void pending.released.then(() => {
          if (pending.fail) res.status(503).json({ error: { code: "service_unavailable" } });
          else next();
        });
        return;
      }
      if (req.url === "/api/v1/auth/methods" && googleMethodsDisabled) {
        res.status(200).json({ data: { google: false, passkey: true } });
        return;
      }
      if (req.url === "/api/v1/capture" && failCapture) {
        res.status(503).json({ error: { code: "service_unavailable" } });
        return;
      }
      if (req.url.startsWith("/api/v1/hubs/")) {
        hubReads.push({ path: req.url, token: req.headers["x-link-key"] });
        if (hubMode !== "normal" && !req.url.includes("/collections/")) {
          const fail = () =>
            res
              .status(503)
              .json({ error: { code: "service_unavailable", message: "PRIVATE HUB DETAIL" } });
          if (hubMode === "timeout") setTimeout(fail, 8500);
          else fail();
          return;
        }
      }
      if (req.url.startsWith("/api/v1/discover") && discoverMode !== "normal") {
        if (discoverMode === "empty")
          res.status(200).json({ data: [], meta: { limit: 20, nextCursor: null } });
        else
          res
            .status(503)
            .json({ error: { code: "service_unavailable", message: "PRIVATE INTERNAL DETAIL" } });
      } else next();
    },
  );
  configureApp(app);
  await app.listen(0, "127.0.0.1");
  apiOrigin = await app.getUrl();
  prisma = app.get(Prisma);
  // The shared fixtures make private collections: premium accounts.
  const signed = await signInHubOwner(
    app.getHttpServer(),
    { email: "reader-owner@example.com", name: "Reader" },
    { plan: "premium" },
  );
  owner = signed.headers["set-auth-token"];
  cookie =
    (signed.headers["set-cookie"] as unknown as string[])
      .map((value) => value.split(";")[0])
      .find((value) => value.startsWith("better-auth.session_token=")) ?? "";
  expect(cookie).not.toBe("");
  const ownHub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: signed.body.user.id } });
  hubId = ownHub.id;
  handle = ownHub.handle;
  await prisma.hub.update({
    where: { id: hubId },
    data: {
      name: publicHubName,
      description: "References for curious readers.\nCollected with care.",
    },
  });
  const other = await signInHubOwner(
    app.getHttpServer(),
    { email: "empty-reader@example.com", name: "Other reader" },
    { plan: "premium" },
  );
  const otherToken = other.headers["set-auth-token"];
  otherCookie =
    (other.headers["set-cookie"] as unknown as string[])
      .map((value) => value.split(";")[0])
      .find((value) => value.startsWith("better-auth.session_token=")) ?? "";
  await request(app.getHttpServer())
    .patch(
      `/api/v1/hubs/${(await prisma.hub.findFirstOrThrow({ where: { ownerUserId: other.body.user.id } })).id}`,
    )
    .auth(otherToken, { type: "bearer" })
    .send({ handle: emptyHandle })
    .expect(200);
  await request(app.getHttpServer())
    .post("/api/v1/collections")
    .auth(otherToken, { type: "bearer" })
    .send({ title: "Other private collection", visibility: "private" })
    .expect(201);
  for (let i = 0; i < 23; i++)
    publicIds.push(await create(`Reading collection ${i + 1}`, "public"));
  sourceId = await create(longTitle, "public");
  publicIds.push(sourceId);
  privateId = await create("Private title should never leak");
  targetId = await create("A useful collection", "public");
  await request(app.getHttpServer())
    .post(`/api/v1/collections/${sourceId}/resources/collection`)
    .auth(owner, { type: "bearer" })
    .send({ linkedCollectionId: targetId, position: 0 })
    .expect(201);
  const resources = await request(app.getHttpServer())
    .get(`/api/v1/collections/${sourceId}/resources`)
    .auth(owner, { type: "bearer" })
    .expect(200);
  const referenceResource = resources.body.data.find(
    (item: { linkedCollectionId: string }) => item.linkedCollectionId === targetId,
  );
  await request(app.getHttpServer())
    .patch(`/api/v1/collections/${sourceId}/resources/${referenceResource.id}`)
    .auth(owner, { type: "bearer" })
    .send({ tags: ["reference-tag"], version: referenceResource.version })
    .expect(200);
  capture = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname === "/reference") captureReferer = req.headers.get("referer");
      return new Response("External reference opened");
    },
  });
  // The referrer check opens a local test server, an address the API refuses
  // to save, so this one link is written directly. Titles are resolved from
  // pages (disabled under test); store them as a lookup would.
  const lookedUp = (url: string, title: string) =>
    prisma.linkMetadata.upsert({
      where: { url },
      create: { url, title, state: "ready", fetchedAt: new Date() },
      update: { title, state: "ready", fetchedAt: new Date() },
    });
  const referenceUrl = `http://127.0.0.1:${capture.port}/reference`;
  await prisma.resource.create({
    data: { collectionId: sourceId, kind: "external_link", url: referenceUrl, position: 1 },
  });
  await lookedUp(referenceUrl, "Open the reference");
  for (let position = 2; position < 22; position++) {
    const added = await request(app.getHttpServer())
      .post(`/api/v1/collections/${sourceId}/resources/external`)
      .auth(owner, { type: "bearer" })
      .send({
        url: `https://fixture-links.dev/reference/${position}`,
        position,
        tags: position === 21 ? ["late-page-tag", "reading", "reference"] : [],
      })
      .expect(201);
    await lookedUp(added.body.data.url, `Reference ${position}`);
  }
  // The source's link key outlives a change of setting, so tests that turn it link-only reuse it.
  linkToken = (await setVisibility(sourceId, "link")).linkKey ?? "";
  expect(linkToken).not.toBe("");
  await setVisibility(sourceId, "public");
  const reserved = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = reserved.port;
  await reserved.stop(true);
  webOrigin = `http://127.0.0.1:${port}`;
  web = Bun.spawn(["bun", "server.ts"], {
    cwd: resolve(root, "apps/web"),
    env: {
      ...process.env,
      NODE_ENV: "production",
      API_INTERNAL_ORIGIN: apiOrigin,
      WEB_PORT: String(port),
      WEB_TRUSTED_PROXY_CIDRS: "127.0.0.1",
    },
    stdout: Bun.file(join(directory, "web.log")),
    stderr: Bun.file(join(directory, "web-error.log")),
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (web.exitCode !== null) throw new Error("Web fixture exited before readiness");
    try {
      if ((await fetch(webOrigin, { signal: AbortSignal.timeout(1000) })).ok) break;
    } catch {}
    if (attempt === 99) throw new Error("Web fixture did not become ready");
    await Bun.sleep(100);
  }
  browser = await chromium.launch({
    executablePath: process.env.BROWSER_CHROME_PATH,
    channel: "chromium",
    args: ["--no-sandbox"],
    ignoreDefaultArgs: ["--disable-back-forward-cache"],
  });
}, 60000);

beforeEach(async () => {
  await prisma.requestBudget.deleteMany();
});
afterAll(async () => {
  await browser?.close();
  if (web) {
    web.kill();
    const timer = setTimeout(() => web.kill("SIGKILL"), 2000);
    await web.exited;
    clearTimeout(timer);
  }
  await ingress?.stop(true);
  await directApi?.stop(true);
  await capture?.stop(true);
  // The fixture owns this listener. Native-form fetches can leave pooled HTTP
  // connections after the web child stops; close them before Nest awaits shutdown.
  app?.getHttpServer().closeAllConnections();
  await app?.close();
  if (directory) {
    const output = await readFile(join(directory, "web.log"), "utf8").catch(() => "");
    if (linkToken) expect(output).not.toContain(linkToken);
    await rm(directory, { recursive: true, force: true });
  }
}, 10000);

describe("explore to resource: production browser journey", () => {
  it("introduces the product with working discovery, light on every device", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        for (const theme of ["dark", "light"] as const) {
          await page.emulateMedia({ colorScheme: theme });
          await ready(page, "/");
          await browserExpect(page).toHaveTitle("Ntumie · Good links belong together.");
          await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "light");
          await browserExpect(
            page.getByRole("figure", { name: /^A sample collection labelled/ }),
          ).toBeVisible();
          for (const width of [320, 390, 768, 1280, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            ).toBe(true);
            if (js)
              await page.screenshot({ path: `/tmp/landing-${theme}-${width}.png`, fullPage: true });
          }
          const logo = await page.locator(".wordmark").boundingBox();
          const nav = await page.locator(".bar-end").boundingBox();
          expect(logo && nav && nav.x > logo.x + logo.width + 100).toBeTruthy();
          if (js)
            await page.screenshot({ path: `/tmp/landing-${theme}-desktop.png`, fullPage: true });
          await page.setViewportSize({ width: 390, height: 844 });
          if (js)
            await page.screenshot({ path: `/tmp/landing-${theme}-phone.png`, fullPage: true });
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "200%";
          });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          ).toBe(true);
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "";
          });
        }
        // On a narrow phone the signed-out bar keeps only About and Sign in.
        await page.setViewportSize({ width: 1280, height: 900 });
        await page
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("link", { name: "Discover", exact: true })
          .click();
        await browserExpect(page).toHaveURL(`${origin}/discover`);
        await browserExpect(page.locator("h1")).toHaveText("Discover");
        await page.locator(".wordmark").click();
        await browserExpect(page).toHaveURL(`${origin}/`);
        await page
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("link", { name: "Sign in", exact: true })
          .click();
        await browserExpect(page).toHaveURL(`${origin}/sign-in`);
      } finally {
        await close();
      }
    }
  }, 30000);

  it("reader polish keeps tags, hierarchy and touch controls usable without JavaScript too", async () => {
    const id = await create("A collection with sections and many tags");
    try {
      await prisma.resource.create({
        data: {
          collectionId: id,
          kind: "heading",
          position: 0,
          titleOverride: "Understanding the building blocks",
          sectionDescription:
            "Start with the concepts, then explore each reference at your own pace.",
        },
      });
      const resource = await prisma.resource.create({
        data: {
          collectionId: id,
          kind: "external_link",
          position: 1,
          url: "https://fixture-links.dev/reader-polish",
        },
      });
      await request(app.getHttpServer())
        .patch(`/api/v1/collections/${id}/resources/${resource.id}`)
        .auth(owner, { type: "bearer" })
        .send({ version: 1, tags: Array.from({ length: 8 }, (_, i) => `topic-${i}`) })
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${id}/comments`)
        .auth(owner, { type: "bearer" })
        .send({ body: "A readable discussion beside the references." })
        .expect(201);
      for (const js of [true, false]) {
        const context = await browser.newContext({
          javaScriptEnabled: js,
          hasTouch: true,
          viewport: { width: 390, height: 844 },
          reducedMotion: "reduce",
        });
        const close = await diagnosticContext(context);
        const page = await context.newPage();
        try {
          const [name, ...value] = cookie.split("=");
          await context.addCookies([{ name, value: value.join("="), url: origin }]);
          await ready(page, `/c/${id}`);
          await browserExpect(page.getByRole("heading", { level: 1 })).toHaveText(
            "A collection with sections and many tags",
          );
          await browserExpect(
            page.getByRole("heading", { level: 2, name: "Understanding the building blocks" }),
          ).toBeVisible();
          // A link reads straight through: its title links out, then its site and tags.
          await browserExpect(
            page.getByRole("link", { name: /^https:\/\/fixture-links\.dev\/reader-polish/ }),
          ).toBeVisible();
          // The head shows the three most used tags; "+5 tags" shows them all, without a script too.
          const head = page.locator(".meta-row .tags");
          await browserExpect(head.locator(".tag")).toHaveCount(3);
          await page.getByRole("link", { name: "+5 tags", exact: true }).tap();
          await browserExpect(head.locator(".tag")).toHaveCount(8);
          // A tag narrows the collection and says so; Clear brings it all back.
          await head.getByRole("link", { name: "Show links tagged topic-3" }).tap();
          await browserExpect(
            page.getByRole("status").filter({ hasText: "Showing 1 link tagged topic-3" }),
          ).toBeVisible();
          await page.getByRole("link", { name: "Clear", exact: true }).tap();
          await browserExpect(page.locator(".filter-n")).toHaveCount(0);
          // On a phone the discussion is a sheet from the bar's Discussion.
          await page.locator(".bar .disc-narrow").tap();
          const box = page.getByLabel("Add to the discussion");
          await browserExpect(box).toBeVisible();
          await box.fill("A thought");
          for (const selector of [
            ".comment-filter a",
            ".thread .linkish",
            ".doc-reader .toolbar .btn",
            ".composer .btn",
          ]) {
            const sizes = await page.locator(selector).evaluateAll((elements) =>
              elements
                .filter((el) => el.checkVisibility())
                .map((el) => ({
                  width: el.getBoundingClientRect().width,
                  height: el.getBoundingClientRect().height,
                })),
            );
            expect(sizes.length).toBeGreaterThan(0);
            for (const size of sizes) {
              expect(size.width).toBeGreaterThanOrEqual(44);
              expect(size.height).toBeGreaterThanOrEqual(44);
            }
          }
          if (js)
            await page
              .locator(".composer")
              .getByRole("button", { name: "Cancel", exact: true })
              .tap();
          await page.getByRole("button", { name: "Close the discussion" }).tap();
          for (const width of [320, 390, 768, 1280, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            const discover = page
              .getByRole("navigation", { name: "Main navigation" })
              .getByRole("link", { name: "Discover", exact: true });
            await discover.focus();
            await page.keyboard.press("Shift+Tab");
            await page.keyboard.press("Tab");
            await browserExpect(discover).toBeFocused();
            await browserExpect(discover).toHaveCSS("outline-style", "solid");
            await browserExpect(discover).toBeInViewport();
          }
        } finally {
          await close();
        }
      }
    } finally {
      await prisma.collection.delete({ where: { id } });
    }
  }, 60000);

  it("hides focus rings after a press, and brings them back when focus moves any other way", async () => {
    const { page, close } = await freshPage();
    try {
      await ready(page, "/about");
      const mode = () => page.evaluate(() => document.documentElement.dataset.focusInput ?? null);
      const links = page.locator("header a");
      await links.first().click();
      expect(await mode()).toBe("pointer");
      // Focus moved by a script (or assistive technology) shows its ring.
      await links.nth(1).evaluate((link: HTMLElement) => link.focus());
      expect(await mode()).toBeNull();
      // Returning to the window re-focuses the element it left: not a move.
      await links.first().click();
      expect(await mode()).toBe("pointer");
      await page.evaluate(() => {
        window.dispatchEvent(new Event("blur"));
        document.activeElement?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      });
      expect(await mode()).toBe("pointer");
      // A navigation key always brings rings back.
      await page.keyboard.press("Tab");
      expect(await mode()).toBeNull();
    } finally {
      await close();
    }
  });

  it("lays out home and About with the blue hero card, the labelled sample and the one-line footer", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        for (const path of ["/", "/about"]) {
          await ready(page, path);
          if (path === "/") {
            const sample = page.getByRole("figure", { name: /^A sample collection labelled/ });
            await browserExpect(sample.locator(".anatomy-title")).toHaveText(
              "Starting a kitchen garden",
            );
            await browserExpect(sample.locator(".anatomy-section")).toHaveText([
              "Choosing a spot",
              "Preparing beds",
            ]);
            await browserExpect(sample.locator(".callout")).toHaveCount(4);
          } else {
            await browserExpect(
              page.getByRole("figure", {
                name: "The same links, saved and forgotten, then arranged into a guide with sections and a reason for each",
              }),
            ).toBeVisible();
          }
          for (const [width, height] of [
            [390, 844],
            [1280, 800],
            [1920, 1080],
          ]) {
            await page.setViewportSize({ width, height });
            const bounds = await page.evaluate(() => {
              const band = document.querySelector(".brand-band")?.getBoundingClientRect();
              if (!band) throw new Error("Missing brand layout");
              return { width: document.documentElement.scrollWidth, bandTop: band.top };
            });
            expect(bounds.width).toBeLessThanOrEqual(width);
            // The public footer is one line: the company, then Privacy, Terms, Help and Send
            // feedback, which opens a form.
            const footer = page.getByRole("contentinfo");
            await browserExpect(footer).toContainText("Shikome Technology Limited");
            const legal = footer.getByRole("navigation", { name: "Legal and help" });
            await browserExpect(legal.getByRole("link")).toHaveText(["Privacy", "Terms", "Help"]);
            await browserExpect(
              legal.getByRole("button", { name: "Send feedback", exact: true }),
            ).toBeVisible();
          }
        }
      } finally {
        await close();
      }
    }
  }, 60000);

  it("keeps the wordmark and header at every width, the footer on public pages, and hides an unavailable Google provider", async () => {
    googleMethodsDisabled = true;
    try {
      for (const js of [true, false]) {
        const { page, close } = await freshPage(js);
        try {
          for (const width of [320, 390, 768, 1280, 1440]) {
            await page.emulateMedia({ reducedMotion: "reduce" });
            await page.setViewportSize({ width, height: 900 });
            for (const path of ["/", "/about", "/sign-in"]) {
              await ready(page, path);
              if (path === "/about") {
                await browserExpect(page.locator("h1")).toHaveText(
                  "A guide is more than a pile of links.",
                );
              }
              // The public pages have the one-line footer; sign-in has none.
              await browserExpect(page.getByRole("contentinfo")).toHaveCount(
                path === "/sign-in" ? 0 : 1,
              );
              await browserExpect(page.locator("header .theme-picker")).toHaveCount(0);
              const wordmark = page.locator(".wordmark");
              expect(
                await wordmark.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize)),
              ).toBe(24);
              await browserExpect(
                page.getByRole("button", { name: "Continue with Google" }),
              ).toHaveCount(0);
              expect(
                await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
              ).toBe(false);
              const output = process.env.FOOTER_REVIEW_DIR;
              if (output && js) {
                await mkdir(output, { recursive: true });
                const name = path === "/" ? "home" : path.slice(1);
                await page.screenshot({
                  path: join(output, `${name}-${width}.png`),
                  fullPage: true,
                });
                await page.emulateMedia({ colorScheme: "dark" });
                await page.screenshot({
                  path: join(output, `${name}-dark-${width}.png`),
                  fullPage: true,
                });
                await page.emulateMedia({ colorScheme: "light" });
              }
            }
          }
        } finally {
          await close();
        }
      }
    } finally {
      googleMethodsDisabled = false;
    }
  }, 60000);

  it("connects About through the header, signs its note and reaches Help from the footer", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        await ready(page, "/");
        const main = page.getByRole("navigation", { name: "Main navigation" });
        await main.getByRole("link", { name: "About", exact: true }).click();
        await browserExpect(page).toHaveTitle("About Ntumie · Ntumie");
        await browserExpect(main.getByRole("link", { name: "About", exact: true })).toHaveAttribute(
          "aria-current",
          "page",
        );
        // A note from its maker, signed, with the longer story beside it.
        const note = page.getByRole("region", { name: "A note from me" });
        await browserExpect(note.getByRole("img", { name: "Paul John's signature" })).toBeVisible();
        await browserExpect(
          note.getByRole("link", { name: "Paul John", exact: true }),
        ).toHaveAttribute("href", "https://namestarlit.com");
        await browserExpect(
          note.getByRole("link", { name: /^How Ntumie was made/ }),
        ).toHaveAttribute("href", "https://namestarlit.com/w/ntumie/");
        // Help is in the footer.
        await page
          .getByRole("contentinfo")
          .getByRole("link", { name: "Help", exact: true })
          .click();
        await browserExpect(page).toHaveURL(`${origin}/help`);
      } finally {
        await close();
      }
    }
  }, 60000);

  it("shows the Privacy notice and Terms as drafts, linked to each other and from the footer", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        for (const [path, title, other] of [
          ["/privacy", "Privacy notice", "Terms of service"],
          ["/terms", "Terms of service", "Privacy notice"],
        ] as const) {
          await ready(page, path);
          await browserExpect(page.locator("h1")).toHaveText(title);
          await browserExpect(page).toHaveTitle(`${title} · Ntumie`);
          // A draft until the owner's review: what needs a decision is marked.
          await browserExpect(page.locator(".lg-draft")).toContainText("Draft.");
          expect(await page.locator(".lg-tbc").count()).toBeGreaterThan(5);
          await browserExpect(
            page.locator(".lg-meta").getByRole("link", { name: other }),
          ).toHaveAttribute("href", path === "/privacy" ? "/terms" : "/privacy");
          await browserExpect(
            page.getByRole("contentinfo").getByRole("link", { name: "Privacy", exact: true }),
          ).toHaveAttribute("href", "/privacy");
          for (const width of [390, 1280]) {
            await page.setViewportSize({ width, height: 900 });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
          }
        }
      } finally {
        await close();
      }
    }
  }, 30000);

  it("keeps readiness available for monitoring without a client status page", async () => {
    const api = await request(app.getHttpServer()).get("/api/v1/status").expect(200);
    expect(api.body.data.status).toBe("ready");
    const { page, close } = await freshPage();
    try {
      await ready(page);
      await browserExpect(page.locator(".wordmark")).toHaveAttribute("href", "/");
      await browserExpect(page).toHaveTitle("Discover · Ntumie");
      await browserExpect(
        page
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("link", { name: "Discover", exact: true }),
      ).toHaveAttribute("href", "/discover");
      await browserExpect(page.getByRole("contentinfo")).toHaveCount(0);
      // Away from Landing and About, the + to start a collection takes About's place.
      const nav = page.getByRole("navigation", { name: "Main navigation" });
      await browserExpect(nav.getByRole("link", { name: "About", exact: true })).toHaveCount(0);
      await browserExpect(
        nav.getByRole("link", { name: "Start a collection", exact: true }),
      ).toHaveAttribute("href", "/start");
      await browserExpect(page.locator('a[href="/status"]')).toHaveCount(0);
      const response = await page.goto(`${origin}/status`);
      expect(response?.status()).toBe(404);
    } finally {
      await close();
    }
  }, 15000);

  it("keeps the document across navigation and reauthorizes history", async () => {
    const { page, close } = await freshPage();
    let release = () => {};
    let unpublished = false;
    try {
      await ready(page, `/c/${sourceId}`);
      const documentId = await page.evaluate(() => performance.timeOrigin);
      let started = () => {};
      const waiting = new Promise<void>((resolve) => {
        started = resolve;
      });
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      delayedDocument = { path: `/c/${targetId}`, started, released };
      await page
        .locator(".doc-reader .body")
        .getByRole("link", { name: "A useful collection", exact: true })
        .click();
      await waiting;
      await browserExpect(page.locator("h1")).toHaveText(longTitle);
      await browserExpect(page.locator("h1")).toBeVisible();
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
      delayedDocument = undefined;
      release();
      await browserExpect(page).toHaveURL(`${origin}/c/${targetId}`);
      await browserExpect(page.locator("h1")).toHaveText("A useful collection");
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
      await setVisibility(sourceId, "link");
      unpublished = true;
      await page.goBack();
      await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
      await browserExpect(page.locator(".doc-reader .res")).toHaveCount(0);
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
    } finally {
      delayedDocument = undefined;
      release();
      if (unpublished) await setVisibility(sourceId, "public");
      await close();
    }
  }, 30000);

  it("retains form entries after an uncertain submission and never retries automatically", async () => {
    const { page, close } = await freshPage();
    try {
      await ready(page, "/sign-in");
      const documentId = await page.evaluate(() => performance.timeOrigin);
      const email = "interrupted-sign-in@example.com";
      await page.getByLabel("Email", { exact: true }).fill(email);
      let attempts = 0;
      await page.route("**/forms/email-start", async (route) => {
        attempts++;
        await route.abort("failed");
      });
      await page.locator('form[action="/forms/email-start"]').evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
      await browserExpect(
        page.getByRole("alert").filter({ hasText: "couldn’t confirm" }),
      ).toBeVisible();
      await browserExpect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
      await browserExpect(
        page.getByRole("button", { name: "Continue with email", exact: true }),
      ).toBeEnabled();
      expect(attempts).toBe(1);
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
    } finally {
      await close();
    }
  });

  it("changes appearance immediately and saves forms without replacing the document", async () => {
    const { page, close } = await freshPage();
    try {
      const signed = await signInWithCode(app.getHttpServer(), {
        email: `appearance-${crypto.randomUUID()}@example.com`,
        name: "Appearance reader",
      });
      const sessionCookie = (signed.headers["set-cookie"] as unknown as string[])
        .map((entry) => entry.split(";")[0])
        .find((entry) => entry.startsWith("better-auth.session_token="));
      if (!sessionCookie) throw new Error("Expected browser session cookie");
      const [name, ...value] = sessionCookie.split("=");
      await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      await ready(page, "/settings?section=device");
      const documentId = await page.evaluate(() => performance.timeOrigin);
      const theme = page.locator(".theme-picker");
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/forms/theme", async (route) => {
        await released;
        await route.continue();
      });
      try {
        await theme.getByRole("button", { name: "Dark", exact: true }).click();
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "dark");
        await browserExpect(theme.getByRole("status")).toHaveText("Saving…");
      } finally {
        release();
      }
      await browserExpect(theme.getByRole("status")).toHaveText("Appearance saved.");
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
      const review = process.env.NAVIGATION_REVIEW_DIR;
      if (review) {
        await mkdir(review, { recursive: true });
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: join(review, `appearance-${width}.png`), fullPage: true });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
        }
      }
      await page.unroute("**/forms/theme");
      await page.route("**/forms/theme", (route) =>
        route.fulfill({ status: 503, body: "Unavailable" }),
      );
      await theme.getByRole("button", { name: "Light", exact: true }).click();
      await browserExpect(theme.getByRole("status")).toContainText("Couldn’t save");
      await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
      await page.unroute("**/forms/theme");
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Discover", exact: true })
        .click();
      await browserExpect(page).toHaveURL(`${origin}/discover`);
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentId);
      expect(
        (await page.context().cookies(origin)).find((cookie) => cookie.name === "appearance")
          ?.value,
      ).toBe("dark");
      // A native form's cookie-bearing sign-out continuation now stays in-document.
      const currentDocument = await page.evaluate(() => performance.timeOrigin);
      await page.getByRole("button", { name: /^Your account/ }).click();
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await browserExpect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
      await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "light");
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(currentDocument);
    } finally {
      await close();
    }
  }, 30000);

  it("browses public hubs as anonymous, owner and another user without private data", async () => {
    for (const session of [undefined, cookie, otherCookie]) {
      const { page, close } = await freshPage();
      try {
        await page.setViewportSize({ width: 390, height: 844 });
        if (session) {
          const [name, ...value] = session.split("=");
          await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
        }
        await ready(page, `/@${handle}?s=discovery-must-ignore-this`);
        await browserExpect(page.locator("h1")).toHaveText(publicHubName);
        await browserExpect(page).toHaveTitle(`${publicHubName} · Ntumie`);
        // The banner names the hub by its handle only (prototype), never its owner.
        await browserExpect(page.locator(".banner-by")).toHaveText(`@${handle}`);
        await browserExpect(page.locator(".banner-stats")).toContainText("25 collections");
        await browserExpect(page.locator(".banner time")).toHaveCount(0);
        await browserExpect(page.locator(".banner")).not.toContainText("Created");
        await browserExpect(page.locator(".banner")).not.toContainText("Updated");
        if (!session)
          await page.screenshot({ path: "/tmp/public-hub-metadata-mobile.png", fullPage: true });
        await browserExpect(
          page.getByText("References for curious readers.", { exact: false }),
        ).toBeVisible();
        await browserExpect(page.locator(".collection-item")).toHaveCount(20);
        const more = page.getByRole("link", { name: "Show more collections", exact: true });
        await more.focus();
        await more.press("Enter");
        await browserExpect(page.locator(".collection-item")).toHaveCount(25);
        await browserExpect(
          page.getByRole("link", { name: "All collections loaded" }),
        ).toBeFocused();
        await browserExpect(page.locator('p[aria-live="polite"]')).toHaveText(
          "5 more collections loaded.",
        );
        await browserExpect(page.locator("body")).not.toContainText("Private title");
        await browserExpect(page.locator("body")).not.toContainText("Other private");
        await browserExpect(
          page.getByRole("link", { name: "A useful collection", exact: true }),
        ).toHaveCount(1);
        await browserExpect(
          page.getByRole("link", { name: longTitle, exact: true }),
        ).toHaveAttribute("href", `/c/${sourceId}`);
        // A hub with no public collection opens for everyone, saying so; to the
        // people in it, it says where its first public collection will show.
        await ready(page, `/@${emptyHandle}`);
        // A first hub is named for the first word of its owner's name.
        await browserExpect(page.locator("h1")).toHaveText("Other's collections");
        await browserExpect(page.locator(".home-empty-card")).toContainText(
          session === otherCookie
            ? "Nothing here yet. The hub's first public collection shows here."
            : "No public collections yet.",
        );
        await browserExpect(page.locator(".collection-item")).toHaveCount(0);
        await browserExpect(page.locator("body")).not.toContainText("Other private");
        if (!session) {
          for (const colorScheme of ["light", "dark"] as const) {
            await page.emulateMedia({ colorScheme });
            for (const width of [390, 1280]) {
              await page.setViewportSize({ width, height: 900 });
              expect(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
              ).toBe(true);
              await page.screenshot({ path: `/tmp/hub-empty-${colorScheme}-${width}.png` });
            }
          }
        }
        expect(
          hubReads
            .filter((read) => !read.path.includes("/collections/"))
            .every((read) => !read.token && !read.path.includes("k=")),
        ).toBe(true);
      } finally {
        await close();
      }
    }
  }, 30000);

  it("pages and sorts a hub's page at stable and handle addresses, with the way back for its owner", async () => {
    const { page, close } = await freshPage(false);
    try {
      const [name, ...value] = cookie.split("=");
      await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      for (const sort of ["updated", "name"] as const) {
        const query = sort === "name" ? "?sort=name" : "";
        const first = await request(app.getHttpServer())
          .get(`/api/v1/hubs/${hubId}${query}`)
          .expect(200);
        const cursor = first.body.meta.nextCursor;
        expect(cursor).toBeTruthy();
        const second = await request(app.getHttpServer())
          .get(
            `/api/v1/hubs/${hubId}?${sort === "name" ? "sort=name&" : ""}cursor=${encodeURIComponent(cursor)}`,
          )
          .expect(200);
        for (const path of [`/h/${hubId}`, `/@${handle}`]) {
          await ready(
            page,
            `${path}?${sort === "name" ? "sort=name&" : ""}cursor=${encodeURIComponent(cursor)}`,
          );
          // Its owner sees it as visitors do, with the way back to Your home.
          await browserExpect(page.getByRole("link", { name: "Back to your hub" })).toHaveAttribute(
            "href",
            "/home",
          );
          await browserExpect(page.locator(".visit-note")).toHaveText(
            "You're seeing your hub as visitors do.",
          );
          await browserExpect(page.locator(".collection-item")).toHaveCount(
            second.body.data.collections.length,
          );
          await browserExpect(page.locator(".collection-item").first()).toContainText(
            second.body.data.collections[0].title,
          );
          await browserExpect(page.locator("#home-sort")).toHaveValue(sort);
        }
      }
      await ready(page, `/h/${hubId}?sort=name`);
      const more = page.getByRole("link", { name: "Show more collections", exact: true });
      await browserExpect(more).toHaveAttribute("href", /sort=name/);
      await more.click();
      await browserExpect(page.locator(".banner")).toBeVisible();
      await browserExpect(page.locator("body")).not.toContainText("Private title");
    } finally {
      await close();
    }
  }, 30000);

  it("omits public hub attribution when the owner has no name", async () => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "reader-owner@example.com" },
    });
    const { page, close } = await freshPage(false);
    try {
      for (const name of ["", "   "]) {
        await prisma.user.update({ where: { id: user.id }, data: { name } });
        for (const path of [`/h/${hubId}`, `/@${handle}`]) {
          await ready(page, path);
          await browserExpect(page.locator("h1")).toHaveText(publicHubName);
          await browserExpect(page.locator(".banner-by")).toHaveText(`@${handle}`);
          await browserExpect(page.locator("body")).not.toContainText(user.email);
        }
      }
    } finally {
      await prisma.user.update({ where: { id: user.id }, data: { name: user.name } });
      await close();
    }
  }, 15000);

  it("[critical] follows hub, ID collection URL, reference and external resource with keyboard, narrow widths and no JavaScript", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        await ready(page, `/@${handle}`);
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          ).toBe(true);
        }
        if (js) {
          await page.screenshot({ path: "/tmp/w3-hub-desktop.png" });
          await page.setViewportSize({ width: 390, height: 844 });
          await page.screenshot({ path: "/tmp/w3-hub-phone.png" });
        } else {
          await page.getByRole("link", { name: "Show more collections", exact: true }).click();
          await browserExpect(page.locator(".collection-item")).toHaveCount(5);
          await ready(page, `/@${handle}`);
        }
        const collection = page.getByRole("link", { name: longTitle, exact: true });
        await collection.focus();
        await collection.press("Enter");
        await browserExpect(page).toHaveURL(new RegExp(`/c/${sourceId}(\\?|$)`));
        await browserExpect(page.locator("h1")).toHaveText(longTitle);
        await page.reload();
        await browserExpect(page.locator(".doc-reader .res")).toHaveCount(22);
        if (js) {
          await page.emulateMedia({ reducedMotion: "reduce" });
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "200%";
          });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          ).toBe(true);
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "";
          });
        }
        await page
          .locator(".doc-reader .body")
          .getByRole("link", { name: "A useful collection", exact: true })
          .click();
        await browserExpect(page).toHaveURL(new RegExp(`/c/${targetId}(\\?|$)`));
        await browserExpect(page.locator("h1")).toHaveText("A useful collection");
        // The byline names the hub; it opens the hub's page.
        await page.locator(".doc-reader .byline .hub-link").click();
        await page.locator("main").getByRole("link", { name: longTitle }).first().click();
        const popupPromise = page.waitForEvent("popup");
        await page
          .getByRole("link", { name: "Open the reference (opens in a new tab)", exact: true })
          .click();
        const popup = await popupPromise;
        await browserExpect(popup.locator("body")).toHaveText("External reference opened");
        expect(captureReferer).toBeNull();
        await browserExpect(page).toHaveURL(new RegExp(`/c/${sourceId}(\\?|$)`));
        await popup.close();
      } finally {
        await close();
      }
    }
  }, 40000);

  it("keeps hub continuation context through throttling, timeout, duplicates and invalid cursors", async () => {
    const { page, close } = await freshPage();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await ready(page, `/@${handle}`);
      const pattern = `**/api/v1/hubs/${hubId}?**`;
      await page.route(
        pattern,
        (route) =>
          route.fulfill({
            status: 429,
            headers: { ...apiResponseHeaders(), "Retry-After": "1" },
            json: { error: { code: "too_many_requests", message: "PRIVATE RAW ERROR" } },
          }),
        { times: 1 },
      );
      await page.getByRole("link", { name: "Show more collections", exact: true }).click();
      await browserExpect(page.getByRole("button", { name: /Try again in/ })).toBeDisabled();
      await browserExpect(page.locator(".collection-item")).toHaveCount(20);
      await page.route(
        pattern,
        async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 11000));
          await route.abort().catch(() => {});
        },
        { times: 1 },
      );
      await page.getByRole("button", { name: "Try again", exact: true }).click();
      await browserExpect(
        page.getByText("Couldn't load more. Your current results are still here."),
      ).toBeVisible({ timeout: 12000 });
      await browserExpect(page.locator(".collection-item")).toHaveCount(20);
      await page.route(
        pattern,
        async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          body.data.collections.push(body.data.collections[0]);
          await route.fulfill({ response, json: body });
        },
        { times: 1 },
      );
      await page.getByRole("button", { name: "Try again", exact: true }).click();
      await browserExpect(page.locator(".collection-item")).toHaveCount(25);
      await browserExpect(page.locator('p[aria-live="polite"]')).toHaveText(
        "5 more collections loaded.",
      );
      await ready(page, `/@${handle}`);
      await page.route(
        pattern,
        (route) =>
          route.fulfill({
            headers: apiResponseHeaders(),
            status: 400,
            json: { error: { code: "invalid_cursor" } },
          }),
        { times: 1 },
      );
      await page.getByRole("link", { name: "Show more collections", exact: true }).click();
      await page.getByRole("link", { name: "Reload list", exact: true }).click();
      expect(new URL(page.url()).pathname).toBe(`/@${handle}`);
      await browserExpect(page.locator(".collection-item")).toHaveCount(20);
      await ready(page, `/@${handle}?cursor=invalid`);
      await browserExpect(page.locator("h1")).toHaveText("This list has changed.");
      await page.getByRole("link", { name: "Reload collections", exact: true }).click();
      expect(new URL(page.url()).pathname).toBe(`/@${handle}`);
      // The reader reads the whole collection; an old page cursor in its address is ignored.
      await ready(page, `/c/${sourceId}?cursor=invalid`);
      await browserExpect(page.locator("h1")).toHaveText(longTitle);
      await browserExpect(page.locator(".doc-reader .res")).toHaveCount(22);
    } finally {
      await close();
    }
  }, 30000);

  it("keeps one collection address after handle and title renames, with no pretty aliases", async () => {
    const { page, close } = await freshPage();
    const renamed = "renamed-reader";
    async function renameTitle(title: string) {
      const current = await request(app.getHttpServer())
        .get(`/api/v1/collections/${sourceId}`)
        .auth(owner, { type: "bearer" })
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/api/v1/collections/${sourceId}`)
        .auth(owner, { type: "bearer" })
        .send({ title, version: current.body.data.version })
        .expect(200);
    }
    try {
      await ready(page, `/c/${sourceId}`);
      await request(app.getHttpServer())
        .patch(`/api/v1/hubs/${hubId}`)
        .auth(owner, { type: "bearer" })
        .send({ handle: renamed })
        .expect(200);
      await renameTitle("Renamed reading guide");
      await ready(page, `/@${renamed}`);
      await browserExpect(
        page.getByRole("link", { name: "Renamed reading guide", exact: true }),
      ).toHaveAttribute("href", `/c/${sourceId}`);
      await ready(page, `/c/${sourceId}`);
      await browserExpect(page.locator("h1")).toHaveText("Renamed reading guide");
      // The reader names the hub (sidebar), linked by its stable ID.
      await browserExpect(page.locator(".doc-reader .byline .hub-link")).toHaveAttribute(
        "href",
        `/h/${hubId}`,
      );
      for (const path of [`/@${handle}/reading-guide`, `/@${renamed}/reading-guide`]) {
        const response = await page.goto(`${origin}${path}`);
        expect(response?.status()).toBe(404);
        await browserExpect(page.locator("h1")).toHaveText("This page isn't available.");
      }
    } finally {
      await prisma.hubHandleReservation.delete({ where: { handle } });
      await prisma.hub.update({ where: { id: hubId }, data: { handleChangedAt: null } });
      await prisma.hub.update({ where: { id: hubId }, data: { handle } });
      await renameTitle(longTitle);
      await close();
    }
  }, 20000);

  it("fails safely for invalid routes and hub lookup failures, retaining authorized ID reading", async () => {
    const { page, close } = await freshPage();
    try {
      for (const path of ["/@missing-reader", "/@ab", "/@bad%2Fhandle"]) {
        await ready(page, path);
        await browserExpect(page.locator("h1")).toHaveText("Not available");
        await browserExpect(page.locator(".feedback p").first()).toContainText(
          "This hub isn't available, or it doesn't exist.",
        );
      }
      for (const path of [
        `/@${handle}/private-reading`,
        `/@${handle}/missing`,
        `/@${emptyHandle}/reading-guide`,
        `/@${handle}/bad%2Fslug`,
        "/not-a-page",
        "/unrelated/reading-guide",
        `/c/${sourceId}/useful-collection`,
      ]) {
        const response = await page.goto(`${origin}${path}`);
        expect(response?.status()).toBe(404);
        await browserExpect(page.locator("h1")).toHaveText("This page isn't available.");
        await browserExpect(page.locator("body")).not.toContainText("Private title");
      }
      hubMode = "failure";
      await ready(page, `/@${handle}`);
      await browserExpect(page.locator("h1")).toHaveText("We couldn't load this page.");
      await browserExpect(page.locator("body")).not.toContainText(longTitle);
      await browserExpect(page.locator("body")).not.toContainText("PRIVATE HUB DETAIL");
      await ready(page, `/c/${sourceId}`);
      await browserExpect(page.locator("h1")).toHaveText(longTitle);
      // The reader does not depend on the hub page read; its outline names the hub.
      await browserExpect(page.locator(".doc-reader .res").first()).toBeVisible();
      hubMode = "timeout";
      await ready(page, `/@${handle}`);
      await browserExpect(page.locator("h1")).toHaveText("We couldn't load this page.");
      hubMode = "normal";
      await page.getByRole("button", { name: "Try again", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText(publicHubName);
    } finally {
      hubMode = "normal";
      await close();
    }
  }, 25000);

  it("revalidates collection history and scopes shared access away from public hub discovery", async () => {
    const { page, close } = await freshPage();
    try {
      await ready(page, `/c/${sourceId}`);
      await page.locator(".doc-reader .byline .hub-link").click();
      await browserExpect(page).toHaveURL(new RegExp(`/h/${hubId}`));
      await setVisibility(sourceId, "link");
      await page.goBack();
      await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
      await ready(page, `/c/${sourceId}?k=${linkToken}`);
      await browserExpect(page.locator("h1")).toHaveText(longTitle);
      await browserExpect(page.locator(".doc-reader .byline .hub-link")).toHaveAttribute(
        "href",
        `/h/${hubId}`,
      );
      expect(
        hubReads
          .filter((read) => !read.path.includes("/collections/"))
          .every((read) => !read.token && !read.path.includes("k=")),
      ).toBe(true);
      await page
        .locator(".doc-reader .body")
        .getByRole("link", { name: "A useful collection", exact: true })
        .click();
      await browserExpect(page.locator("h1")).toHaveText("A useful collection");
      expect(new URL(page.url()).searchParams.get("k")).toBeNull();
      const previousToken = linkToken;
      const reset = await request(app.getHttpServer())
        .post(`/api/v1/collections/${sourceId}/link/reset`)
        .auth(owner, { type: "bearer" })
        .expect(201);
      linkToken = reset.body.data.linkKey;
      await ready(page, `/c/${sourceId}?k=${previousToken}`);
      await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
      await ready(page, `/@${handle}`);
      await browserExpect(page.getByRole("link", { name: longTitle, exact: true })).toHaveCount(0);
    } finally {
      await setVisibility(sourceId, "public");
      await close();
    }
  }, 20000);

  it("isolates SSR client budgets and refuses forged source attribution", async () => {
    const key = (source: string) =>
      requestBudgetKey("read", source, process.env.BETTER_AUTH_SECRET ?? "");
    const first = "127.0.0.2";
    const second = "127.0.0.3";
    expect(await documentFrom(first)).toContain("collection-item");
    expect(await documentFrom(second)).toContain("collection-item");
    expect(await prisma.requestBudget.findUnique({ where: { key: key(first) } })).toMatchObject({
      count: 1,
    });
    expect(await prisma.requestBudget.findUnique({ where: { key: key(second) } })).toMatchObject({
      count: 1,
    });
    await prisma.requestBudget.update({ where: { key: key(first) }, data: { count: 300 } });
    const denied = await documentFrom(first, {
      "x-forwarded-for": second,
      "x-web-read-source": "forged-proof",
    });
    expect(denied).not.toContain("collection-item");
    expect(await documentFrom(second)).toContain("collection-item");
    expect(await prisma.requestBudget.findUnique({ where: { key: key(second) } })).toMatchObject({
      count: 2,
    });
    // A trusted ingress can append its actual source, but an arbitrary leftmost
    // header still cannot impersonate another visitor.
    expect(
      await documentFrom("127.0.0.1", { "x-forwarded-for": `${second}, ${first}` }),
    ).not.toContain("collection-item");
    await prisma.requestBudget.deleteMany();
    await request(app.getHttpServer())
      .get("/api/v1/discover")
      .set("x-web-read-source", "forged-proof")
      .expect(200);
    const direct = await prisma.requestBudget.findFirstOrThrow();
    await prisma.requestBudget.update({ where: { key: direct.key }, data: { count: 300 } });
    await request(app.getHttpServer())
      .get("/api/v1/discover")
      .set("x-web-read-source", "different-forged-proof")
      .set("x-forwarded-for", second)
      .expect(429);
  });

  it("lays Discover out as cards that scroll with the page and show more on request", async () => {
    const { page, close } = await freshPage();
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await ready(page);
      const cards = page.locator(".collection-item");
      // Every card of the first page shows, two to a row; the page scrolls.
      await browserExpect(cards).toHaveCount(20);
      const [first, second] = await Promise.all([
        cards.nth(0).boundingBox(),
        cards.nth(1).boundingBox(),
      ]);
      expect(first?.y).toBe(second?.y);
      expect(await page.getByRole("button", { name: "Next", exact: true }).count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(
        true,
      );
      await page.screenshot({ path: "/tmp/discover-cards-desktop.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      const [narrowFirst, narrowSecond] = await Promise.all([
        cards.nth(0).boundingBox(),
        cards.nth(1).boundingBox(),
      ]);
      expect(narrowSecond?.y ?? 0).toBeGreaterThan(narrowFirst?.y ?? 0);
      await page.getByRole("link", { name: "Show more collections", exact: true }).click();
      await browserExpect(cards).toHaveCount(25);
      await page.screenshot({ path: "/tmp/discover-cards-phone.png" });
    } finally {
      await close();
    }
  }, 20000);

  it("loads more, keeps focus, supports no-JavaScript continuation and renders safe empty state", async () => {
    const { page, close } = await freshPage();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await ready(page);
      await browserExpect(page.locator(".collection-item")).toHaveCount(20);
      const more = page.getByRole("link", { name: "Show more collections", exact: true });
      await more.focus();
      await more.press("Enter");
      await browserExpect(page.locator(".collection-item")).toHaveCount(25);
      await browserExpect(page.getByRole("link", { name: "All collections loaded" })).toBeFocused();
      await browserExpect(page.locator('p[aria-live="polite"]')).toHaveText(
        "5 more collections loaded.",
      );
      await page.goto(`${origin}/discover?cursor=invalid`);
      await browserExpect(page.locator("h1")).toHaveText("This list has changed.");
    } finally {
      await close();
    }
    const plain = await freshPage(false);
    try {
      await ready(plain.page);
      await plain.page.getByRole("link", { name: "Show more collections", exact: true }).click();
      await browserExpect(plain.page.locator(".collection-item")).toHaveCount(5);
      // Without a script the reader shows the whole collection too.
      await ready(plain.page, `/c/${sourceId}`);
      await browserExpect(plain.page.locator(".doc-reader .res")).toHaveCount(22);
    } finally {
      await plain.close();
    }
  }, 20000);

  it("reads the whole collection as one document, its links blue and underlined, at every width", async () => {
    const { page, close } = await freshPage();
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const width of [390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await ready(page, `/c/${sourceId}`);
        // Every link is on the page at once: no pages, no Load more.
        const links = page.locator(".doc-reader .res");
        await browserExpect(links).toHaveCount(22);
        await browserExpect(
          page.getByRole("link", { name: /More resources|Load more/ }),
        ).toHaveCount(0);
        const title = page.locator(".doc-reader .res-a").first();
        expect(await title.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe(
          "underline",
        );
        const blue = await title.evaluate((el) => getComputedStyle(el).color);
        await title.focus();
        expect(await title.evaluate((el) => getComputedStyle(el).color)).toBe(blue);
        expect(await title.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.screenshot({
          path: join(process.env.BROWSER_ARTIFACT_DIR ?? "/tmp", `resource-reader-${width}.png`),
        });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      }
    } finally {
      await close();
    }
  }, 30000);

  it("reads collection references, wraps at all target widths and supports keyboard navigation", async () => {
    const { page, close } = await freshPage();
    try {
      await ready(page, `/c/${sourceId}`);
      await browserExpect(page.locator(".doc-reader .res")).toHaveCount(22);
      // The head shows the three most used tags of the whole collection, then "+1 tag".
      await browserExpect(page.locator(".meta-row .tags .tag")).toHaveCount(3);
      await browserExpect(page.getByRole("link", { name: "+1 tag", exact: true })).toBeVisible();
      await browserExpect(page.locator(".doc-reader .body")).toContainText("late-page-tag");
      for (const width of [320, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await page.screenshot({ path: `/tmp/collection-tag-preview-${width}.png` });
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "";
      });
      const contrast = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        const probe = document.createElement("span");
        document.body.appendChild(probe);
        const luminance = (token: string) => {
          probe.style.color = `var(${token})`;
          ctx.fillStyle = getComputedStyle(probe).color;
          ctx.fillRect(0, 0, 1, 1);
          const rgb = Array.from(ctx.getImageData(0, 0, 1, 1).data)
            .slice(0, 3)
            .map((value) => {
              const v = value / 255;
              return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
            });
          return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
        };
        const previous = document.documentElement.dataset.theme;
        try {
          return ["light", "dark"].flatMap((theme) => {
            document.documentElement.dataset.theme = theme;
            return [
              ["--color-ink", "--color-canvas"],
              ["--color-muted", "--color-surface"],
              // ADR-0067: blue text uses link; primary is a fill under on-primary text.
              ["--color-link", "--color-canvas"],
              ["--color-on-primary", "--color-primary"],
            ].map(([fg, bg]) => {
              const a = luminance(fg),
                b = luminance(bg);
              return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            });
          });
        } finally {
          document.documentElement.dataset.theme = previous ?? "system";
          probe.remove();
        }
      });
      expect(contrast.every((ratio) => ratio >= 4.5)).toBe(true);
      await page.screenshot({ path: "/tmp/w3-reader-desktop.png", fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: "/tmp/w3-reader-phone.png", fullPage: true });
      await browserExpect(
        page.locator(".doc-reader .body").getByText("reference-tag", { exact: true }),
      ).toBeVisible();
      await page
        .locator(".doc-reader .body")
        .getByRole("link", { name: "A useful collection", exact: true })
        .click();
      await browserExpect(page.locator("h1")).toHaveText("A useful collection");
      await browserExpect(page.getByText("No links in this collection yet.")).toBeVisible();
      await ready(page, `/c/${sourceId}`);
      const popupPromise = page.waitForEvent("popup");
      await page
        .getByRole("link", { name: "Open the reference (opens in a new tab)", exact: true })
        .click();
      const popup = await popupPromise;
      await browserExpect(popup.locator("body")).toHaveText("External reference opened");
      expect(captureReferer).toBeNull();
      await browserExpect(page).toHaveURL(new RegExp(`/c/${sourceId}(\\?|$)`));
      await popup.close();
    } finally {
      await close();
    }
  }, 20000);

  it("handles continuation failures and Retry-After without losing existing results", async () => {
    const { page, close } = await freshPage();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await ready(page);
      await page.route(
        "**/api/v1/discover?**",
        (route) =>
          route.fulfill({
            status: 429,
            headers: {
              ...apiResponseHeaders(),
              "Retry-After": "1",
              "content-type": "application/json",
            },
            body: JSON.stringify({
              error: { code: "too_many_requests", message: "PRIVATE RAW ERROR" },
            }),
          }),
        { times: 1 },
      );
      await page.getByRole("link", { name: "Show more collections", exact: true }).click();
      await browserExpect(page.locator(".collection-item")).toHaveCount(20);
      await browserExpect(page.getByRole("button", { name: /Try again in/ })).toBeDisabled();
      await browserExpect(page.locator("body")).not.toContainText("PRIVATE RAW ERROR");
      await page.getByRole("button", { name: "Try again", exact: true }).click();
      await browserExpect(page.locator(".collection-item")).toHaveCount(25);
    } finally {
      await close();
    }
  }, 15000);

  it("renders guide headings and unavailable references without exposing private targets", async () => {
    const guideId = await create("An independent guide", "public");
    const { page, close } = await freshPage();
    try {
      const first = await request(app.getHttpServer())
        .post(`/api/v1/collections/${guideId}/resources/collection`)
        .auth(owner, { type: "bearer" })
        .send({ linkedCollectionId: privateId, position: 0 })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${guideId}/resources/heading`)
        .auth(owner, { type: "bearer" })
        .send({
          title: "Getting started",
          firstItemId: first.body.data.id,
          firstItemVersion: first.body.data.version,
        })
        .expect(201);
      await ready(page, `/c/${guideId}`);
      await browserExpect(
        page.getByRole("heading", { name: "Getting started", exact: true }),
      ).toBeVisible();
      // A reference the reader can't open says so, naming nothing.
      await browserExpect(
        page.getByText("A collection you can't open", { exact: true }),
      ).toBeVisible();
      await browserExpect(page.locator("main")).not.toContainText("Private title");
      await browserExpect(page.locator(`main a[href="/c/${privateId}"]`)).toHaveCount(0);
      const [name, ...value] = cookie.split("=");
      await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      await ready(page, `/c/${guideId}`);
      await browserExpect(
        page
          .locator(".doc-reader .body")
          .getByRole("link", { name: "Private title should never leak", exact: true }),
      ).toHaveAttribute("href", `/c/${privateId}`);
    } finally {
      await request(app.getHttpServer())
        .delete(`/api/v1/collections/${guideId}`)
        .auth(owner, { type: "bearer" })
        .expect(200);
      await close();
    }
  }, 20000);

  it("explains unavailable collections and returns signed-out readers after sign-in", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        await page.setViewportSize({ width: 390, height: 844 });
        for (const path of [`/c/${privateId}?k=expired-token`, `/c/${privateId}`]) {
          await ready(page, path);
          const feedback = page.locator("main .feedback");
          await browserExpect(feedback).toContainText("It may be private or no longer exist.");
          await browserExpect(feedback).not.toContainText("Private title");
          await browserExpect(
            feedback.getByRole("link", { name: "Sign in", exact: true }),
          ).toHaveAttribute("href", `/sign-in?${new URLSearchParams({ returnTo: path })}`);
          if (js && path.startsWith("/c/"))
            await page.screenshot({
              path: "/tmp/unavailable-collection-signed-out.png",
              fullPage: true,
            });
          await feedback.getByRole("link", { name: "Sign in", exact: true }).click();
          await browserExpect(
            page.locator('form[action="/forms/email-start"] input[name="returnTo"]'),
          ).toHaveValue(path);
          await browserExpect(
            page.locator('form[action="/forms/google-start"] input[name="returnTo"]'),
          ).toHaveValue(path);
        }
        const [name, ...value] = otherCookie.split("=");
        await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
        await ready(page, `/c/${privateId}`);
        await browserExpect(page.locator("main .feedback")).toContainText(
          "It may be private or no longer exist.",
        );
        await browserExpect(
          page.locator("main").getByRole("link", { name: "Sign in", exact: true }),
        ).toHaveCount(0);
        await browserExpect(
          page.getByRole("link", { name: "Discover collections", exact: true }),
        ).toBeVisible();
        if (js)
          await page.screenshot({ path: "/tmp/unavailable-collection-mobile.png", fullPage: true });
      } finally {
        await close();
      }
    }
  }, 25000);

  it("keeps hidden/missing/malformed collections equivalent and clears history after a collection stops being public", async () => {
    const { page, close } = await freshPage();
    try {
      for (const id of [privateId, crypto.randomUUID(), "invalid"]) {
        await ready(page, `/c/${id}`);
        await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
        await browserExpect(page.locator("body")).not.toContainText("Private title");
      }
      await ready(page, `/c/${sourceId}`);
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Discover", exact: true })
        .click();
      await setVisibility(sourceId, "link");
      await page.goBack();
      await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
    } finally {
      await setVisibility(sourceId, "public");
      await close();
    }
  }, 20000);

  it("keeps reference navigation independent of the source link key", async () => {
    await setVisibility(sourceId, "link");
    const { page, close } = await freshPage();
    try {
      await ready(page, `/c/${sourceId}?k=${linkToken}`);
      await browserExpect(
        page
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("link", { name: "Discover", exact: true }),
      ).toHaveAttribute("href", "/discover");
      expect(
        await page
          .getByRole("link", { name: "Open the reference (opens in a new tab)", exact: true })
          .getAttribute("href"),
      ).not.toContain(linkToken);
      await browserExpect(
        page.locator(".doc-reader .body").getByText("reference-tag", { exact: true }),
      ).toBeVisible();
      await page
        .locator(".doc-reader .body")
        .getByRole("link", { name: "A useful collection", exact: true })
        .click();
      await browserExpect(page.locator("h1")).toHaveText("A useful collection");
      expect(new URL(page.url()).searchParams.get("k")).toBeNull();
      const previousToken = linkToken;
      const reset = await request(app.getHttpServer())
        .post(`/api/v1/collections/${sourceId}/link/reset`)
        .auth(owner, { type: "bearer" })
        .expect(201);
      linkToken = reset.body.data.linkKey;
      await page.reload();
      await browserExpect(page.locator("h1")).toHaveText("A useful collection");
      await ready(page, `/c/${sourceId}?k=${previousToken}`);
      await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
      expect(
        await page.evaluate(
          () => Object.keys(localStorage).length + Object.keys(sessionStorage).length,
        ),
      ).toBe(0);
    } finally {
      await setVisibility(sourceId, "public");
      await close();
    }
  }, 15000);

  it("[critical] issues a real browser cookie and prevents cross-user/expired-session restoration", async () => {
    const { page, close } = await freshPage();
    try {
      await ready(page);
      const email = "reader-owner@example.com";
      expect(
        await page.evaluate(
          async (value) =>
            (
              await fetch(`${document.documentElement.dataset.apiOrigin}/api/v1/auth/code/send`, {
                credentials: "include",
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: value }),
              })
            ).status,
          email,
        ),
      ).toBe(200);
      const row = await prisma.emailOutbox.findFirstOrThrow({
        where: {
          recipientKey: emailKey(emailConfig().suppressionSecret, "recipient", email),
          state: "pending",
        },
        orderBy: { createdAt: "desc" },
      });
      const code = unseal(row.payload ?? "", process.env.BETTER_AUTH_SECRET ?? "").text.match(
        /^\d{6}$/m,
      )?.[0];
      expect(
        await page.evaluate(
          async (body) =>
            (
              await fetch(`${document.documentElement.dataset.apiOrigin}/api/v1/auth/code/verify`, {
                credentials: "include",
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              })
            ).status,
          { email, code },
        ),
      ).toBe(200);
      await ready(page, `/c/${privateId}`);
      await browserExpect(page.locator("h1")).toHaveText("Private title should never leak");
      const other = await freshPage();
      try {
        await ready(other.page, `/c/${privateId}`);
        await browserExpect(other.page.locator("h1")).toHaveText(
          "This collection isn't available.",
        );
      } finally {
        await other.close();
      }
      await ready(page, `/c/${privateId}`);
      await browserExpect(page.locator("h1")).toHaveText("Private title should never leak");
      await prisma.session.updateMany({ data: { expiresAt: new Date(0) } });
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Discover", exact: true })
        .click();
      await browserExpect(page).toHaveURL(`${origin}/discover`);
      await page.goBack();
      await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
      await ready(page, `/c/${privateId}`);
      await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
    } finally {
      await close();
    }
  }, 20000);

  it("shows complete empty and unavailable states without leaking remote errors", async () => {
    const { page, close } = await freshPage();
    try {
      discoverMode = "empty";
      await ready(page);
      await browserExpect(page.getByText("No public collections yet.")).toBeVisible();
      discoverMode = "failure";
      await page.reload();
      await browserExpect(page.locator("h1")).toHaveText("We couldn't load this page.");
      await browserExpect(page.locator("body")).not.toContainText("PRIVATE INTERNAL DETAIL");
      discoverMode = "normal";
      await page.getByRole("button", { name: "Try again", exact: true }).click();
      await browserExpect(page.locator(".collection-item")).toHaveCount(20);
    } finally {
      discoverMode = "normal";
      await close();
    }
  }, 15000);

  it("rejects unsafe cookie requests independent of body type, origin absence and bearer headers", async () => {
    const signed = await signInHubOwner(app.getHttpServer(), { email: "csrf-reader@example.com" });
    const token = signed.headers["set-auth-token"];
    const session = (signed.headers["set-cookie"] as unknown as string[])
      .map((value) => value.split(";")[0])
      .join("; ");
    for (const sentOrigin of [undefined, "null", "https://untrusted.example"]) {
      for (const type of ["application/json", "multipart/form-data; boundary=fixture"]) {
        const req = request(app.getHttpServer())
          .post("/api/v1/imports")
          .set("Cookie", session)
          .set("Content-Type", type)
          .auth(token, { type: "bearer" });
        if (sentOrigin) req.set("Origin", sentOrigin);
        await req.send(type === "application/json" ? "{}" : "--fixture--").expect(403);
      }
      const req = request(app.getHttpServer())
        .post(`/api/v1/collections/${privateId}/link/reset`)
        .set("Cookie", session);
      if (sentOrigin) req.set("Origin", sentOrigin);
      await req.expect(403);
    }
    // Trusted cookie and cookie-free bearer reach the API authority, not middleware rejection.
    await request(app.getHttpServer())
      .get("/api/v1/profile")
      .auth(token, { type: "bearer" })
      .expect(200);
    await request(app.getHttpServer())
      .patch("/api/v1/profile")
      .set("Cookie", session)
      .set("Origin", origin)
      .send({ displayName: "Browser boundary verified" })
      .expect(200);
  }, 15000);
});

// Sign-in wording differs by step: an account may skip the code with a
// passkey ("Email me a code instead"), and the code step signs in.
const sendCode = /^(Send code|Email me a code instead)$/;
const verifyCode = /^(Verify and continue|Sign in)$/;
const usePasskey = /^(Sign in with a passkey|Use passkey|Use a passkey)$/;
// The three "Who can read it?" choices as the web labels them.
const readLabels: Record<Visibility, string> = {
  public: "Public",
  link: "Anyone with the link",
  private: "Only people with access",
};
/** A choice card's accessible name starts with its label, then its line. */
const readChoice = (visibility: Visibility) => new RegExp(`^${readLabels[visibility]}`);
// Start a collection, step 1, signed out: name, first link, who can see it.
async function startDraft(
  page: Page,
  url: string,
  { title, visibility = "public" }: { title?: string; visibility?: Visibility } = {},
) {
  await ready(page, "/start");
  if (title) await page.getByLabel("What is it about?").fill(title);
  await page.getByLabel("First link", { exact: true }).fill(url);
  await page.getByLabel(readChoice(visibility)).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await browserExpect(page.locator("h1")).toHaveText("Where should we send your code?");
}
async function capturedCode(email: string, expectedSubject?: string) {
  const row = await prisma.emailOutbox.findFirstOrThrow({
    where: {
      recipientKey: emailKey(emailConfig().suppressionSecret, "recipient", email),
      state: "pending",
    },
    orderBy: { createdAt: "desc" },
  });
  const payload = unseal(
    row.payload ?? "",
    process.env.BETTER_AUTH_SECRET ?? "dev-better-auth-secret",
  );
  if (expectedSubject) expect(payload.subject).toBe(expectedSubject);
  const code = payload.text.match(/^\d{6}$/m)?.[0];
  if (!code) throw new Error("Missing captured browser code");
  return code;
}
async function settingsSection(
  page: Page,
  name: "Profile" | "Hub" | "Notifications" | "On this device",
) {
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name, exact: true })
    .click();
}
async function browserOwnerSettings(page: Page, email: string) {
  await browserSignIn(page, email, "/settings");
  const person = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.withAuthority(() => ensurePersonalHub(prisma, person.id));
  await ready(page, "/settings");
}

async function browserSignIn(page: Page, email: string, returnTo = "/manage") {
  const creating = !(await prisma.user.findUnique({ where: { email } }));
  await ready(
    page,
    `/${creating ? "sign-up" : "sign-in"}?returnTo=${encodeURIComponent(returnTo)}`,
  );
  await page.getByLabel("Email", { exact: true }).fill(email);
  // Continue with email sends the code straight away (no passkey step).
  const sent = page.waitForResponse((response) => response.url().endsWith("/forms/email-start"));
  await page.getByRole("button", { name: "Continue with email", exact: true }).click();
  const response = await sent;
  const interactive = response.request().headers()["x-form-navigation"] === "1";
  expect(response.status()).toBe(interactive ? 200 : 303);
  const destination = interactive ? (await response.json()).redirect : response.headers().location;
  expect(new URL(destination, origin).origin).toBe(origin);
  await browserExpect(page.locator("h1")).toHaveText("Check your email");
  expect(page.url()).not.toContain(email);
  await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
  await page.getByLabel("Six-digit code").fill(await capturedCode(email));
  await page.getByRole("button", { name: verifyCode }).click();
  if (creating) {
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await browserExpect(page).not.toHaveURL(/\/sign-up\/confirm(?:\?|$)/);
  } else {
    // Existing accounts may continue to MFA or account recovery before the destination.
    await browserExpect(page).not.toHaveURL(/\/sign-in\/code(?:\?|$)/);
  }
}
// Share is one popup: its button, then the apps, the link and the blue Copy.
async function openShare(page: Page, within: Locator, name: string | RegExp = /^Share/) {
  await within.getByRole("button", { name }).first().click();
  const popup = page.locator(".share-pop:popover-open");
  await browserExpect(popup).toBeVisible();
  return popup;
}
// Manage access is the owner's popup, opened from the reader toolbar's people icon. With JS, the
// add field's suggestion shows only once the popup has hydrated, so it waits for that first.
async function openAccess(page: Page, js = true) {
  await page
    .locator(".reader-strip .tb-actions")
    .getByRole("button", { name: "Manage access", exact: true })
    .click();
  const popup = page.locator(".access-pop:popover-open");
  await browserExpect(popup).toBeVisible();
  const add = popup.getByLabel("Add people", { exact: true });
  if (js && (await add.count())) {
    await add.fill("hydrated@example.com");
    await browserExpect(popup.locator(".suggest")).toBeVisible();
    await add.fill("");
  } else if (js) await page.waitForLoadState("networkidle");
  return popup;
}
/** Sets who can read it in Manage access; without JS its Save posts and the popup closes. */
async function chooseReadSetting(popup: Locator, js: boolean, setting: Visibility) {
  await popup.getByLabel("Who can read it", { exact: true }).selectOption(setting);
  if (!js) await popup.locator(".share-general").getByRole("button", { name: "Save" }).click();
}
// The service's staff, without a hub of their own unless a test gives them one.
async function operatorFixture(name: string, { hub = false } = {}) {
  const email = `${name}-${crypto.randomUUID()}@example.com`;
  const signed = await (hub ? signInHubOwner : signInWithCode)(
    app.getHttpServer(),
    { email, name },
    { plan: "premium" },
  );
  const { changeOperatorGrant } = await import("../fixtures/operator.js");
  await changeOperatorGrant(prisma, {
    userId: signed.body.user.id,
    grant: true,
    authority: "browser-fixture",
    version: 1,
  });
  return { email, id: signed.body.user.id, token: signed.headers["set-auth-token"] as string };
}
async function chooseAction(page: Page, action: string, scope = page.locator("body")) {
  const direct = scope.locator(`.account-actions a[href*="action=${action}"]`);
  if (await direct.count()) {
    await direct.click();
    return;
  }
  const labels: Record<string, string> = {
    hold: "Hold distribution",
    release: "Release hold",
    share: "Share",
    delete: "Delete",
  };
  const trigger = scope.locator(".action-trigger:visible").first();
  if (await trigger.count()) {
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await browserExpect(dialog).toBeVisible();
    await dialog.getByRole("link", { name: labels[action], exact: true }).click();
  } else {
    const picker = scope.locator("details.action-menu").first();
    await picker.locator("summary").click();
    await picker.getByRole("link", { name: labels[action], exact: true }).click();
  }
}
async function submitOperation(page: Page, name: string, reason: string) {
  const actions: Record<string, string> = {
    "Suspend account": "account.suspend",
    "Reactivate account": "account.reactivate",
    "End all sessions": "sessions.revoke",
    "Schedule account deletion": "account.delete",
    "Cancel account deletion": "account.cancel_deletion",
  };
  if (actions[name] && !(await page.getByRole("heading", { name, exact: true }).count()))
    await chooseAction(page, actions[name]);
  const section = page
    .locator(".operation-section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await section.getByLabel("Reason", { exact: true }).selectOption(reason);
  await section.getByRole("button", { name, exact: true }).click();
}

it("appends filtered audit events, retains rows on retry and hides Load more at the end", async () => {
  const op = await operatorFixture("audit-pagination");
  await prisma.auditLog.createMany({
    data: Array.from({ length: 45 }, (_, i) => ({
      category: "operation",
      actorKind: "user",
      actorUserId: op.id,
      targetUserId: op.id,
      action: "account.suspend",
      outcome: "success",
      createdAt: new Date(Date.now() - i * 60000),
    })),
  });
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      const denied = await page.request.get(`${origin}/manage/audit/more?action=account.suspend`);
      expect(denied.status()).toBe(401);
      await browserSignIn(page, op.email, "/manage/audit");
      await page.getByRole("searchbox", { name: "Search", exact: true }).fill(op.id);
      await page.getByLabel("Kind", { exact: true }).selectOption("account");
      if (!js) await page.getByRole("button", { name: "Apply", exact: true }).click();
      // Filters submit in the background; the unfiltered page already has 20 rows.
      await page.waitForURL((url) => url.searchParams.get("kind") === "account");
      const rows = page.locator(".au-row");
      await browserExpect(rows).toHaveCount(20);
      expect(page.url()).not.toContain(op.email);
      // Event instants and sentences must survive pagination/retry unchanged.
      const snapshots = () =>
        rows.evaluateAll((entries) =>
          entries.map((row) =>
            [
              row.querySelector("time")?.getAttribute("datetime"),
              row.querySelector(".au-s")?.textContent,
            ].join("|"),
          ),
        );
      const first = await snapshots();
      const load = page.getByRole("link", { name: "Load more", exact: true });
      const href = await load.getAttribute("href");
      expect(href).toContain("kind=account");
      expect(href).toContain(`q=${op.id}`);
      if (js) {
        const address = page.url();
        await page.route(
          "**/manage/audit/more?**",
          (route) =>
            route.fulfill({
              status: 503,
              contentType: "application/json",
              body: JSON.stringify({ error: { code: "unavailable" } }),
            }),
          { times: 1 },
        );
        await load.click();
        await browserExpect(
          page.getByText("Couldn't load more. Your current events are still here."),
        ).toBeVisible();
        expect(await snapshots()).toEqual(first);
        await page.getByRole("button", { name: "Try again", exact: true }).click();
        await browserExpect(rows).toHaveCount(40);
        expect((await snapshots()).slice(0, 20)).toEqual(first);
        expect(page.url()).toBe(address);
        await load.click();
        await browserExpect(rows).toHaveCount(45);
        await browserExpect(load).toHaveCount(0);
        await browserExpect(
          page.getByRole("status").filter({ hasText: "All events loaded." }),
        ).toBeAttached();
      } else {
        await load.focus();
        await load.press("Enter");
        await browserExpect(page).toHaveURL(/cursor=/);
        await browserExpect(rows).toHaveCount(20);
        expect((await snapshots())[0]).not.toBe(first[0]);
        expect(page.url()).toContain("cursor=");
        expect(page.url()).toContain(`q=${op.id}`);
      }
    } finally {
      await close();
    }
  }
}, 30000);

describe("management: production browser journey", () => {
  it("signs in and completes account/moderation/audit/recovery with native forms", async () => {
    for (const js of [true, false]) {
      await prisma.requestBudget.deleteMany();
      const op = await operatorFixture(`browser-operator-${js}`);
      const targetEmail = `browser-target-${crypto.randomUUID()}@example.com`;
      const target = await signInHubOwner(app.getHttpServer(), {
        email: targetEmail,
        name: "Browser target",
      });
      const collection = await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(target.headers["set-auth-token"], { type: "bearer" })
        .send({
          title: "Moderation browser fixture",
          visibility: "public",
        })
        .expect(201);
      const id = collection.body.data.id;
      const { page, close } = await freshPage(js);
      try {
        await browserSignIn(page, op.email);
        await browserExpect(page.locator("h1")).toHaveText("Accounts");
        const tabs = page.getByRole("navigation", { name: "Manage" });
        await browserExpect(tabs.getByRole("link", { name: "Accounts" })).toHaveAttribute(
          "aria-current",
          "page",
        );
        await page
          .getByLabel("User ID, username, email or hub handle", { exact: true })
          .fill(targetEmail);
        await page.getByRole("button", { name: "Search", exact: true }).click();
        // The searched email never appears in the address.
        expect(page.url()).not.toContain(targetEmail);
        const row = page.locator(".ops-table tbody tr");
        await browserExpect(row).toHaveCount(1);
        await browserExpect(row).toContainText("Browser target");
        await row.getByRole("button", { name: "Browser target", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Browser target");
        await chooseAction(page, "account.suspend");
        await submitOperation(page, "Suspend account", "spam");
        await browserExpect(
          page.getByText("The action is complete.", { exact: true }),
        ).toBeVisible();
        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: target.body.user.id } }))
            .accountState,
        ).toBe("suspended");
        await submitOperation(page, "Reactivate account", "review_completed");
        await browserExpect(page.getByRole("link", { name: "Suspend", exact: true })).toBeVisible();
        expect(
          (await prisma.user.findUniqueOrThrow({ where: { id: target.body.user.id } }))
            .accountState,
        ).toBe("active");
        await signInWithCode(app.getHttpServer(), { email: targetEmail });
        await ready(page, `/manage/accounts/${target.body.user.id}`);
        await submitOperation(page, "End all sessions", "account_compromise");
        await browserExpect(
          page.getByText("The action is complete.", { exact: true }),
        ).toBeVisible();
        await tabs.getByRole("link", { name: "Collection review" }).click();
        await page.getByLabel("Collection ID or link", { exact: true }).fill(`${origin}/c/${id}`);
        await page.getByRole("button", { name: "Search", exact: true }).click();
        await browserExpect(page.locator(".ops-table tbody tr")).toHaveCount(1);
        await chooseAction(page, "hold", page.locator(".ops-table tbody tr"));
        await browserExpect(page).toHaveURL(new RegExp(`/manage/collections/${id}`));
        await submitOperation(page, "Hold distribution", "harmful_content");
        await browserExpect(
          page.getByRole("button", { name: "Release hold", exact: true }),
        ).toBeVisible();
        await request(app.getHttpServer()).get(`/api/v1/collections/${id}`).expect(404);
        // Held collections are listed and released from their row.
        await ready(page, "/manage/collections");
        const held = page.locator(".ops-table tbody tr").filter({ hasText: id });
        await chooseAction(page, "release", held);
        await submitOperation(page, "Release hold", "review_completed");
        await browserExpect(
          page.getByText("The action is complete.", { exact: true }),
        ).toBeVisible();
        await ready(page, `/manage/collections/${id}`);
        await page.getByRole("link", { name: "View this collection's operator history" }).click();
        await browserExpect(page.locator("h1")).toHaveText("Audit log");
        await browserExpect(page.locator(".au-events")).toContainText("held a collection");
        await browserExpect(page.locator(".au-events")).toContainText("released a hold");
        await page.getByLabel("Kind", { exact: true }).selectOption("hold");
        if (!js) await page.getByRole("button", { name: "Apply", exact: true }).click();
        await browserExpect(page).toHaveURL(/kind=hold/);
        await browserExpect(page.locator(".au-row").first()).toContainText("released a hold");
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          ).toBe(true);
        }
        await page.screenshot({ path: `/tmp/w3-operations-audit-${js}.png`, fullPage: true });
        await page.getByRole("button", { name: /^Your account/ }).click();
        await page.getByRole("button", { name: "Sign out", exact: true }).click();
        await browserExpect(
          page
            .getByRole("navigation", { name: "Main navigation" })
            .getByRole("link", { name: "Sign in", exact: true }),
        ).toBeVisible();
        await ready(page, "/manage");
        await browserExpect(page.locator("h1")).toHaveText("Sign in to Ntumie");
      } finally {
        await close();
      }
    }
  }, 60000);

  it("recovers invalid codes, resends, safe return paths and stale operator authentication", async () => {
    const op = await operatorFixture("browser-recovery"),
      { page, close } = await freshPage();
    try {
      await ready(page, "/sign-in?returnTo=https://untrusted.example/");
      await page.getByLabel("Email", { exact: true }).fill(op.email);
      await page.getByRole("button", { name: "Continue with email", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      await page.getByLabel("Six-digit code").fill("000000");
      await page.getByRole("button", { name: verifyCode }).click();
      await browserExpect(page.locator(".field-error")).toContainText("That code does not match");
      await waitForResend(page);
      await page.getByRole("button", { name: "Send a new code", exact: true }).click();
      await browserExpect(page.locator(".toast")).toContainText("sent a new code");
      await page.getByLabel("Six-digit code").fill("000001");
      await page.getByRole("button", { name: verifyCode }).click();
      await browserExpect(page.locator(".field-error")).toContainText("That code does not match");
      // Typed as a person does, straight after a rejected code, with no reload:
      // it must replace the old digits, and the boxes must show what is sent.
      const fresh = await capturedCode(op.email);
      await page.getByLabel("Six-digit code").click();
      await page.keyboard.press("End");
      await page.keyboard.type(fresh);
      await browserExpect(page.locator(".code-boxes")).toHaveText(fresh);
      await page.getByRole("button", { name: verifyCode }).click();
      await browserExpect(page.locator("h1")).toHaveText("Good links belong together.");
      expect(new URL(page.url()).origin).toBe(origin);
      // A sensitive action with a stale verification asks the signed-in
      // operator to confirm it's them, then finishes the action by itself.
      const member = await signInHubOwner(app.getHttpServer(), {
        email: `stale-target-${crypto.randomUUID()}@example.com`,
        name: "Stale target",
      });
      const memberId = member.body.user.id;
      await ready(page, `/manage/accounts/${memberId}`);
      await prisma.session.updateMany({
        where: { userId: op.id },
        data: { verifiedAt: new Date(0) },
      });
      await submitOperation(page, "End all sessions", "owner_request");
      await browserExpect(page.locator("h1")).toHaveText("Confirm it's you");
      await browserExpect(page.locator("main")).toContainText("sign this account out everywhere");
      await browserExpect(page.getByLabel("Email", { exact: true })).toHaveCount(0);
      await page.screenshot({ path: "/tmp/verify-confirm.png" });
      // Cancel sends nothing and returns to where the action was started.
      const mailsBefore = await prisma.emailOutbox.count();
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Stale target");
      expect(await prisma.emailOutbox.count()).toBe(mailsBefore);
      await submitOperation(page, "End all sessions", "owner_request");
      await browserExpect(page.locator("h1")).toHaveText("Confirm it's you");
      const pendingGoogle = await stageGoogleConnection(
        prisma,
        process.env.BETTER_AUTH_SECRET ?? "",
        { email: op.email, subject: crypto.randomUUID() },
      );
      await page.context().addCookies([
        {
          name: googleConnectionCookie(publicApiOrigin),
          value: pendingGoogle ?? "",
          url: origin,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
      await page.getByRole("button", { name: sendCode }).click();
      await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
      expect(
        (await page.context().cookies(origin)).some((cookie) =>
          cookie.name.includes("google_connection"),
        ),
      ).toBe(false);
      // Having chosen to send it, the code screen offers a new code, not a cancel.
      await browserExpect(page.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
      await browserExpect(page.locator(".resend-form")).toContainText(/Resend in|Send a new code/);
      await page.screenshot({ path: "/tmp/verify-code.png" });
      await browserExpect(page.locator("h1")).toHaveText("Confirm it's you");
      // A pasted code with a space ("336 865") is accepted.
      const confirmCode = await capturedCode(op.email, "Confirm it's you · Ntumie");
      await page
        .getByLabel("Six-digit code")
        .fill(`${confirmCode.slice(0, 3)} ${confirmCode.slice(3)}`);
      await page.getByRole("button", { name: "Confirm and continue" }).click();
      await browserExpect(page.locator("h1")).toHaveText("Stale target");
      await browserExpect(page.getByText("The action is complete.", { exact: true })).toBeVisible();
      expect(
        await prisma.session.count({ where: { userId: memberId, expiresAt: { gt: new Date() } } }),
      ).toBe(0);
      await ready(page, `/manage/accounts/${op.id}`);
      await browserExpect(page.locator("h1")).toHaveText("browser-recovery");
      await prisma.operatorGrant.delete({ where: { userId: op.id } });
      await page.reload();
      // No longer staff: the menu's Manage goes (hub people reach theirs from Your home).
      await page.getByRole("button", { name: /^Your account/ }).click();
      await browserExpect(
        page
          .getByRole("navigation", { name: "Account navigation" })
          .getByRole("link", { name: "Manage", exact: true }),
      ).toHaveCount(0);
      await browserExpect(page.locator("main")).not.toContainText(op.email);
    } finally {
      await close();
    }
  }, 30000);
});

it("keeps native form budgets source-bound and rejects forged form origins", async () => {
  const secret = process.env.BETTER_AUTH_SECRET ?? "dev-better-auth-secret";
  await prisma.requestBudget.create({
    data: {
      key: requestBudgetKey("auth", "127.0.0.2", secret),
      count: 30,
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  async function send(
    source: string,
    claimedOrigin = origin,
    profile?: {
      cookie: string;
      displayName: string;
      username: string;
    },
  ) {
    const child = Bun.spawn(
      [
        "node",
        "-e",
        `
      const {request}=require('node:http');
      const {url,source,origin,body,cookie}=JSON.parse(process.argv[1]);
      const req=request(url,{method:'POST',localAddress:source,headers:{'Origin':origin,'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body),'x-forwarded-for':'127.0.0.99','x-web-form-source':'forged',...(cookie ? {Cookie:cookie} : {})}},res=>{
        res.resume();res.on('end',()=>process.stdout.write(JSON.stringify({status:res.statusCode,location:res.headers.location})));
      });req.on('error',()=>process.exit(1));req.end(body);
    `,
        JSON.stringify({
          url: `${webOrigin}/forms/${profile ? "profile-save" : "code-send"}`,
          cookie: profile?.cookie,
          source,
          origin: claimedOrigin,
          body: new URLSearchParams(
            profile
              ? {
                  displayName: profile.displayName,
                  username: profile.username,
                }
              : {
                  email: `source-${crypto.randomUUID()}@example.com`,
                },
          ).toString(),
        }),
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const body = await new Response(child.stdout).text();
    expect(await child.exited).toBe(0);
    return JSON.parse(body);
  }
  const blocked = await send("127.0.0.2");
  expect(blocked.status).toBe(303);
  expect(blocked.location).toContain("notice=limited");
  const allowed = await send("127.0.0.3");
  expect(allowed.status).toBe(303);
  expect(allowed.location).toContain("notice=sent");
  expect((await send("127.0.0.3", "https://untrusted.example")).status).toBe(403);
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `profile-source-${crypto.randomUUID()}@example.com`,
    name: "Before",
  });
  const profile = {
    cookie: (signed.headers["set-cookie"] as unknown as string[])
      .map((c) => c.split(";")[0])
      .join("; "),
    displayName: "After",
    username: (await prisma.user.findUniqueOrThrow({ where: { id: signed.body.user.id } }))
      .username,
  };
  await prisma.requestBudget.create({
    data: {
      key: requestBudgetKey("write", "127.0.0.2", secret),
      count: 60,
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  expect((await send("127.0.0.2", origin, profile)).location).toContain("notice=limited");
  expect((await send("127.0.0.3", origin, profile)).location).toContain("notice=profile-saved");
  expect((await prisma.user.findUniqueOrThrow({ where: { id: signed.body.user.id } })).name).toBe(
    "After",
  );
  expect((await send("127.0.0.3", "https://untrusted.example", profile)).status).toBe(403);
}, 15000);

describe("email invitation onboarding", () => {
  async function emailedLink(email: string) {
    const invite = await prisma.serviceInvitation.findFirstOrThrow({
      where: { email, state: "pending" },
    });
    const mail = await prisma.emailOutbox.findUniqueOrThrow({
      where: { id: invite.deliveryId as string },
    });
    const text = unseal(mail.payload as string, emailConfig().secret).text;
    const token = text.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
    if (!token) throw new Error("Missing captured invitation token");
    return `${origin}/invitations/accept#token=${token}`;
  }
  async function openEmail(page: Page, email: string, js: boolean) {
    const url = await emailedLink(email);
    const leaked: string[] = [];
    const track = (req: { url(): string }) => {
      if (req.url().includes("token=")) leaked.push(req.url());
    };
    page.on("request", track);
    await page.goto(url);
    if (!js) {
      await page.getByLabel("Invitation link", { exact: true }).fill(url);
      await page.getByRole("button", { name: "Review invitation", exact: true }).click();
    }
    await browserExpect(page.locator("h1")).toHaveText(
      /Become the service admin|Become a service operator/,
    );
    page.off("request", track);
    expect(leaked).toEqual([]);
    expect(page.url()).not.toContain("token=");
  }
  async function consent(page: Page) {
    await page.getByRole("button", { name: "Accept invitation", exact: true }).click();
  }
  async function verifyInvitationCode(page: Page, email: string) {
    await browserExpect(page.locator("h1")).toHaveText("Check your email");
    await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
    await page.getByLabel("Six-digit code").fill(await capturedCode(email));
    await page.getByRole("button", { name: "Verify and activate" }).click();
    await browserExpect(page.locator("h1")).toHaveText("Accounts");
  }
  it("[critical] starts from email, creates accounts only on acceptance, and requires fresh OTP for matching sessions with or without JavaScript", async () => {
    const { prepareAdminInvitation } = await import("../../src/operations/invitations.js");
    for (const js of [true, false]) {
      await prisma.requestBudget.deleteMany();
      const adminEmail = `mail-admin-${crypto.randomUUID()}@example.com`;
      const operatorEmail = `mail-operator-${crypto.randomUUID()}@example.com`;
      await prepareAdminInvitation(prisma, adminEmail, !js, "browser-recovery");
      const adminBrowser = await freshPage(js),
        recipient = await freshPage(js);
      const page = adminBrowser.page;
      try {
        expect(await prisma.user.findUnique({ where: { email: adminEmail } })).toBeNull();
        await openEmail(page, adminEmail, js);
        expect(await prisma.user.findUnique({ where: { email: adminEmail } })).toBeNull();
        await page.getByLabel("Your name", { exact: true }).fill("Browser admin");
        for (const width of [320, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          ).toBe(true);
        }
        await page.screenshot({ path: `/tmp/w3-email-invitation-${js}.png`, fullPage: true });
        const abandonedEmail = `abandoned-invitation-${crypto.randomUUID()}@example.com`;
        await signInWithCode(app.getHttpServer(), { email: abandonedEmail });
        const pendingGoogle = await stageGoogleConnection(
          prisma,
          process.env.BETTER_AUTH_SECRET ?? "",
          { email: abandonedEmail, subject: crypto.randomUUID() },
        );
        await page.context().addCookies([
          {
            name: googleConnectionCookie(publicApiOrigin),
            value: pendingGoogle ?? "",
            url: origin,
            httpOnly: true,
            sameSite: "Lax",
          },
        ]);
        await consent(page);
        await browserExpect(page.locator("h1")).toHaveText("Check your email");
        expect(
          (await page.context().cookies(origin)).some((cookie) =>
            cookie.name.includes("google_connection"),
          ),
        ).toBe(false);
        const account = await prisma.user.findUniqueOrThrow({ where: { email: adminEmail } });
        expect(account.name).toBe("Browser admin");
        expect(account.emailVerified).toBe(false);
        expect(await prisma.session.count({ where: { userId: account.id } })).toBe(0);
        await verifyInvitationCode(page, adminEmail);
        await page.getByRole("link", { name: "Team", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Team");
        await browserExpect(page.getByLabel("Operator's email")).toHaveCount(0);
        await browserExpect(page.locator(".ops-table")).toContainText(adminEmail);
        if (js) await page.screenshot({ path: "/tmp/manage-team-desktop.png" });
        await page.getByRole("link", { name: "Invitations", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Invitations");
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
        }
        if (js) await page.screenshot({ path: "/tmp/manage-invitations-desktop.png" });
        await page.getByLabel("Operator's email").fill(operatorEmail);
        await page.getByRole("button", { name: "Invite operator" }).click();
        await browserExpect(page.locator(".toast")).toContainText("complete");
        expect(await prisma.user.findUnique({ where: { email: operatorEmail } })).toBeNull();
        // An authenticated account sees a mismatch instead of changing identity.
        await openEmail(page, operatorEmail, js);
        await browserExpect(
          page.getByRole("button", { name: "Sign out and continue" }),
        ).toBeVisible();
        await browserExpect(
          page.getByRole("button", { name: "Accept invitation", exact: true }),
        ).toHaveCount(0);
        await openEmail(recipient.page, operatorEmail, js);
        await recipient.page.getByLabel("Your name", { exact: true }).fill("Invited operator");
        await consent(recipient.page);
        await verifyInvitationCode(recipient.page, operatorEmail);
        await browserExpect(
          recipient.page.getByRole("link", { name: "Team", exact: true }),
        ).toHaveCount(0);
        await browserExpect(
          recipient.page.getByRole("link", { name: "Invitations", exact: true }),
        ).toHaveCount(0);
        const target = await prisma.user.findUniqueOrThrow({ where: { email: operatorEmail } });
        await ready(page, `/manage/accounts/${target.id}`);
        await page.getByRole("button", { name: "Remove operator access", exact: true }).click();
        await browserExpect(page.locator(".toast")).toContainText("complete");
        // Reinvite the same now-existing account. Its matching session accepts
        // with fresh email proof; its existing name is retained.
        await ready(page, "/manage/invitations");
        await page.getByLabel("Operator's email").fill(operatorEmail);
        await page.getByRole("button", { name: "Invite operator" }).click();
        await browserExpect(page.locator(".toast")).toContainText("complete");
        await openEmail(recipient.page, operatorEmail, js);
        await browserExpect(recipient.page.getByLabel("Your name", { exact: true })).toHaveCount(0);
        await prisma.session.updateMany({
          where: { userId: target.id },
          data: { verifiedAt: new Date(0) },
        });
        const mails = await prisma.emailOutbox.count();
        await consent(recipient.page);
        await browserExpect(recipient.page.locator("h1")).toHaveText("Check your email");
        expect(await prisma.emailOutbox.count()).toBe(mails + 1);
        expect(await prisma.operatorGrant.findUnique({ where: { userId: target.id } })).toBeNull();
        await verifyInvitationCode(recipient.page, operatorEmail);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).name).toBe(
          "Invited operator",
        );
      } finally {
        await adminBrowser.close();
        await recipient.close();
        await prisma.adminGrant.deleteMany();
      }
    }
  }, 90000);
});

describe("account shell and appearance", () => {
  for (const js of [true, false]) {
    it(`keeps same-tab resource navigation local to this browser, JavaScript=${js}`, async () => {
      const signed = await signInHubOwner(app.getHttpServer(), {
        email: `resource-tabs-${crypto.randomUUID()}@example.com`,
      });
      const sessionCookie =
        (signed.headers["set-cookie"] as unknown as string[])
          .map((value) => value.split(";")[0])
          .find((value) => value.startsWith("better-auth.session_token=")) ?? "";
      const [name, ...value] = sessionCookie.split("=");
      const auth = { name, value: value.join("="), url: origin };
      const hub = await prisma.hub.findFirstOrThrow({
        where: { ownerUserId: signed.body.user.id },
      });
      const target = await prisma.collection.create({
        data: { hubId: hub.id, title: "Local target" },
      });
      const source = await prisma.collection.create({
        data: { hubId: hub.id, title: "Tab preferences" },
      });
      const external = `http://127.0.0.1:${capture.port}/reference`;
      const internal = `${origin}/c/${target.id}`;
      await prisma.resource.createMany({
        data: [
          {
            collectionId: source.id,
            kind: "collection_link",
            linkedCollectionId: target.id,
            position: 0,
          },
          { collectionId: source.id, kind: "external_link", url: external, position: 1 },
          // Absolute Ntumie URLs can also be stored as ordinary link resources.
          { collectionId: source.id, kind: "external_link", url: internal, position: 2 },
          ...Array.from({ length: 20 }, (_, index) => ({
            collectionId: source.id,
            kind: "external_link" as const,
            url: `https://fixture-links.dev/device/${index}`,
            position: index + 3,
          })),
        ],
      });
      const first = await freshPage(js);
      const second = await freshPage(false);
      const page = first.page;
      const setting = () =>
        page.getByRole("switch", { name: "Open external resources in the same tab" });
      const save = () => page.getByRole("button", { name: "Save preference", exact: true }).click();
      const saved = () =>
        browserExpect(
          page.locator('form[action="/forms/device-preferences"] [role="status"]'),
        ).toHaveText("Saved");
      const link = (href: string) => page.locator(`.doc-reader .res a[href="${href}"]`);
      try {
        await page.context().addCookies([auth]);
        await second.page.context().addCookies([auth]);
        await ready(page, `/c/${source.id}`);
        await browserExpect(link(external)).toHaveAttribute("target", "_blank");
        await ready(page, "/settings");
        if (js)
          await page.waitForFunction(
            () => performance.getEntriesByName("app:document-ready").length > 0,
          );
        await page.getByRole("link", { name: "On this device", exact: true }).click();
        await browserExpect(setting()).not.toBeChecked();
        await setting().check();
        if (js) {
          await page.route("**/forms/device-preferences", (route) => route.abort());
          await save();
          await browserExpect(
            page.getByRole("status").filter({ hasText: "Couldn't save" }),
          ).toBeVisible();
          await browserExpect(setting()).toBeChecked();
          expect(
            (await page.context().cookies()).some((cookie) => cookie.name === "resource_same_tab"),
          ).toBe(false);
          await page.unroute("**/forms/device-preferences");
        }
        await save();
        await saved();
        const preference = (await page.context().cookies()).find(
          (cookie) => cookie.name === "resource_same_tab",
        );
        expect(preference).toMatchObject({
          value: "on",
          httpOnly: true,
          sameSite: "Lax",
          path: "/",
        });
        expect(preference?.expires).toBeGreaterThan(Date.now() / 1000 + 300 * 86400);
        await page.reload();
        await browserExpect(setting()).toBeChecked();
        if (js) {
          for (const width of [390, 1280]) {
            await page.setViewportSize({ width, height: 900 });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: join(
                process.env.BROWSER_ARTIFACT_DIR ?? "/tmp",
                `device-settings-${width}.png`,
              ),
              fullPage: true,
            });
          }
        }
        await ready(second.page, "/settings?section=device");
        await browserExpect(
          second.page.getByRole("switch", { name: "Open external resources in the same tab" }),
        ).not.toBeChecked();
        await ready(second.page, `/c/${source.id}`);
        await browserExpect(second.page.locator(`a[href="${external}"]`)).toHaveAttribute(
          "target",
          "_blank",
        );
        await ready(page, `/c/${source.id}`);
        await browserExpect(link(external)).not.toHaveAttribute("target", "_blank");
        await link(external).click();
        await browserExpect(page.locator("body")).toHaveText("External reference opened");
        expect(captureReferer).toBeNull();
        await ready(page, `/c/${source.id}`);
        await browserExpect(link("https://fixture-links.dev/device/19")).not.toHaveAttribute(
          "target",
          "_blank",
        );
        await ready(page, "/settings?section=device");
        await setting().uncheck();
        await save();
        await saved();
        expect(
          (await page.context().cookies()).some((cookie) => cookie.name === "resource_same_tab"),
        ).toBe(false);
        await ready(page, `/c/${source.id}`);
        await browserExpect(link(external)).toHaveAttribute("target", "_blank");
        await browserExpect(link(external)).toHaveAccessibleName(
          "Open the reference (opens in a new tab)",
        );
        await browserExpect(link(internal)).not.toHaveAttribute("target", "_blank");
        await browserExpect(link(`/c/${target.id}`)).not.toHaveAttribute("target", "_blank");
        const popupPromise = page.waitForEvent("popup");
        await link(external).click();
        const popup = await popupPromise;
        await popup.waitForLoadState("domcontentloaded");
        await browserExpect(popup.locator("body")).toHaveText("External reference opened");
        expect(await popup.evaluate(() => window.opener === null)).toBe(true);
        expect(captureReferer).toBeNull();
        expect(page.url()).toBe(`${origin}/c/${source.id}`);
        await popup.close();
        await link(internal).click();
        await browserExpect(page).toHaveURL(internal);
        expect(page.context().pages()).toHaveLength(1);
        await ready(page, `/c/${source.id}`);
        await browserExpect(link("https://fixture-links.dev/device/19")).toHaveAttribute(
          "target",
          "_blank",
        );
      } finally {
        await first.close();
        await second.close();
        await prisma.collection.deleteMany({ where: { id: { in: [source.id, target.id] } } });
      }
    }, 60000);
  }
  it("retains failed and newer profile edits", async () => {
    await prisma.requestBudget.deleteMany();
    const email = `profile-retry-${crypto.randomUUID()}@example.com`;
    const { page, close } = await freshPage();
    let release = () => {};
    try {
      await browserOwnerSettings(page, email);
      const name = page.getByLabel("Full name", { exact: true });
      await browserExpect(
        page.getByRole("button", { name: "Save changes", exact: true }),
      ).toHaveCount(0);
      await page.route("**/forms/profile-save", (route) => route.abort());
      await name.fill("Draft retained");
      await browserExpect(page.locator(".form-notice.error")).toContainText("edits are still here");
      await browserExpect(name).toHaveValue("Draft retained");
      await settingsSection(page, "Notifications");
      await browserExpect(
        page.getByRole("heading", { name: "Notifications", exact: true }),
      ).toBeVisible();
      await page.goBack();
      await browserExpect(name).toBeVisible();
      await browserExpect(name).toHaveValue("Draft retained");
      await browserExpect(page.locator(".navigation-recovery")).toBeHidden();
      await page.unroute("**/forms/profile-save");
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await browserExpect(page.locator(".profile-save-status.success")).toContainText("Saved");

      let started = () => {};
      const waiting = new Promise<void>((resolve) => {
        started = resolve;
      });
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/forms/profile-save", async (route) => {
        started();
        await held;
        await route.continue();
      });
      await name.fill("Earlier draft");
      await waiting;
      await name.fill("Newer draft");
      release();
      await browserExpect(page.locator(".profile-save-status")).toContainText(
        "Newer changes aren't saved yet.",
      );
      await browserExpect(name).toHaveValue("Newer draft");
      await page.unroute("**/forms/profile-save");
      await browserExpect(page.locator(".profile-save-status.success")).toContainText("Saved");
      expect((await prisma.user.findUniqueOrThrow({ where: { email } })).name).toBe("Newer draft");
      await page.getByRole("button", { name: /^Your account/ }).click();
      await browserExpect(page.locator("#account-menu .acct-me")).toContainText("Newer draft");
      await page.getByRole("button", { name: /^Your account/ }).click();
    } finally {
      release();
      await close();
    }
  }, 30000);

  it("keeps the owner's name off the hub's public page, with and without JavaScript", async () => {
    for (const js of [true, false]) {
      await prisma.requestBudget.deleteMany();
      const email = `attribution-browser-${crypto.randomUUID()}@example.com`;
      const { page, close } = await freshPage(js);
      try {
        await browserOwnerSettings(page, email);
        const user = await prisma.user.findUniqueOrThrow({
          where: { email },
          include: { currentHub: true },
        });
        if (!user.currentHub) throw new Error("Expected hub");
        const hub = user.currentHub;
        await prisma.collection.create({
          data: { hubId: hub.id, title: "A published shelf", visibility: "public" },
        });
        await page.getByLabel("Full name", { exact: true }).fill("Named Owner");
        if (!js) await page.getByRole("button", { name: "Save changes", exact: true }).click();
        else
          await browserExpect(page.locator(".profile-save-status.success")).toContainText("Saved");
        // The hub's name is its own, in Manage › Hub › Profile.
        await ready(page, "/manage/hub");
        await page.getByLabel("Name", { exact: true }).fill("Independent Hub");
        if (js) {
          await page.getByLabel("Name", { exact: true }).blur();
          await browserExpect(page.locator(".set-saved")).toBeVisible();
        } else await page.getByRole("button", { name: "Save", exact: true }).click();
        await browserExpect(page.getByRole("switch", { name: "Show owner" })).toHaveCount(0);
        for (const path of [`/h/${hub.id}`, `/@${hub.handle}`]) {
          await ready(page, path);
          await browserExpect(page.locator("h1")).toHaveText("Independent Hub");
          await browserExpect(page.locator("main")).not.toContainText("Named Owner");
        }
        // There are no person profile pages.
        const profile = await page.goto(`${origin}/${user.username}`);
        expect(profile?.status()).toBe(404);
        // Visitors see the hub by its handle only (prototype).
        await ready(page, `/h/${hub.id}`);
        await browserExpect(page.locator(".banner-by")).toHaveText(`@${hub.handle}`);
        await browserExpect(page.locator("main")).not.toContainText("Named Owner");
      } finally {
        await close();
      }
    }
  }, 60000);

  it("serves generated avatars through the backend API as valid SVG images", async () => {
    const { page, close } = await freshPage();
    try {
      await ready(page);
      for (const seed of ["user-1", "user-2", "3f1c9a2e-0000-4000-8000-000000000000"]) {
        const response = await page.request.get(`${publicApiOrigin}/api/v1/avatars/${seed}.svg`);
        expect(response.status()).toBe(200);
        const svg = await response.text();
        const parsed = await page.evaluate((xml) => {
          const document = new DOMParser().parseFromString(xml, "image/svg+xml");
          return {
            errors: document.querySelectorAll("parsererror").length,
            tag: document.documentElement.localName,
            namespace: document.documentElement.namespaceURI,
            viewBox: document.documentElement.getAttribute("viewBox"),
            unsafe: document.querySelectorAll("script, foreignObject, image, a").length,
          };
        }, svg);
        expect(parsed).toEqual({
          errors: 0,
          tag: "svg",
          namespace: "http://www.w3.org/2000/svg",
          viewBox: "0 0 40 40",
          unsafe: 0,
        });
        expect(svg).not.toContain(seed);
      }
    } finally {
      await close();
    }
  });

  it("edits the own profile, reviews notifications and uses account navigation in both themes", async () => {
    for (const js of [true]) {
      await prisma.requestBudget.deleteMany();
      const email = `profile-${crypto.randomUUID()}@example.com`;
      const { page, close } = await freshPage(js);
      try {
        await browserOwnerSettings(page, email);
        await browserExpect(page.locator("h1")).toHaveText("Settings");
        // Signed in, the logo goes to Your home.
        await browserExpect(page.locator(".bar .mark")).toHaveAttribute("href", "/home");
        await browserExpect(page).toHaveTitle("Settings · Ntumie");
        await browserExpect(page).toHaveURL(`${origin}/settings`);
        await browserExpect(page.locator("header .theme-picker")).toHaveCount(0);
        const wordmarkColor = await page
          .locator(".bar .mark")
          .evaluate((el) => getComputedStyle(el).color);
        await page.locator(".bar .mark").hover();
        expect(
          await page.locator(".bar .mark").evaluate((el) => ({
            color: getComputedStyle(el).color,
            decoration: getComputedStyle(el).textDecorationLine,
          })),
        ).toEqual({ color: wordmarkColor, decoration: "none" });
        const originalAvatar = await page.locator(".me-btn .avatar").getAttribute("src");
        await browserExpect
          .poll(() =>
            page
              .locator(".me-btn .avatar")
              .evaluate((image) => (image as HTMLImageElement).naturalWidth),
          )
          .toBe(64);
        await page.getByLabel("Full name", { exact: true }).fill("Mina Reader");
        if (!js) await page.getByRole("button", { name: "Save changes", exact: true }).click();
        await browserExpect(page.locator(".profile-save-status.success")).toContainText("Saved");
        // The hub's description and handle are its own, in Manage › Hub › Profile.
        await ready(page, "/manage/hub");
        const description = page.getByLabel(/^Description/);
        await description.fill("A small library of useful references.");
        await description.blur();
        await browserExpect(page.locator(".set-saved")).toBeVisible();
        const handle = `mina-${crypto.randomUUID().slice(0, 8)}`;
        await page.getByLabel("Handle", { exact: true }).fill(handle);
        await page.getByRole("button", { name: "Change handle", exact: true }).click();
        await browserExpect(page.getByLabel("Handle", { exact: true })).toHaveAttribute(
          "readonly",
          "",
        );
        const account = await prisma.user.findUniqueOrThrow({
          where: { email },
          include: { currentHub: true },
        });
        expect(account.name).toBe("Mina Reader");
        expect(account.currentHub?.description).toBe("A small library of useful references.");
        expect(account.currentHub?.handle).toBe(handle);
        // The logo goes to Your home, which opens on the hub's page as visitors see it.
        await page.locator(".bar .mark").click();
        await browserExpect(page).toHaveURL(`${origin}/home`);
        await browserExpect(page.locator("h1")).toHaveText(account.currentHub?.name ?? "Your hub");
        await browserExpect(page.locator(".banner-by")).toHaveText(`@${handle}`);
        // The hub by its handle only, never "by" its owner (prototype).
        await browserExpect(page.locator(".banner")).not.toContainText("Mina Reader");
        await browserExpect(page.locator(".banner-about")).toHaveText(
          "A small library of useful references.",
        );
        // With no public collection yet, it says where the first one will show.
        await browserExpect(page.locator(".home-empty-card")).toContainText(
          "Nothing here yet. The hub's first public collection shows here.",
        );
        if (js) {
          for (const width of [390, 1280]) {
            await page.setViewportSize({ width, height: 900 });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({ path: `/tmp/own-hub-${width}.png` });
          }
        }
        await browserExpect(page).toHaveTitle("Your home · Ntumie");
        await page.getByRole("button", { name: /^Your account/ }).click();
        const hubs = page.getByRole("navigation", { name: "Account navigation" });
        await browserExpect(hubs.getByText("Your hubs", { exact: true })).toBeVisible();
        await browserExpect(hubs.locator('.acct-hub[aria-current="true"]')).toContainText(
          `${account.currentHub?.name}Owner(current)`,
        );
        await browserExpect(hubs.getByRole("link", { name: "Start a new hub" })).toHaveAttribute(
          "href",
          "/hubs/new",
        );
        await page
          .getByRole("navigation", { name: "Account navigation" })
          .getByRole("link", { name: "Your account", exact: true })
          .click();
        await browserExpect(page.locator("h1")).toHaveText("Settings");
        await browserExpect(
          page.getByRole("navigation", { name: "Settings sections" }),
        ).toBeVisible();
        await browserExpect(
          page
            .locator("fieldset")
            .filter({ has: page.locator("legend", { hasText: /^Profile$/ }) }),
        ).toContainText(email);
        expect(originalAvatar).toBe(`${publicApiOrigin}/api/v1/users/${account.id}/avatar`);
        await browserExpect(page.locator(".me-btn .avatar")).toHaveAttribute(
          "src",
          `${publicApiOrigin}/api/v1/users/${account.id}/avatar`,
        );
        await browserExpect(page.locator(".me-btn img")).toHaveAttribute(
          "src",
          `${publicApiOrigin}/api/v1/users/${account.id}/avatar`,
        );
        await browserExpect
          .poll(() =>
            page
              .locator(".me-btn img")
              .evaluate((image) => (image as HTMLImageElement).naturalWidth),
          )
          .toBe(64);
        expect(
          (await prisma.hub.findUniqueOrThrow({ where: { id: account.currentHub?.id } })).handle,
        ).toBe(handle);
        await page.getByRole("button", { name: /^Your account/ }).click();
        // Manage is the service staff's; people in a hub reach it from Your home.
        await browserExpect(
          page
            .getByRole("navigation", { name: "Account navigation" })
            .getByRole("link", { name: "Manage", exact: true }),
        ).toHaveCount(0);
        await page.getByRole("link", { name: "Your account", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Settings");
        await browserExpect(page).toHaveTitle("Settings · Ntumie");
        await page.getByRole("link", { name: "On this device", exact: true }).click();
        const appearance = page.getByRole("group", { name: "Appearance", exact: true });
        await browserExpect(appearance).toBeVisible();
        // Light is the default for someone who hasn't chosen (light-first, ADR-0063).
        await browserExpect(
          appearance.getByRole("button", { name: "Light", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await appearance.getByRole("button", { name: "Dark", exact: true }).click();
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "dark");
        await browserExpect(
          page.getByRole("status").filter({ hasText: "Appearance saved." }),
        ).toBeVisible();
        expect(
          await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
        ).toBe("dark");
        await page.reload();
        await browserExpect(
          appearance.getByRole("button", { name: "Dark", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        const output = process.env.FOOTER_REVIEW_DIR;
        if (output && js) {
          await mkdir(output, { recursive: true });
          for (const width of [390, 768, 1280, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await page.screenshot({
              path: join(output, `appearance-dark-${width}.png`),
              fullPage: true,
            });
          }
        }
        await page.getByRole("button", { name: /^Your account/ }).click();
        for (const width of [320, 768, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          if (width === 320)
            await page.screenshot({ path: `/tmp/account-menu-phone-${js}.png`, fullPage: true });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          const menuBox = await page.locator("#account-menu > .card").boundingBox();
          expect(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= width).toBeTruthy();
        }
        await page.screenshot({ path: `/tmp/account-menu-dark-${js}.png`, fullPage: true });
        if (js) {
          await page.keyboard.press("Escape");
          await browserExpect(page.getByRole("button", { name: /^Your account/ })).toBeFocused();
          await browserExpect(page.locator("#account-menu")).toBeHidden();
        } else await page.getByRole("button", { name: /^Your account/ }).click();
        await ready(page, "/home");
        await browserExpect(page.locator("header .theme-picker")).toHaveCount(0);
        await ready(page, "/settings?section=device");
        for (const next of ["system", "light", "dark", "system", "light"]) {
          await appearance
            .getByRole("button", {
              name: next[0].toUpperCase() + next.slice(1),
              exact: true,
            })
            .click();
          if (js)
            await browserExpect(appearance.getByRole("status")).toHaveText("Appearance saved.");
          else
            await browserExpect(page).toHaveURL(
              `${origin}/settings?section=device&notice=appearance-saved`,
            );
          await browserExpect(page.locator("html")).toHaveAttribute("data-theme", next);
        }
        if (output && js) {
          for (const width of [390, 768, 1280, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await page.screenshot({
              path: join(output, `appearance-light-${width}.png`),
              fullPage: true,
            });
          }
        }
        await ready(page, "/settings");
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "light");
        await page.screenshot({ path: `/tmp/profile-light-${js}.png`, fullPage: true });
        await page.getByRole("button", { name: /^Your account/ }).click();
        await page
          .getByRole("navigation", { name: "Account navigation" })
          .getByRole("link", { name: "Notifications", exact: true })
          .click();
        await browserExpect(page.locator("h1")).toHaveText("Notifications");
        await browserExpect(page).toHaveTitle("Notifications · Ntumie");
        await browserExpect(page.locator("main")).toContainText("You're all caught up");
        const invitation = await prisma.serviceInvitation.create({
          data: {
            role: "operator",
            email,
            inviteeUserId: account.id,
            invitedById: account.id,
            expiresAt: new Date(Date.now() + 86400000),
          },
        });
        await ready(page, "/settings");
        await page.getByRole("button", { name: /^Your account/ }).click();
        await page.getByRole("link", { name: "Notifications, 1 new", exact: true }).click();
        const item = page.locator("details.notification");
        await browserExpect(item.locator("summary")).toContainText(
          "You're invited to be a service operator",
        );
        await browserExpect(page.locator(".notification.unread .notification-new")).toHaveText(
          "New",
        );
        await item.locator("summary").click();
        await browserExpect(item).toContainText("Check your inbox for the invitation email");
        await browserExpect(item.locator("a")).toHaveCount(0);
        if (js) {
          // Opening Notifications resets the badge; the list stays until cleared.
          await browserExpect
            .poll(
              async () =>
                (await prisma.user.findUniqueOrThrow({ where: { id: account.id } }))
                  .notificationsSeenAt,
            )
            .not.toBeNull();
          await page.reload();
          await page.getByRole("button", { name: /^Your account/ }).click();
          await browserExpect(
            page
              .getByRole("navigation", { name: "Account navigation" })
              .getByRole("link", { name: "Notifications", exact: true }),
          ).toBeVisible();
          await page.getByRole("button", { name: /^Your account/ }).click();
          await browserExpect(page.locator(".notification.unread")).toHaveCount(0);
        }
        await page.getByRole("button", { name: "Clear all", exact: true }).click();
        await browserExpect(page.locator(".toast")).toContainText("Notifications cleared");
        await browserExpect(page.locator("main")).toContainText("You're all caught up");
        const removedInvitation = await page.request.get(`${origin}/invitations/${invitation.id}`);
        expect(removedInvitation.status()).toBe(404);
        await page.getByRole("button", { name: /^Your account/ }).click();
        await page.getByRole("button", { name: "Sign out", exact: true }).click();
        await browserExpect(
          page
            .getByRole("navigation", { name: "Main navigation" })
            .getByRole("link", { name: "Sign in", exact: true }),
        ).toBeVisible();
        // Signed out again, the page is light, whatever was chosen while signed in.
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "light");
        await ready(page, "/settings");
        await browserExpect(page.locator("h1")).toHaveText("Sign in to Ntumie");
      } finally {
        await close();
      }
    }
  }, 60000);
  it("persists account timezone across devices and renders saved dates before hydration", async () => {
    // Earlier journeys deliberately revoke shared sessions; own this fixture.
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `timezone-${crypto.randomUUID()}@example.com`,
      name: "Timezone reader",
    });
    const timezoneToken = signed.headers["set-auth-token"];
    const timezoneCookie =
      (signed.headers["set-cookie"] as unknown as string[])
        .map((value) => value.split(";")[0])
        .find((value) => value.startsWith("better-auth.session_token=")) ?? "";
    expect(timezoneCookie).not.toBe("");
    const profile = (
      await request(app.getHttpServer())
        .get("/api/v1/profile")
        .auth(timezoneToken, { type: "bearer" })
        .expect(200)
    ).body.data;
    // Items show the day they were added (board), so a late UTC time lands on
    // different days in the account zone (UTC+3) and a device zone (UTC-7).
    const at = "2026-10-14T22:30:00.000Z";
    // The reader's byline dates the collection's last update in the reader's timezone.
    const demoTime = `.doc-reader .byline time[datetime="${at}"]`;
    // A published collection with one link added at a fixed time; its item
    // address opens the details that show the time.
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: profile.id } });
    const dated = await prisma.collection.create({
      data: { hubId: hub.id, title: "Dated shelf", visibility: "public", updatedAt: new Date(at) },
    });
    await prisma.resource.create({
      data: {
        collectionId: dated.id,
        kind: "external_link",
        url: `https://fixture-links.dev/dated-${crypto.randomUUID()}`,
        position: 0,
        addedByUserId: profile.id,
        createdAt: new Date(at),
      },
    });
    const datedPath = `/c/${dated.id}`;
    const [name, ...value] = timezoneCookie.split("=");
    const savedCookie = { name, value: value.join("="), url: origin };
    try {
      for (const js of [true]) {
        await request(app.getHttpServer())
          .patch("/api/v1/profile")
          .auth(timezoneToken, { type: "bearer" })
          .send({ timeZone: null })
          .expect(200);
        const context = await browser.newContext({
          javaScriptEnabled: js,
          timezoneId: "America/Los_Angeles",
          locale: "en-GB",
        });
        const closeContext = await diagnosticContext(context);
        try {
          await context.addCookies([savedCookie]);
          const page = await context.newPage();
          await ready(page, "/settings");
          await browserExpect(page.getByLabel("Timezone", { exact: true })).toHaveValue("");
          await page.getByLabel("Timezone", { exact: true }).focus();
          await page.getByLabel("Timezone", { exact: true }).selectOption("Africa/Dar_es_Salaam");
          if (!js) await page.getByRole("button", { name: "Save changes", exact: true }).click();
          await browserExpect
            .poll(
              async () =>
                (await prisma.user.findUniqueOrThrow({ where: { id: profile.id } })).timeZone,
            )
            .toBe("Africa/Dar_es_Salaam");
          if (js) {
            for (const colorScheme of ["light", "dark"] as const) {
              await page.emulateMedia({ colorScheme });
              for (const width of [390, 768, 1280, 1440]) {
                await page.setViewportSize({ width, height: 1000 });
                await page.screenshot({
                  path: `/tmp/timezone-settings-${colorScheme}-${width}.png`,
                  fullPage: true,
                });
                expect(
                  await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                ).toBe(true);
              }
            }
          }
          await ready(page, datedPath);
          await browserExpect(page.locator(demoTime).first()).toHaveText("on 15 Oct 2026");
          // A second device with no JS proves the preference arrives in SSR,
          // independent of both device timezone and browser-local storage.
          const second = await browser.newContext({
            javaScriptEnabled: false,
            timezoneId: "Asia/Tokyo",
          });
          const closeSecond = await diagnosticContext(second);
          try {
            await second.addCookies([savedCookie]);
            const other = await second.newPage();
            await ready(other, datedPath);
            await browserExpect(other.locator(demoTime).first()).toHaveText("on 15 Oct 2026");
          } finally {
            await closeSecond();
          }
          await ready(page, "/settings");
          await browserExpect(page.getByLabel("Timezone", { exact: true })).toHaveValue(
            "Africa/Dar_es_Salaam",
          );
          await page.getByLabel("Timezone", { exact: true }).selectOption("");
          if (!js) await page.getByRole("button", { name: "Save changes", exact: true }).click();
          await browserExpect
            .poll(
              async () =>
                (await prisma.user.findUniqueOrThrow({ where: { id: profile.id } })).timeZone,
            )
            .toBeNull();
          await ready(page, datedPath);
          await browserExpect(page.locator(demoTime).first()).toHaveText("on 14 Oct 2026");
          // A guest still follows the device even if the account prefers elsewhere.
          await request(app.getHttpServer())
            .patch("/api/v1/profile")
            .auth(timezoneToken, { type: "bearer" })
            .send({ timeZone: "Asia/Tokyo" })
            .expect(200);
          await context.clearCookies();
          await ready(page, datedPath);
          await browserExpect(page.locator(demoTime).first()).toHaveText("on 14 Oct 2026");
        } finally {
          await closeContext();
        }
      }
    } finally {
      await request(app.getHttpServer())
        .patch("/api/v1/profile")
        .auth(timezoneToken, { type: "bearer" })
        .send({ timeZone: profile.timeZone })
        .expect(200);
    }
  }, 60000);
  it("stays light while signed out and reserves appearance changes for settings", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        await page.context().addCookies([
          { name: "appearance", value: "dark", url: origin },
          { name: "reader_appearance", value: "dark", url: origin },
        ]);
        // Signed out, every page is light whatever the device or an old cookie says (light-first).
        await page.emulateMedia({ colorScheme: "dark" });
        await ready(page, "/");
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "light");
        await browserExpect(page.locator(".theme-picker")).toHaveCount(0);
        const dark = await page
          .locator("body")
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        await page.emulateMedia({ colorScheme: "light" });
        const light = await page
          .locator("body")
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(dark).toBe(light);
        await page.reload();
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "light");
        await ready(page, "/sign-in");
        await browserExpect(page.locator(".theme-picker")).toHaveCount(0);
        const anonymous = await page.request.post(`${origin}/forms/theme`, {
          headers: { Origin: origin },
          form: { theme: "light" },
          maxRedirects: 0,
        });
        expect(anonymous.status()).toBe(303);
        expect(anonymous.headers().location).toContain("/sign-in");
        expect(anonymous.headers()["set-cookie"]).toBeUndefined();
        expect(
          (await page.context().cookies()).find((cookie) => cookie.name === "appearance")?.value,
        ).toBe("dark");
        await browserSignIn(
          page,
          `reader-theme-${crypto.randomUUID()}@example.com`,
          "/settings?section=device",
        );
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", "dark");
        await browserExpect(
          page.getByRole("group", { name: "Appearance", exact: true }),
        ).toBeVisible();
        const rejected = await page.request.post(`${origin}/forms/theme`, {
          headers: { Origin: "https://untrusted.example" },
          form: { theme: "light" },
        });
        expect(rejected.status()).toBe(403);
        const invalid = await page.request.post(`${origin}/forms/theme`, {
          headers: { Origin: origin },
          form: { theme: "invalid" },
        });
        expect(invalid.status()).toBe(400);
      } finally {
        await close();
      }
    }
  }, 20000);
});

it("[critical] saves a first link-only link through email, preserves retries, then adds another without requiring JavaScript", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `first-link-${crypto.randomUUID()}@example.com`,
      url = `https://fixture-links.dev/first-${crypto.randomUUID()}`;
    const { page, close } = await freshPage(js);
    try {
      await ready(page, "/");
      await page
        .getByRole("main")
        .getByRole("link", { name: "Start a collection", exact: true })
        .click();
      await browserExpect(page).toHaveURL(`${origin}/start`);
      await page.getByLabel("First link", { exact: true }).fill(url);
      await browserExpect(page.getByLabel(readChoice("public"))).toBeChecked();
      await page.getByLabel(readChoice("link")).check();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Where should we send your code?");
      await browserExpect(page.locator(".draft-summary")).toContainText(
        "1 link · Anyone with the link",
      );
      expect(page.url()).not.toContain("fixture-links.dev");
      await browserExpect(
        page.getByRole("button", { name: "Continue with Google", exact: true }),
      ).toHaveCount(0);
      await browserExpect(page.getByRole("button", { name: usePasskey })).toHaveCount(0);
      // The waiting collection stays editable from its summary.
      await page.locator(".draft-summary a").click();
      await browserExpect(page.getByLabel("First link", { exact: true })).toHaveValue(url);
      await browserExpect(page.getByLabel(readChoice("link"))).toBeChecked();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByRole("button", { name: sendCode }).click();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      await browserExpect(page.locator('.start-steps [aria-current="step"]')).toHaveText("Confirm");
      await capturedCode(email, "Verify your email to save your first link · Ntumie");
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
      await page.getByLabel("Six-digit code").fill("000000");
      await page.getByRole("button", { name: "Create collection", exact: true }).click();
      await browserExpect(page.locator(".field-error")).toContainText("That code does not match");
      await browserExpect(page.locator(".draft-summary")).toBeVisible();
      await waitForResend(page);
      await page.getByRole("button", { name: "Send a new code", exact: true }).click();
      await browserExpect(page.locator(".toast")).toContainText("sent a new code");
      const proof = await capturedCode(email, "Verify your email to save your first link · Ntumie");
      expect(proof).toMatch(/^\d{6}$/);
      await page
        .getByLabel("Six-digit code")
        .fill(`${proof.slice(0, 3)}${js ? "-" : " "}${proof.slice(3)}`);
      failCapture = js;
      await page.getByRole("button", { name: "Create collection", exact: true }).click();
      if (js) {
        await browserExpect(page.locator(".form-notice")).toContainText(
          "couldn't confirm the save",
        );
        await browserExpect(page.getByLabel("First link", { exact: true })).toHaveValue(url);
        await browserExpect(page.getByRole("button", { name: /^Your account/ })).toBeVisible();
        const verified = await prisma.user.findUniqueOrThrow({
          where: { email },
          include: { ownedHubs: true },
        });
        expect(verified.ownedHubs).toHaveLength(0);
        failCapture = false;
        await page.reload();
        await page.getByRole("button", { name: "Create collection", exact: true }).click();
      }
      await browserExpect(page.locator("h1")).toHaveText(/^Saved links, \d{1,2} [A-Z][a-z]{2,3}$/);
      await browserExpect(page.locator(".toast")).toContainText("Collection started");
      await browserExpect(page.locator(".doc-reader .byline")).toContainText("1 link");
      await browserExpect(page.locator(".doc-reader .res a").first()).toHaveAttribute("href", url);
      const account = await prisma.user.findUniqueOrThrow({
        where: { email },
        include: { currentHub: true },
      });
      if (!account.currentHub) throw new Error("Missing fixture hub");
      const collections = await prisma.collection.findMany({
        where: { hubId: account.currentHub.id },
      });
      expect(collections).toHaveLength(1);
      expect(collections[0].visibility).toBe("link");
      const id = collections[0].id;
      // The hub's page is the same for its owner as for visitors: a link-only collection isn't on it.
      await page.locator(".doc-reader .byline .hub-link").click();
      await browserExpect(page).toHaveURL(`${origin}/h/${account.currentHub.id}`);
      await browserExpect(page.getByRole("link", { name: "Back to your hub" })).toBeVisible();
      await browserExpect(page.getByRole("link", { name: /^Saved links, / })).toHaveCount(0);
      await ready(page, `/@${account.currentHub.handle}`);
      await browserExpect(page.getByRole("link", { name: "Back to your hub" })).toBeVisible();
      await browserExpect(page.getByRole("link", { name: /^Saved links, / })).toHaveCount(0);
      await ready(page, `/c/${id}`);
      await request(app.getHttpServer()).get(`/api/v1/collections/${id}`).expect(404);
      await browserExpect(page.locator(".doc-reader .byline .hub-link")).toHaveAttribute(
        "href",
        `/h/${account.currentHub.id}`,
      );
      // Renaming happens in the reader's Editing mode (its own journey); here it is set directly.
      await prisma.collection.update({
        where: { id },
        data: {
          title: "A useful little library",
          description: "Useful references for everyday projects.",
          version: { increment: 1 },
        },
      });
      await ready(page, `/c/${id}`);
      await browserExpect(page.locator("h1")).toHaveText("A useful little library");
      await browserExpect(page.locator(".doc-reader .lead")).toHaveText(
        "Useful references for everyday projects.",
      );
      await browserExpect(page.locator(".doc-reader .meta-row")).toHaveCount(0);
      await ready(page, `/capture?collection=${id}`);
      await page.getByLabel("Link", { exact: true }).fill("https://fixture-links.dev/second");
      if (js) {
        await page.waitForTimeout(2100);
        await prisma.session.updateMany({
          where: { userId: account.id },
          data: { expiresAt: new Date(0) },
        });
      }
      await page.getByRole("button", { name: "Save", exact: true }).click();
      if (js) {
        await browserExpect(page.locator("h1")).toHaveText("Verify your email to save this link");
        await page.getByLabel("Email", { exact: true }).fill(email);
        await page.getByRole("button", { name: sendCode }).click();
        await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
        await page.getByLabel("Six-digit code").fill(await capturedCode(email));
        await page.getByRole("button", { name: "Verify and save" }).click();
      }
      await browserExpect(page.locator(".doc-reader .res")).toHaveCount(2);
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      }
      await page.screenshot({ path: `/tmp/first-link-saved-${js}.png`, fullPage: true });
      // Your home's Recent picks it up.
      await page.locator(".bar .mark").click();
      await browserExpect(page).toHaveURL(`${origin}/home`);
      await page
        .getByRole("navigation", { name: "Home" })
        .getByRole("link", { name: "Recent" })
        .click();
      await browserExpect(page.locator(".pick")).toContainText("A useful little library");
      await browserExpect(page.locator(".pick-m")).toContainText("Yours · Updated");
      if (js) {
        await ready(page, "/capture");
        const draftId = await page.locator('input[name="draftId"]').inputValue();
        const data = {
          draftId,
          url: "https://fixture-links.dev/double-submit",
          destination: "new",
        };
        const sessionCookies = (await page.context().cookies())
          .map(({ name, value }) => `${name}=${value}`)
          .join("; ");
        const responses = await Promise.all(
          [1, 2].map(() =>
            fetch(`${origin}/forms/capture-save`, {
              method: "POST",
              body: new URLSearchParams(data),
              headers: { Origin: origin, Cookie: sessionCookies },
              redirect: "manual",
            }),
          ),
        );
        expect(responses[0].status).toBe(303);
        expect(responses[1].status).toBe(303);
        expect(responses[0].headers.get("location")).toBe(responses[1].headers.get("location"));
        expect(await prisma.collection.count({ where: { hubId: account.currentHub.id } })).toBe(2);
        await page.getByRole("button", { name: /^Your account/ }).click();
        await page.getByRole("button", { name: "Sign out", exact: true }).click();
        await browserExpect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
        // Returning signed out, Start creates another collection once confirmed.
        await startDraft(page, "https://fixture-links.dev/returning", { title: "Returning reads" });
        await page.getByLabel("Email", { exact: true }).fill(email);
        await page.getByRole("button", { name: sendCode }).click();
        await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
        await page.getByLabel("Six-digit code").fill(await capturedCode(email));
        await page.getByRole("button", { name: "Create collection", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Returning reads");
        await browserExpect(page.locator(".toast")).toContainText("Collection started");
        expect(await prisma.collection.count({ where: { hubId: account.currentHub.id } })).toBe(3);
      }
    } finally {
      failCapture = false;
      await close();
    }
  }
}, 60000);

it("saves a link from the header into a section, and starts a collection in place", async () => {
  await prisma.requestBudget.deleteMany();
  const email = `save-dialog-${crypto.randomUUID()}@example.com`;
  const signed = await signInHubOwner(app.getHttpServer(), { email });
  const token = signed.headers["set-auth-token"];
  const api = () => request(app.getHttpServer());
  const create = async (title: string) =>
    (
      await api()
        .post("/api/v1/collections")
        .auth(token, { type: "bearer" })
        .send({ title, visibility: "public" })
        .expect(201)
    ).body.data.id as string;
  for (const title of ["Accessibility from the start", "How the web reaches you", "Old notes"])
    await create(title);
  const id = await create("Backend building blocks");
  const section = async (title: string, url: string, position: number) => {
    const item = (
      await api()
        .post(`/api/v1/collections/${id}/resources/external`)
        .auth(token, { type: "bearer" })
        .send({ url, position })
        .expect(201)
    ).body.data;
    return (
      await api()
        .post(`/api/v1/collections/${id}/resources/heading`)
        .auth(token, { type: "bearer" })
        .send({ title, firstItemId: item.id, firstItemVersion: item.version })
        .expect(201)
    ).body.data.id as string;
  };
  const storing = await section("Storing data", "https://fixture-links.dev/storing", 0);
  await section("Caching", "https://fixture-links.dev/caching", 2);
  const { page, close } = await freshPage();
  try {
    await browserSignIn(page, email, `/c/${id}`);
    await browserExpect(page.locator("h1")).toHaveText("Backend building blocks");
    // The header's Save a link opens over the collection, which it preselects.
    await page.getByRole("banner").getByRole("link", { name: "Save a link", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Save a link" });
    await browserExpect(dialog).toBeVisible();
    await page.waitForURL(new RegExp(`/capture\\?collection=${id}`));
    await browserExpect(page.locator("main h1")).toHaveText("Backend building blocks");
    const link = dialog.getByLabel("Link", { exact: true });
    await browserExpect(link).toHaveAttribute("placeholder", "Paste a link");
    // Something that is not an address, or one others can't open, is refused under the link.
    await link.fill("example dot com");
    await link.blur();
    await browserExpect(dialog.locator(".sv-err")).toHaveText(
      "That is not a full link. Start it with https://",
    );
    await link.fill("http://localhost:8085/notebook/");
    await browserExpect(dialog.locator(".sv-err")).toContainText("not on the public web");
    await link.fill("https://fixture-links.dev/one");
    await browserExpect(dialog.locator(".sv-err")).toHaveCount(0);
    await browserExpect(dialog.locator(".sv-preview")).toContainText("fixture-links.dev");
    await browserExpect(dialog.getByLabel("Title", { exact: true })).toHaveCount(0);
    await browserExpect(dialog.locator("#sv-dest")).toHaveText("Backend building blocks");
    // The link lands at the end of the last section unless another is chosen.
    const sectionField = dialog.locator("#sv-sec");
    await browserExpect(sectionField).toHaveText("Caching");
    await sectionField.click();
    await dialog.getByRole("option", { name: /^Storing data/ }).click();
    await browserExpect(sectionField).toHaveText("Storing data");
    await browserExpect(sectionField).toBeFocused();
    await dialog.getByRole("button", { name: "Add a note or tags", exact: true }).click();
    await browserExpect(dialog.getByLabel("Note", { exact: true })).toBeFocused();
    await dialog.getByLabel("Tags", { exact: true }).fill("sql, Video");
    await dialog.getByLabel("Note", { exact: true }).fill("Read the index chapter.");
    // Escape in a step closes only the step; the dialog and what was typed stay.
    await dialog.locator("#sv-dest").click();
    await browserExpect(dialog.getByRole("region", { name: "Choose a collection" })).toBeVisible();
    await page.keyboard.press("Escape");
    await browserExpect(dialog.getByRole("region", { name: "Choose a collection" })).toHaveCount(0);
    await browserExpect(dialog).toBeVisible();
    // Another collection and back keeps the note and tags (the section starts again).
    await dialog.locator("#sv-dest").click();
    await dialog.getByRole("option", { name: "New collection", exact: true }).click();
    await dialog.locator("#sv-aud").click();
    await browserExpect(dialog.getByRole("heading", { name: "Who can read it?" })).toBeVisible();
    await page.keyboard.press("Escape");
    await browserExpect(dialog.getByRole("heading", { name: "Who can read it?" })).toHaveCount(0);
    await browserExpect(dialog).toBeVisible();
    await dialog.locator("#sv-dest").click();
    await dialog.getByRole("option", { name: /^Backend building blocks/ }).click();
    await browserExpect(dialog.getByLabel("Tags", { exact: true })).toHaveValue("sql, Video");
    await browserExpect(dialog.getByLabel("Note", { exact: true })).toHaveValue(
      "Read the index chapter.",
    );
    await sectionField.click();
    await dialog.getByRole("option", { name: /^Storing data/ }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await browserExpect(dialog.getByRole("button", { name: "Save", exact: true })).toBeInViewport();
    await page.setViewportSize({ width: 1280, height: 900 });
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await browserExpect(dialog).toHaveCount(0);
    await page.waitForURL(new RegExp(`/c/${id}\\?`));
    await browserExpect(page.locator(".toast")).toContainText(
      "Saved to Storing data in Backend building blocks",
    );
    const rows = await prisma.resource.findMany({
      where: { collectionId: id },
      orderBy: { position: "asc" },
      include: { tags: { include: { tag: true } } },
    });
    const saved = rows.findIndex((row) => row.url === "https://fixture-links.dev/one");
    expect(rows[saved - 2].id).toBe(storing);
    expect(rows[saved].note).toBe("Read the index chapter.");
    expect(rows[saved].tags.map(({ tag }) => tag.name).sort()).toEqual(["sql", "video"]);
    // Choosing "New collection" starts one in place: no name to type, it is named on the collection.
    await page.getByRole("banner").getByRole("link", { name: "Save a link", exact: true }).click();
    await browserExpect(dialog).toBeVisible();
    await dialog.getByLabel("Link", { exact: true }).fill("https://fixture-links.dev/two");
    await dialog.locator("#sv-dest").click();
    await dialog.getByRole("option", { name: "New collection", exact: true }).click();
    await browserExpect(dialog.locator("#sv-dest")).toHaveText("New collection");
    await browserExpect(dialog.locator("#sv-sec")).toHaveCount(0);
    await browserExpect(dialog.getByLabel("Name", { exact: true })).toHaveCount(0);
    await browserExpect(dialog.locator("#sv-aud")).toHaveAttribute(
      "aria-label",
      "Who can read it: Public",
    );
    await browserExpect(dialog).toContainText(
      "You'll name it and describe it on the collection itself.",
    );
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await browserExpect(page.locator("h1")).toHaveText(/^Saved links, \d{1,2} [A-Z][a-z]{2,3}$/);
    await browserExpect(page.locator(".toast")).toContainText("Collection started");
    // It opens in Editing with its dated name selected, ready to be replaced.
    await page.waitForURL(/[?&]mode=editing(&|$)/);
    const named = page.getByRole("textbox", { name: "Collection name" });
    await browserExpect(named).toBeFocused();
    expect(await page.evaluate(() => getSelection()?.toString())).toMatch(/^Saved links, /);
    await browserExpect(page.locator(".doc-reader .res")).toContainText("fixture-links.dev/two");
    const started = page.url();
    // Escape closes the dialog and returns to the page it was opened from.
    await page.getByRole("banner").getByRole("link", { name: "Save a link", exact: true }).click();
    await browserExpect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await browserExpect(dialog).toHaveCount(0);
    await browserExpect(page.locator("h1")).toHaveText(/^Saved links, /);
    expect(new URL(page.url()).pathname).toBe(new URL(started).pathname);
  } finally {
    await close();
  }
  // Without JavaScript /capture is the same form as a page, and the section
  // goes with the collection it was listed for.
  const plain = await freshPage(false);
  try {
    for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
      const [cookie, ...value] = raw.split(";")[0].split("=");
      await plain.page
        .context()
        .addCookies([{ name: cookie, value: value.join("="), url: origin }]);
    }
    await ready(plain.page, `/capture?collection=${id}`);
    await browserExpect(plain.page.locator("h1")).toHaveText("Save a link");
    await plain.page.getByLabel("Link", { exact: true }).fill("https://fixture-links.dev/three");
    await plain.page
      .getByLabel("Section in Backend building blocks", { exact: true })
      .selectOption({ label: "Storing data" });
    await plain.page.getByRole("radio", { name: /^How the web reaches you/ }).check();
    await plain.page.getByRole("button", { name: "Save", exact: true }).click();
    await browserExpect(plain.page.locator("h1")).toHaveText("How the web reaches you");
    await browserExpect(plain.page.locator(".toast")).toHaveText(
      "Saved to How the web reaches you",
    );
  } finally {
    await plain.close();
  }
}, 60000);

it("saves a link through its collection, section and audience steps, with its errors, with and without JavaScript", async () => {
  const today = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date());
  const shots: string[] = [];
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    // A fresh account each time, so the dated name of a new collection never needs " (2)".
    // Premium: it makes a private collection.
    const signed = await signInHubOwner(
      app.getHttpServer(),
      { email: `save-steps-${js}-${crypto.randomUUID()}@example.com`, name: "Step saver" },
      { plan: "premium" },
    );
    const token = signed.headers["set-auth-token"] as string;
    const userId = signed.body.user.id as string;
    const api = () => request(app.getHttpServer());
    const make = async (title: string, as = token) =>
      (
        await api()
          .post("/api/v1/collections")
          .auth(as, { type: "bearer" })
          .send({ title, visibility: "public" })
          .expect(201)
      ).body.data.id as string;
    const addLink = async (collection: string, url: string, position: number) =>
      (
        await api()
          .post(`/api/v1/collections/${collection}/resources/external`)
          .auth(token, { type: "bearer" })
          .send({ url, position })
          .expect(201)
      ).body.data as { id: string; version: number };
    const addSection = async (collection: string, title: string, url: string, at: number) => {
      const item = await addLink(collection, url, at);
      await api()
        .post(`/api/v1/collections/${collection}/resources/heading`)
        .auth(token, { type: "bearer" })
        .send({ title, firstItemId: item.id, firstItemVersion: item.version })
        .expect(201);
    };
    await make("Old notes");
    const herbs = await make("Kitchen herbs");
    const garden = await make("Garden notes");
    await addSection(garden, "Beds", `https://fixture-links.dev/beds-${js}`, 0);
    await addSection(garden, "Shade", `https://fixture-links.dev/shade-${js}`, 2);
    // Someone else's collection, shared with this person as a contributor, is a destination too.
    const sharer = await signInHubOwner(app.getHttpServer(), {
      email: `save-steps-sharer-${crypto.randomUUID()}@example.com`,
      name: "Allotment owner",
    });
    const allotment = await make("Shared allotment", sharer.headers["set-auth-token"] as string);
    await prisma.collectionShare.create({
      data: { collectionId: allotment, userId, role: "contributor" },
    });
    const links = (collection: string) =>
      prisma.resource.findMany({
        where: { collectionId: collection },
        orderBy: { position: "asc" },
      });
    const { page, close } = await freshPage(js);
    try {
      for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
        const [name, ...value] = raw.split(";")[0].split("=");
        await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      }
      const panel = page.locator(".sv-form");
      const link = page.getByLabel("Link", { exact: true });
      const save = page.getByRole("button", { name: "Save", exact: true });
      const err = page.locator(".sv-err");
      const dest = page.locator("#sv-dest");
      const sec = page.locator("#sv-sec");
      const q = page.locator("#sv-q");
      const option = (name: string | RegExp) => page.getByRole("option", { name });

      // Signed in, Start a collection opens the panel with New collection chosen.
      await ready(page, "/start");
      await browserExpect(page).toHaveURL(`${origin}/capture?new=1`);
      await browserExpect(page.locator("h1")).toHaveText("Save a link");
      if (js) {
        await browserExpect(dest).toHaveText("New collection");
        await browserExpect(page.locator("#sv-aud")).toHaveAttribute(
          "aria-label",
          "Who can read it: Public",
        );
      } else
        await browserExpect(
          page.getByRole("radio", { name: "New collection", exact: true }),
        ).toBeChecked();
      await browserExpect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
      await browserExpect(page.getByLabel(/^Description/)).toHaveCount(0);

      // The collections offered: the person's own and the one shared with them to contribute to.
      await ready(page, `/capture?collection=${garden}`);
      if (js) {
        await browserExpect(dest).toHaveText("Garden notes");
        await dest.click();
        const step = page.getByRole("region", { name: "Choose a collection" });
        await browserExpect(step).toBeVisible();
        await browserExpect(q).toBeFocused();
        await browserExpect(q).toHaveAttribute("placeholder", "Find a collection");
        await browserExpect(step.getByRole("option")).toHaveCount(5);
        await browserExpect(step.getByRole("option").first()).toHaveText("New collection");
        await browserExpect(option(/^Garden notes/)).toContainText("You are here");
        await browserExpect(option(/^Garden notes/)).toHaveAttribute("aria-selected", "true");
        await browserExpect(option(/^Kitchen herbs/)).toContainText("0 links");
        await browserExpect(option(/^Shared allotment/)).toBeVisible();
        // Searching narrows the list (New collection stays), and Enter takes the active option.
        await q.pressSequentially("herb");
        await browserExpect(step.getByRole("option")).toHaveCount(2);
        await browserExpect(step.locator(".sv-opt.active")).toContainText("Kitchen herbs");
        await q.press("Enter");
        await browserExpect(step).toHaveCount(0);
        await browserExpect(dest).toHaveText("Kitchen herbs");
        await browserExpect(dest).toBeFocused();
        // A collection without sections offers to start one.
        await browserExpect(panel.locator(".sv-nosecs")).toContainText(
          "No sections yet · + New section",
        );
        // Escape leaves the step without changing the choice.
        await dest.click();
        await q.press("ArrowDown");
        await q.press("Escape");
        await browserExpect(dest).toHaveText("Kitchen herbs");
        await dest.click();
        await option(/^Garden notes/).click();
        await browserExpect(dest).toHaveText("Garden notes");
        await browserExpect(sec).toHaveText("Shade");
      } else {
        for (const title of ["Garden notes", "Kitchen herbs", "Old notes", "Shared allotment"])
          await browserExpect(
            page.getByRole("radio", { name: new RegExp(`^${title}`) }),
          ).toHaveCount(1);
        await browserExpect(page.getByRole("radio", { name: /^Garden notes/ })).toBeChecked();
        await browserExpect(
          page.getByLabel("Section in Garden notes", { exact: true }).locator("option:checked"),
        ).toHaveText("Shade");
      }

      // The link's errors, under the link.
      if (js) {
        // An empty field is refused, and typing a link clears the error at once.
        await save.click();
        await browserExpect(err).toHaveText("Paste the link you want to save.");
        await browserExpect(link).toBeFocused();
        await link.fill("https://fixture-links.dev/after-empty");
        await browserExpect(err).toHaveCount(0);
        await browserExpect(page.locator(".sv-preview")).toContainText("fixture-links.dev");
        // A bad link says so on Save (Enter), before the field is left.
        await link.fill("not a link");
        await link.press("Enter");
        await browserExpect(err).toHaveText("That is not a full link. Start it with https://");
        await browserExpect(page).toHaveURL(`${origin}/capture?collection=${garden}`);
        await link.fill("https://example.com/page");
        await link.blur();
        await browserExpect(err).toHaveText(
          "That address is kept for examples and tests, so it can't be saved.",
        );
        await link.fill("http://192.168.1.4/router");
        await browserExpect(err).toHaveText(
          "That address is not on the public web, so the people you share with couldn't open it.",
        );
        await link.fill("http://localhost:8085/notebook/");
        await browserExpect(err).toContainText("not on the public web");
        await link.fill("not a link");
        await browserExpect(err).toHaveText("That is not a full link. Start it with https://");
        await save.click();
        await browserExpect(page).toHaveURL(`${origin}/capture?collection=${garden}`);
      } else {
        for (const [typed, message] of [
          ["not a link", "That is not a full link. Start it with https://"],
          [
            "https://example.com/page",
            "That address is kept for examples and tests, so it can't be saved.",
          ],
          ["http://192.168.1.4/router", "not on the public web"],
        ]) {
          await link.fill(typed);
          await save.click();
          // Addresses never enter the address bar, so a refused one isn't kept.
          await browserExpect(err).toContainText(message);
        }
      }
      // A link without its scheme is taken as https://.
      const bare = `fixture-links.dev/scheme-less-${js}`;
      await link.fill(bare);
      if (js) {
        await browserExpect(err).toHaveCount(0);
        await browserExpect(page.locator(".sv-preview")).toContainText("fixture-links.dev");
        await browserExpect(sec).toHaveText("Shade");
      }
      await save.click();
      await page.waitForURL(new RegExp(`/c/${garden}`));
      await browserExpect(page.locator(".toast")).toContainText("Saved to Shade in Garden notes");
      const bareRow = (await links(garden)).find(
        (row) => row.url === `https://fixture-links.dev/scheme-less-${js}`,
      );
      if (!bareRow) throw new Error("The scheme-less link was not saved");
      // It opens at the link: its anchor in the address, the toast's ?saved dropped once read.
      expect(new URL(page.url()).hash).toBe(`#item-${bareRow.id}`);
      await browserExpect(page.locator(`#item-${bareRow.id}`)).toHaveCount(1);
      if (!js) expect(new URL(page.url()).searchParams.get("saved")).toBe(bareRow.id);

      // The same link again says where it already is.
      await ready(page, `/capture?collection=${garden}`);
      await link.fill(`https://${bare}`);
      await save.click();
      await page.waitForURL(/\/capture\/[a-f0-9-]{36}\?notice=already-saved/);
      await browserExpect(err).toHaveText("That link is already in Garden notes.");
      await browserExpect(link).toHaveValue(`https://${bare}`);
      expect((await links(garden)).filter((row) => row.url === `https://${bare}`)).toHaveLength(1);
      if (js) {
        // Another link clears it.
        await link.fill(`https://fixture-links.dev/not-yet-saved-${js}`);
        await browserExpect(err).toHaveCount(0);
      }

      // A new section, named in the panel, lands after the last one, holding the link.
      await ready(page, `/capture?collection=${garden}`);
      await link.fill(`https://fixture-links.dev/new-section-${js}`);
      if (js) {
        await sec.click();
        const step = page.getByRole("region", { name: "Choose a section" });
        await browserExpect(step.getByRole("option")).toHaveText([
          "New section",
          /^Beds\s*1 link/,
          /^Shade\s*2 links/,
          "Above the sections",
        ]);
        await option("New section").click();
        const name = page.locator("#sv-secname");
        await browserExpect(name).toBeFocused();
        await browserExpect(name).toHaveAttribute("placeholder", "Name the new section");
        // Left unnamed, it isn't saved: it asks for the name.
        await save.click();
        await browserExpect(page.locator("#sv-secname-error")).toHaveText("Name the new section.");
        await browserExpect(name).toBeFocused();
        await browserExpect(page).toHaveURL(new RegExp(`/capture\\?collection=${garden}$`));
        // The × goes back to the section it would have used.
        await page.getByRole("button", { name: "Keep the last section instead" }).click();
        await browserExpect(sec).toHaveText("Shade");
        // Typed in the step, the name becomes the new section, chosen with Enter.
        // Pasted in at once, the name is still chosen with Enter.
        await sec.click();
        await q.fill("Zed");
        await browserExpect(step.getByRole("option")).toHaveText(["New section “Zed”"]);
        await q.press("Enter");
        await browserExpect(name).toHaveValue("Zed");
        await page.getByRole("button", { name: "Keep the last section instead" }).click();
        await sec.click();
        await q.pressSequentially("Further reading");
        await browserExpect(step.getByRole("option")).toHaveText(["New section “Further reading”"]);
        await q.press("Enter");
        await browserExpect(name).toHaveValue("Further reading");
        await browserExpect(name).toBeFocused();
      } else {
        await page.getByLabel("Or a new section", { exact: true }).fill("Further reading");
      }
      await save.click();
      await page.waitForURL(new RegExp(`/c/${garden}`));
      await browserExpect(page.locator(".toast")).toContainText(
        "Saved to Further reading in Garden notes",
      );
      const after = await links(garden);
      expect(after.at(-2)?.kind).toBe("heading");
      expect(after.at(-2)?.titleOverride).toBe("Further reading");
      expect(after.at(-1)?.url).toBe(`https://fixture-links.dev/new-section-${js}`);
      expect(new URL(page.url()).hash).toBe(`#item-${after.at(-1)?.id}`);

      // Into a contributor's collection, above its (absent) sections.
      await ready(page, "/capture");
      await link.fill(`https://fixture-links.dev/allotment-${js}`);
      if (js) {
        await dest.click();
        await option(/^Shared allotment/).click();
        await browserExpect(dest).toHaveText("Shared allotment");
      } else await page.getByRole("radio", { name: /^Shared allotment/ }).check();
      await save.click();
      await page.waitForURL(new RegExp(`/c/${allotment}`));
      await browserExpect(page.locator(".toast")).toContainText("Saved to Shared allotment");
      expect((await links(allotment)).map((row) => row.url)).toEqual([
        `https://fixture-links.dev/allotment-${js}`,
      ]);

      // New collection: who can read it is its own step; the collection is named by date.
      await ready(page, "/capture");
      await link.fill(`https://fixture-links.dev/private-${js}`);
      if (js) {
        await dest.click();
        await option("New collection").click();
        const pill = page.locator("#sv-aud");
        await browserExpect(pill).toHaveAttribute("aria-label", "Who can read it: Public");
        await browserExpect(panel).toContainText(
          "You'll name it and describe it on the collection itself.",
        );
        await pill.click();
        await browserExpect(page.getByRole("heading", { name: "Who can read it?" })).toBeFocused();
        await page.getByRole("radio", { name: /^Only people with access/ }).check();
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await browserExpect(pill).toHaveAttribute(
          "aria-label",
          "Who can read it: Only people with access",
        );
        await browserExpect(pill).toBeFocused();
        // Save reads "Saving…" while the save is on its way.
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route(
          "**/forms/capture-save",
          async (route) => {
            await held;
            await route.fallback();
          },
          { times: 1 },
        );
        await save.click();
        await browserExpect(
          page.getByRole("button", { name: "Saving…", exact: true }),
        ).toBeVisible();
        release();
      } else {
        await page.getByRole("radio", { name: "New collection", exact: true }).check();
        await page.getByLabel(readChoice("private")).check();
        await save.click();
      }
      await browserExpect(page.locator("h1")).toHaveText(`Saved links, ${today}`);
      await browserExpect(page).toHaveURL(/\/c\/[a-f0-9-]{36}/);
      await browserExpect(page.locator(".toast")).toContainText(
        "Collection started. Name it, and say what it's for.",
      );
      const started = await prisma.collection.findFirstOrThrow({
        where: { title: `Saved links, ${today}`, hub: { ownerUserId: userId } },
      });
      expect(started.visibility).toBe("private");
      expect(new URL(page.url()).pathname).toBe(`/c/${started.id}`);

      if (js) {
        // A page that can't be reached is said so, with a way to save it anyway.
        const missing = "https://no-such-host.fixture-links.dev/page";
        await page.route("**/api/v1/link-preview?**", (route) =>
          new URL(route.request().url()).searchParams.get("url")?.startsWith(missing)
            ? route.fulfill({
                headers: apiResponseHeaders(),
                json: { data: { url: missing, title: null, status: "no_domain" } },
              })
            : route.continue(),
        );
        await ready(page, `/capture?collection=${herbs}`);
        await link.fill(missing);
        await browserExpect(page.locator(".sv-preview")).toContainText("No preview");
        await save.click();
        const unreachable = page.locator("#sv-unreach");
        await browserExpect(unreachable).toContainText("Not saved. The page could not be reached");
        await browserExpect(page).toHaveURL(`${origin}/capture?collection=${herbs}`);
        await unreachable.getByRole("button", { name: "Save without a preview" }).click();
        await page.waitForURL(new RegExp(`/c/${herbs}`));
        await browserExpect(page.locator(".toast")).toContainText("Saved to Kitchen herbs");
        expect((await links(herbs)).map((row) => row.url)).toEqual([missing]);
        await page.unroute("**/api/v1/link-preview?**");

        // The panel at desktop and phone widths, light and dark, in its four states.
        const shoot = async (state: string) => {
          for (const scheme of ["light", "dark"] as const) {
            // The page carries the account's appearance, so set the theme the way the picker does.
            await page.emulateMedia({ colorScheme: scheme });
            await page.evaluate((theme) => {
              document.documentElement.dataset.theme = theme;
            }, scheme);
            for (const width of [1280, 390]) {
              await page.setViewportSize({ width, height: width < 640 ? 844 : 900 });
              // Field colours ease over 160 ms; let them settle before each picture.
              await page.waitForTimeout(300);
              const fits = await page.evaluate(() =>
                [
                  document.documentElement,
                  document.querySelector("dialog.save-link-dialog"),
                  document.querySelector(".sv-form"),
                ].every((el) => !el || el.scrollWidth <= el.clientWidth),
              );
              expect({ state, scheme, width, fits }).toEqual({ state, scheme, width, fits: true });
              // The fields line up with the heading, and the primary button sits clear of the corner.
              const edges = await page.evaluate(() => {
                const box = (selector: string) =>
                  document.querySelector(selector)?.getBoundingClientRect();
                const panel = box("dialog.save-link-dialog");
                const heading = box("#save-link-title");
                const element = document.querySelector<HTMLElement>(".sv-form");
                const rect = element?.getBoundingClientRect();
                // The panel's own space is the form's padding: its content starts inside it.
                const form = rect && {
                  left:
                    rect.left +
                    Number.parseFloat(getComputedStyle(element as HTMLElement).paddingLeft),
                };
                const primary = [
                  ...document.querySelectorAll<HTMLElement>("dialog .sv-form .btn.primary"),
                ]
                  .find((el) => el.offsetParent)
                  ?.getBoundingClientRect();
                return {
                  aligned: Math.abs((form?.left ?? 0) - (heading?.left ?? -99)) <= 1,
                  inset: (form?.left ?? 0) - (panel?.left ?? 0),
                  clear: !primary || (panel?.right ?? 0) - primary.right >= 16,
                };
              });
              expect({ state, width, ...edges, inset: edges.inset >= 16 }).toEqual({
                state,
                width,
                aligned: true,
                inset: true,
                clear: true,
              });
              const path = `/tmp/save-link-${state}-${scheme}-${width}.png`;
              await page.screenshot({ path });
              shots.push(path);
            }
          }
          await page.emulateMedia({ colorScheme: "light" });
          await page.evaluate(() => {
            document.documentElement.dataset.theme = "light";
          });
          await page.setViewportSize({ width: 1280, height: 900 });
        };
        await ready(page, `/c/${garden}`);
        await page
          .getByRole("banner")
          .getByRole("link", { name: "Save a link", exact: true })
          .click();
        const dialog = page.getByRole("dialog", { name: "Save a link" });
        await browserExpect(dialog).toBeVisible();
        await dialog.getByLabel("Link", { exact: true }).fill("https://fixture-links.dev/pictured");
        await browserExpect(dialog.locator(".sv-preview b")).toHaveText("fixture-links.dev");
        await shoot("form");
        await dialog.locator("#sv-dest").click();
        await shoot("collection-step");
        await dialog.getByRole("option", { name: "New collection" }).click();
        await dialog.locator("#sv-aud").click();
        await shoot("audience-step");
        await dialog.getByRole("button", { name: "Back" }).click();
        await dialog.locator("#sv-dest").click();
        await dialog.getByRole("option", { name: /^Garden notes/ }).click();
        await dialog.locator("#sv-sec").click();
        await dialog.getByRole("option", { name: "New section" }).click();
        await dialog.locator("#sv-secname").fill("Tools");
        await shoot("new-section");
      }
    } finally {
      await close();
    }
  }
  expect(shots).toHaveLength(16);
}, 120000);

it("shows collection descriptions and hub attribution without repeated separators or a nested main scroller", async () => {
  const { page, close } = await freshPage();
  try {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `description-${crypto.randomUUID()}@example.com`,
    });
    const token = signed.headers["set-auth-token"];
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: signed.body.user.id } });
    await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(token, { type: "bearer" })
      .send({
        title: "A field guide to readable interfaces",

        visibility: "public",
        description: "Collected notes and practical references. A second line for reading.",
      })
      .expect(201);
    await ready(page, "/discover?tab=newest");
    const row = page.locator(".collection-item").first();
    await browserExpect(row.locator("p")).toContainText("Collected notes");
    // Cards name the hub (by its mark and name) and how much the guide holds.
    await browserExpect(row.locator(".card-hub")).toHaveText(hub.name);
    await browserExpect(row.locator(".card-hub .hub-mark")).toBeVisible();
    // A count of none is left out (boards); resources always show.
    await browserExpect(row.locator(".card-meta").last()).toHaveText("0 resources");
    expect(await row.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("0px");
    expect(await page.locator("main").evaluate((el) => getComputedStyle(el).overflowY)).toBe(
      "visible",
    );
    await page.locator("main").focus();
    await page.keyboard.press("PageDown");
    expect(await page.locator("main").evaluate((el) => el.scrollTop)).toBe(0);
    await page.screenshot({ path: "/tmp/capture-explore-rows.png", fullPage: true });
  } finally {
    await close();
  }
}, 15000);

describe("collection discussion", () => {
  it("prompts signed-out readers, lets signed-in readers post and reply, shows the contributor's answer and honours the switch", async () => {
    // Earlier journeys end the shared owner's session; this one has its own contributor.
    const curator = (
      await signInHubOwner(app.getHttpServer(), {
        email: `curator-${crypto.randomUUID()}@example.com`,
        name: "Curator",
      })
    ).headers["set-auth-token"] as string;
    for (const js of [true]) {
      const id = (
        await request(app.getHttpServer())
          .post("/api/v1/collections")
          .auth(curator, { type: "bearer" })
          .send({
            title: "Discussion guide",

            visibility: "public",
          })
          .expect(201)
      ).body.data.id as string;
      const { page, close } = await freshPage(js);
      try {
        await ready(page, `/c/${id}`);
        const discussion = page.locator("#comments");
        // Signed out, anyone may write; Post asks to sign in first, keeping what they wrote.
        await page.getByLabel("Add to the discussion").fill(`Where do I start? (${js})`);
        await page.getByRole("button", { name: "Post", exact: true }).click();
        const ask = page.getByRole("dialog", { name: "Sign in to post your comment" });
        await browserExpect(ask).toBeVisible();
        await ask.getByRole("button", { name: "Sign in", exact: true }).click();
        await page.waitForURL((url) => url.pathname === "/sign-in");
        const destination = new URL(page.url()).searchParams.get("returnTo");
        expect(destination).toBe(`/c/${id}?compose=comment#comment-composer`);
        // The sign-in screen says why it's asking.
        await browserExpect(page.locator(".auth-lead")).toHaveText(
          "Sign in to join the discussion.",
        );
        const discussant = `discussant-${crypto.randomUUID()}@example.com`;
        await browserSignIn(page, discussant, destination ?? "");
        await browserExpect(page.locator("h1")).toHaveText("Discussion guide");

        // Back on the collection, the comment is in the box; they post it themselves.
        await browserExpect(page.getByLabel("Add to the discussion")).toHaveValue(
          `Where do I start? (${js})`,
        );
        await browserExpect(discussion.locator(".comment-filter")).toHaveCount(0);
        await page.getByRole("button", { name: "Post", exact: true }).click();
        await browserExpect(page.locator(".toast")).toContainText("Comment posted");
        // Posted, the box starts over: no text and no pointed-at section or link.
        await browserExpect(page.getByLabel("Add to the discussion")).toHaveValue("");
        await browserExpect(page.locator("#comment-composer .refs .ref")).toHaveCount(0);
        const question = discussion.locator("li", { hasText: `Where do I start? (${js})` }).first();
        await browserExpect(question.locator(".msg").first()).toBeVisible();

        await question.locator("summary", { hasText: "Reply" }).first().click();
        if (js) await browserExpect(question.getByLabel(/^Reply to /)).toBeFocused();
        await question.getByLabel(/^Reply to /).fill("Start with the first section.");
        await question.getByRole("button", { name: "Reply", exact: true }).click();
        await browserExpect(page.locator(".toast")).toContainText("Comment posted");
        // The new reply is linked to, so its folded replies open.
        await browserExpect(discussion.locator(".replies")).toContainText(
          "Start with the first section.",
        );

        // A session that ends mid-post: sign in again and the comment is posted.
        await prisma.session.updateMany({
          where: { user: { email: discussant } },
          data: { expiresAt: new Date(0) },
        });
        await page.getByLabel("Add to the discussion").fill(`After a break (${js})`);
        await page.getByRole("button", { name: "Post", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Sign in to Ntumie");
        await browserExpect(page.locator(".auth-lead")).toContainText("post your comment");
        await page.getByLabel("Email", { exact: true }).fill(discussant);
        // Fast earlier actions can still be inside the harness's two-second
        // resend window. Recovery must request a fresh code after that guard
        // (Continue with email sends it).
        await page.waitForTimeout(2100);
        await page.getByRole("button", { name: "Continue with email", exact: true }).click();
        await browserExpect(page, `resume code issued (JavaScript ${js})`).toHaveURL(
          /\/sign-in\/code\?notice=(?:re)?sent/,
        );
        await page.getByLabel("Six-digit code").fill(await capturedCode(discussant));
        await page.getByRole("button", { name: verifyCode }).click();
        await browserExpect
          .poll(() => new URL(page.url()).pathname, {
            message: `resumed discussion (JavaScript ${js})`,
          })
          .toBe(`/c/${id}`);
        await browserExpect(page.locator("h1")).toHaveText("Discussion guide");
        await browserExpect(page.locator(".toast")).toContainText("Comment posted");
        await browserExpect(discussion).toContainText(`After a break (${js})`);

        // A different person signing in on this browser never runs it.
        await prisma.session.updateMany({
          where: { user: { email: discussant } },
          data: { expiresAt: new Date(0) },
        });
        await page.getByLabel("Add to the discussion").fill(`Not theirs (${js})`);
        await page.getByRole("button", { name: "Post", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Sign in to Ntumie");
        const stranger = `stranger-${crypto.randomUUID()}@example.com`;
        await page.getByLabel("Email", { exact: true }).fill(stranger);
        await page.getByRole("button", { name: "Continue with email", exact: true }).click();
        await browserExpect(page, `new account code issued (JavaScript ${js})`).toHaveURL(
          /\/sign-in\/code\?notice=(?:re)?sent/,
        );
        await page.getByLabel("Six-digit code").fill(await capturedCode(stranger));
        await page.getByRole("button", { name: verifyCode }).click();
        await page.getByRole("button", { name: "Create account", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Discussion guide");
        await browserExpect(discussion).not.toContainText(`Not theirs (${js})`);
        expect(
          await prisma.collectionComment.count({ where: { body: `Not theirs (${js})` } }),
        ).toBe(0);

        // The comment box is always open; Cancel appears with a draft and clears it.
        await page.setViewportSize({ width: 1280, height: 700 });
        const composer = page.getByLabel("Add to the discussion");
        await browserExpect(composer).toBeVisible();
        await composer.fill("Draft while browsing");
        if (js) {
          await discussion.getByRole("button", { name: "Cancel", exact: true }).click();
          await browserExpect(composer).toHaveValue("");
          await browserExpect(
            discussion.getByRole("button", { name: "Cancel", exact: true }),
          ).toHaveCount(0);
        }
        await composer.fill("");

        // The contributor (owner) marks the reader's reply as the answer.
        const reply = await prisma.collectionComment.findFirstOrThrow({
          where: { collectionId: id, parentId: { not: null } },
        });
        await request(app.getHttpServer())
          .post(`/api/v1/comments/${reply.id}/accept`)
          .auth(curator, { type: "bearer" })
          .expect(200);
        await request(app.getHttpServer())
          .post(`/api/v1/collections/${id}/comments`)
          .auth(curator, { type: "bearer" })
          .send({ body: `From the contributor (${js})` })
          .expect(201);
        await page.reload();
        // "username Owner 5m": the role and the age sit with the author (prototype).
        const mine = discussion.locator(".msg", { hasText: `From the contributor (${js})` });
        await browserExpect(mine.locator(".who-role")).toHaveText("Owner");
        await browserExpect(mine.locator(".who")).not.toContainText("Curator");
        await browserExpect(mine.locator(".who-time")).toHaveText(/^(now|\d+s|\d+m)$/);
        if (js) await mine.screenshot({ path: "/tmp/comment-contributor.png" });
        // The answer sits right under its question, marked.
        await browserExpect(discussion.locator(".is-ans")).toContainText(
          "Start with the first section.",
        );
        await browserExpect(discussion.locator(".is-ans .answer-tag")).toContainText(
          "Marked as the answer",
        );
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          if (js) await page.screenshot({ path: `/tmp/collection-discussion-${width}.png` });
        }
      } finally {
        await close();
      }
    }
  }, 60000);
});

describe("the reader's bar and Save", () => {
  it("offers Save only on public collections and leaves a collection's bar behind on the home page", async () => {
    const { page, close } = await freshPage(true);
    try {
      // An account of its own: earlier journeys end the shared owner's sessions.
      const signed = await signInHubOwner(
        app.getHttpServer(),
        {
          email: `saver-${crypto.randomUUID()}@example.com`,
          name: "Saver",
        },
        { plan: "premium" },
      );
      const token = signed.headers["set-auth-token"] as string;
      const session = (signed.headers["set-cookie"] as unknown as string[])
        .map((entry) => entry.split(";")[0])
        .find((entry) => entry.startsWith("better-auth.session_token="));
      if (!session) throw new Error("Expected a session cookie");
      const [name, ...value] = session.split("=");
      await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      const make = async (title: string, visibility: Visibility) =>
        (
          await request(app.getHttpServer())
            .post("/api/v1/collections")
            .auth(token, { type: "bearer" })
            .send({ title, visibility })
            .expect(201)
        ).body.data.id as string;
      // A keeper's strip has no Save (prototype toolbar): their own collections are theirs already.
      await ready(page, `/c/${await make("Kept to myself", "private")}`);
      await browserExpect(page.locator(".reader-strip .keep-ic")).toHaveCount(0);
      const published = await make("Saved from the reader", "public");
      await ready(page, `/c/${published}`);
      await browserExpect(page.locator(".reader-strip .keep-ic")).toHaveCount(0);
      await browserExpect(page.locator(".bar .bar-page")).toHaveCount(1);
      // Signed out, a reader of a public collection is offered Save (it asks them to sign in first),
      // and the wordmark goes home: a client navigation keeps none of the collection's bar.
      await page.context().clearCookies();
      await ready(page, `/c/${published}`);
      await browserExpect(page.locator(".reader-strip .keep-ic")).toHaveCount(1);
      await browserExpect(page.locator(".bar .bar-page")).toHaveCount(1);
      await page.locator(".bar .wordmark").click();
      await page.waitForURL(`${origin}/`);
      await browserExpect(page.locator(".bar .bar-page")).toHaveCount(0);
    } finally {
      await close();
    }
  }, 60000);
});

describe("editing in place", () => {
  type Account = { token: string; id: string; cookies: string[] };
  let keeper: Account;
  let helper: Account;
  let reader: Account;
  const shots = process.env.BROWSER_SHOTS_DIR;
  const api = () => request(app.getHttpServer());
  const account = async (name: string): Promise<Account> => {
    const signed = await signInHubOwner(
      app.getHttpServer(),
      {
        email: `${name.toLowerCase().replace(/\W+/g, "-")}-${crypto.randomUUID()}@example.com`,
        name,
      },
      { plan: "premium" },
    );
    return {
      token: signed.headers["set-auth-token"] as string,
      id: signed.body.user.id,
      cookies: signed.headers["set-cookie"] as unknown as string[],
    };
  };
  beforeAll(async () => {
    keeper = await account("Edit keeper");
    helper = await account("Edit helper");
    reader = await account("Edit reader");
  });
  const signInAs = async (page: Page, who: Account) => {
    for (const raw of who.cookies) {
      const [name, ...value] = raw.split(";")[0].split("=");
      await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
    }
  };
  const titles = new Map<string, string>();
  const lookedUp = (url: string, title: string) =>
    prisma.linkMetadata.upsert({
      where: { url },
      create: { url, title, state: "ready", fetchedAt: new Date() },
      update: { title, state: "ready", fetchedAt: new Date() },
    });
  /** A private collection of the keeper's with these links (titled as a lookup would). */
  const collection = async (title: string, links: string[]) => {
    const id = (
      await api()
        .post("/api/v1/collections")
        .auth(keeper.token, { type: "bearer" })
        .send({ title, visibility: "private" })
        .expect(201)
    ).body.data.id as string;
    const items: string[] = [];
    for (const [position, linkTitle] of links.entries()) {
      const url = `https://fixture-links.dev/edit/${crypto.randomUUID()}`;
      const made = await api()
        .post(`/api/v1/collections/${id}/resources/external`)
        .auth(keeper.token, { type: "bearer" })
        .send({ url, position })
        .expect(201);
      await lookedUp(url, linkTitle);
      titles.set(url, linkTitle);
      items.push(made.body.data.id);
    }
    return { id, items };
  };
  /** A heading before an item (its current version read first), or at the end. */
  const heading = async (id: string, title: string, beforeId?: string) => {
    const before = beforeId
      ? await prisma.resource.findUniqueOrThrow({ where: { id: beforeId } })
      : undefined;
    return (
      await api()
        .post(`/api/v1/collections/${id}/resources/heading`)
        .auth(keeper.token, { type: "bearer" })
        .send({
          title,
          ...(before ? { firstItemId: before.id, firstItemVersion: Number(before.version) } : {}),
        })
        .expect(201)
    ).body.data.id as string;
  };
  /** The collection's lines in order: link titles, and "# Section" for headings. */
  const order = async (id: string) =>
    (
      await prisma.resource.findMany({ where: { collectionId: id }, orderBy: { position: "asc" } })
    ).map((row) =>
      row.kind === "heading"
        ? `# ${row.titleOverride ?? ""}`
        : (titles.get(row.url ?? "") ?? row.url),
    );
  const share = (collectionId: string, who: Account, role: "viewer" | "contributor") =>
    prisma.collectionShare.create({ data: { collectionId, userId: who.id, role } });
  const fits = (page: Page) => page.locator("#slash-menu [role=option] b");
  const noOverflow = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  it("names, describes, notes and tags a collection in place, opened from the mode menu", async () => {
    const { id } = await collection("Garden reading", ["First page", "Second page"]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}`);
      // The mode menu offers Editing first, described, for those who can edit.
      await page.locator(".reader-strip .mode-btn").click();
      const modes = page.locator("#reader-mode .mode-item");
      await browserExpect(modes).toHaveCount(3);
      await browserExpect(modes.first()).toContainText("Editing");
      await browserExpect(modes.first()).toContainText("Add, arrange and describe links");
      await modes.first().click();
      await page.waitForURL(new RegExp(`/c/${id}\\?mode=editing$`));
      await browserExpect(page.locator(".reader-strip .mode-btn")).toHaveAttribute(
        "aria-label",
        "View: Editing",
      );
      // The title and description edit in place; Enter on the title goes to the description.
      const title = page.getByRole("textbox", { name: "Collection name" });
      await title.click();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type("Renamed in place");
      await page.keyboard.press("Enter");
      const about = page.getByRole("textbox", { name: "What this collection is for" });
      await browserExpect(about).toBeFocused();
      await page.keyboard.type("Books and pages for the beds.");
      await about.blur();
      await browserExpect
        .poll(async () => prisma.collection.findUniqueOrThrow({ where: { id } }))
        .toMatchObject({ title: "Renamed in place", description: "Books and pages for the beds." });
      // A + beside a link opens a line under it; "/" lists the kinds that fit under a bare link.
      await page.getByRole("button", { name: "Add a line below First page", exact: true }).click();
      const line = page.getByRole("combobox", { name: "Add a line" });
      await browserExpect(line).toBeFocused();
      await browserExpect(line).toHaveAttribute(
        "data-placeholder",
        "Type / for a link, section, note or tag, or paste a link",
      );
      await page.keyboard.type("/");
      await browserExpect(fits(page)).toHaveText(["Link", "Section", "Note", "Tag"]);
      await page.keyboard.type("no");
      await browserExpect(fits(page)).toHaveText(["Note"]);
      await page.keyboard.press("Enter");
      const note = page.getByRole("textbox", { name: "Note on First page" });
      await browserExpect(note).toBeFocused();
      await browserExpect(note).toHaveAttribute("data-placeholder", "Why it's here");
      await page.keyboard.type("Start with the soil chapter.");
      await note.blur();
      await browserExpect
        .poll(
          async () =>
            (
              await prisma.resource.findFirst({
                where: { collectionId: id },
                orderBy: { position: "asc" },
              })
            )?.note,
        )
        .toBe("Start with the soil chapter.");
      // Under a link with a note, the menu leaves Note out.
      await page.getByRole("button", { name: "Add a line below First page", exact: true }).click();
      await page.keyboard.type("/");
      await browserExpect(fits(page)).toHaveText(["Link", "Section", "Tag"]);
      // The tag field: comma or space makes a chip, Enter on empty saves.
      await page.keyboard.type("tag");
      await page.keyboard.press("Enter");
      const tags = page.getByLabel("Tags for First page", { exact: true });
      await browserExpect(tags).toBeFocused();
      await page.keyboard.type("Soil, beds ");
      const chips = page.locator(".tagfield .chip-t");
      await browserExpect(chips).toHaveText(["soil", "beds"]);
      // The field is a chips box: the page's field border stays off its input.
      expect(await tags.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("0px");
      await page.keyboard.type("compost");
      await page.keyboard.press("Enter");
      await browserExpect(chips).toHaveText(["soil", "beds", "compost"]);
      await page.keyboard.press("Enter");
      await browserExpect(page.locator(".tagfield")).toHaveCount(0);
      const first = page.locator(".res").filter({ hasText: "First page" });
      await browserExpect(first.locator(".tag-wrap .tag")).toHaveText(["soil", "beds", "compost"]);
      await browserExpect(
        page.getByRole("button", { name: "Move or remove First page", exact: true }),
      ).toBeFocused();
      const savedTags = async () =>
        (
          await prisma.resource.findFirstOrThrow({
            where: { collectionId: id, note: { not: null } },
            include: { tags: { include: { tag: true } } },
          })
        ).tags
          .map(({ tag }) => tag.name)
          .sort();
      await browserExpect.poll(savedTags).toEqual(["beds", "compost", "soil"]);
      // At most 8: a ninth says why it isn't added.
      await page.getByRole("button", { name: "Add a line below First page", exact: true }).click();
      await page.keyboard.type("/tag");
      await page.keyboard.press("Enter");
      await browserExpect(tags).toBeFocused();
      await page.keyboard.type("one two three four five ");
      await browserExpect(chips).toHaveCount(8);
      await browserExpect(tags).toBeFocused();
      await page.keyboard.type("seven,");
      await browserExpect(page.locator(".toast")).toContainText("A link has at most 8 tags.");
      await browserExpect(chips).toHaveCount(8);
      await page.keyboard.press("Escape");
      await browserExpect.poll(async () => (await savedTags()).length).toBe(8);
      // A tag's × takes it off the link.
      await first.getByRole("button", { name: "Remove the tag one", exact: true }).click();
      await browserExpect.poll(async () => (await savedTags()).length).toBe(7);
      // What was typed is there after a reload.
      await page.reload();
      await browserExpect(title).toHaveText("Renamed in place");
      await browserExpect(about).toHaveText("Books and pages for the beds.");
      await browserExpect(note).toHaveText("Start with the soil chapter.");
      // Screens at desktop and phone, light and dark; nothing scrolls sideways.
      for (const scheme of ["light", "dark"] as const) {
        // Signed in, the account's appearance (a cookie set in Settings) chooses the theme.
        await page.context().addCookies([{ name: "appearance", value: scheme, url: origin }]);
        await page.reload();
        await browserExpect(page.locator("html")).toHaveAttribute("data-theme", scheme);
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 900 });
          expect(await noOverflow(page)).toBe(true);
          if (shots)
            await page.screenshot({
              path: `${shots}/editing-${width}-${scheme}.png`,
              fullPage: true,
            });
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
      // A click on a line selects it (a tag would filter, the title would open with Ctrl).
      await first.locator(".res-site").click();
      await browserExpect(first).toHaveClass(/\bsel\b/);
      const handle = first.getByRole("button", { name: "Move or remove First page" });
      await handle.click();
      await browserExpect(page.getByRole("menu")).toBeVisible();
      expect((await page.getByRole("menu").boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect(await noOverflow(page)).toBe(true);
      if (shots) await page.screenshot({ path: `${shots}/editing-390-menu.png` });
    } finally {
      await close();
    }
  }, 90000);

  it("adds a pasted link at the end, its title arriving after", async () => {
    const { id } = await collection("Pasted links", ["Already here"]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}?mode=editing`);
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      const url = `https://fixture-links.dev/edit/pasted-${crypto.randomUUID()}`;
      await page.evaluate((text) => navigator.clipboard.writeText(text), url);
      const end = page.locator(".res-end .slash-line");
      await end.click();
      await browserExpect(end).toBeFocused();
      await page.keyboard.press("ControlOrMeta+V");
      const added = page.locator(".res").filter({ hasText: url });
      await browserExpect(added).toBeVisible();
      await browserExpect(added.locator(".res-desc")).toHaveText("Looking up the page…");
      await browserExpect(
        page.getByRole("button", { name: `Move or remove ${url}` }),
      ).toBeFocused();
      await browserExpect.poll(async () => (await order(id)).length).toBe(2);
      expect((await order(id))[1]).toBe(url);
      // The lookup finishes behind the page; the editor reads the title in.
      await lookedUp(url, "A page that was pasted");
      await browserExpect(
        page.locator(".res-a", { hasText: "A page that was pasted" }),
      ).toBeVisible({
        timeout: 10000,
      });
      // The same link again says so.
      await end.click();
      await page.keyboard.type(url);
      await page.keyboard.press("Enter");
      await browserExpect(page.locator(".toast")).toContainText(
        "That link is already in this collection.",
      );
      expect(await order(id)).toHaveLength(2);
    } finally {
      await close();
    }
  }, 60000);

  it("adds a section in the middle, names and edits it, and keeps an empty one from readers", async () => {
    const { id, items } = await collection("Sectioned", ["Alpha", "Beta", "Gamma"]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}?mode=editing`);
      await page.getByRole("button", { name: "Add a line below Alpha", exact: true }).click();
      await page.keyboard.type("/sec");
      await browserExpect(fits(page)).toHaveText(["Section"]);
      await page.keyboard.press("Enter");
      // The new section takes the lines after it; it is saved once named.
      const draft = page.getByRole("textbox", { name: "New section title" });
      await browserExpect(draft).toBeFocused();
      await browserExpect(page.locator(".sec-empty")).toHaveCount(0);
      expect(await order(id)).toEqual(["Alpha", "Beta", "Gamma"]);
      await page.keyboard.type("Middle");
      await page.keyboard.press("Enter");
      await browserExpect.poll(() => order(id)).toEqual(["Alpha", "# Middle", "Beta", "Gamma"]);
      await browserExpect(page.getByRole("textbox", { name: "What Middle is for" })).toBeFocused();
      await page.keyboard.type("The ones in between.");
      await page.getByRole("textbox", { name: "What Middle is for" }).blur();
      await browserExpect
        .poll(
          async () =>
            (await prisma.resource.findFirst({ where: { collectionId: id, kind: "heading" } }))
              ?.sectionDescription,
        )
        .toBe("The ones in between.");
      // At the top of a section without a description, the menu offers one.
      await page.getByRole("textbox", { name: "What Middle is for" }).click();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Backspace");
      await browserExpect(page.getByRole("textbox", { name: "What Middle is for" })).toHaveCount(0);
      await browserExpect
        .poll(
          async () =>
            (await prisma.resource.findFirst({ where: { collectionId: id, kind: "heading" } }))
              ?.sectionDescription,
        )
        .toBeNull();
      await page
        .getByRole("button", { name: "Add a line at the top of Middle", exact: true })
        .click();
      await page.keyboard.type("/");
      await browserExpect(fits(page)).toHaveText(["Link", "Section", "Section description"]);
      await page.keyboard.press("Escape");
      // A section's title edits in place.
      const sectionTitle = page.getByRole("textbox", { name: "Section title: Middle" });
      await sectionTitle.click();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type("Centre");
      await sectionTitle.blur();
      await browserExpect.poll(() => order(id)).toEqual(["Alpha", "# Centre", "Beta", "Gamma"]);
      // An empty section: a hint in Editing, nothing for readers or the side list.
      await heading(id, "Later");
      expect(items).toHaveLength(3);
      await page.reload();
      const later = page.locator(".sec", {
        has: page.getByRole("textbox", { name: "Section title: Later" }),
      });
      await browserExpect(later.locator(".sec-empty")).toHaveText(
        "A section can't be empty: add a link to it.",
      );
      await ready(page, `/c/${id}`);
      await browserExpect(page.locator(".doc h2")).toHaveText(["Centre"]);
      await browserExpect(page.locator(".rail")).toContainText("Centre");
      await browserExpect(page.locator(".rail")).not.toContainText("Later");
      await browserExpect(page.locator(".byline")).toContainText("1 section");
    } finally {
      await close();
    }
  }, 60000);

  it("moves links with Alt+arrows and the handle menu, and removes a section into the one above", async () => {
    const { id, items } = await collection("Ordered", ["Ant", "Bee", "Cat"]);
    await heading(id, "Second", items[2]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}?mode=editing`);
      const handle = page.getByRole("button", { name: "Move or remove Ant", exact: true });
      await handle.focus();
      await page.keyboard.press("Alt+ArrowDown");
      await browserExpect.poll(() => order(id)).toEqual(["Bee", "Ant", "# Second", "Cat"]);
      await browserExpect(page.locator(".toast")).toContainText("Moved down");
      await browserExpect(handle).toBeFocused();
      // Off the section's end, a link goes into the next one; each move reads the last one's versions.
      await page.keyboard.press("Alt+ArrowDown");
      await page.keyboard.press("Alt+ArrowDown");
      await browserExpect.poll(() => order(id)).toEqual(["Bee", "# Second", "Cat", "Ant"]);
      await browserExpect(page.locator(".edit-status")).toHaveCount(0);
      await page.getByRole("button", { name: "Move or remove Ant", exact: true }).click();
      const menu = page.getByRole("menu");
      await browserExpect(menu.getByRole("menuitem")).toHaveText([
        "Move up",
        "Move down",
        "Remove link",
      ]);
      await browserExpect(menu.getByRole("menuitem").first()).toBeFocused();
      await menu.getByRole("menuitem", { name: "Move up" }).click();
      await browserExpect.poll(() => order(id)).toEqual(["Bee", "# Second", "Ant", "Cat"]);
      await page.reload();
      await browserExpect(page.locator(".res-a")).toHaveText(["Bee", "Ant", "Cat"]);
      // Removing a section keeps its links: they join the top.
      await page
        .getByRole("button", { name: "Move or remove the section Second", exact: true })
        .click();
      await browserExpect(menu.getByRole("menuitem").last()).toHaveText("Remove section");
      await menu.getByRole("menuitem", { name: "Remove section" }).click();
      await browserExpect(page.locator(".toast")).toContainText(
        "Section removed; its links joined the top.",
      );
      await browserExpect.poll(() => order(id)).toEqual(["Bee", "Ant", "Cat"]);
      // A link removed from its menu goes.
      await page.getByRole("button", { name: "Move or remove Cat", exact: true }).click();
      await menu.getByRole("menuitem", { name: "Remove link" }).click();
      await browserExpect(page.locator(".toast")).toContainText("Removed Cat.");
      await browserExpect.poll(() => order(id)).toEqual(["Bee", "Ant"]);
      // Under another section, a removed section's links join that one, named.
      await heading(id, "Upper", items[1]);
      await heading(id, "Lower", items[0]);
      expect(await order(id)).toEqual(["# Upper", "Bee", "# Lower", "Ant"]);
      await page.reload();
      await page
        .getByRole("button", { name: "Move or remove the section Lower", exact: true })
        .click();
      await menu.getByRole("menuitem", { name: "Remove section" }).click();
      await browserExpect(page.locator(".toast")).toContainText(
        "Section removed; its links joined “Upper”.",
      );
      await browserExpect.poll(() => order(id)).toEqual(["# Upper", "Bee", "Ant"]);
    } finally {
      await close();
    }
  }, 60000);

  it("drags lines onto lines and sections, and keeps a section's controls off its first link's", async () => {
    const { id, items } = await collection("Dragged", ["Pea", "Quince", "Radish", "Sage"]);
    await heading(id, "Box", items[2]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}?mode=editing`);
      expect(await order(id)).toEqual(["Pea", "Quince", "# Box", "Radish", "Sage"]);
      const handleOf = (name: string) =>
        page.getByRole("button", { name: `Move or remove ${name}`, exact: true });
      const line = (name: string) => page.locator(".res").filter({ hasText: name });
      // Onto a link inside a section: it lands before that link, not at the section's top.
      await handleOf("Pea").dragTo(line("Sage"));
      await browserExpect
        .poll(() => order(id))
        .toEqual(["Quince", "# Box", "Radish", "Pea", "Sage"]);
      // Onto a section's title: it lands at the top of the section.
      await handleOf("Sage").dragTo(page.getByRole("textbox", { name: "Section title: Box" }));
      await browserExpect
        .poll(() => order(id))
        .toEqual(["Quince", "# Box", "Sage", "Radish", "Pea"]);
      // Onto itself, nothing moves.
      await handleOf("Radish").dragTo(line("Radish"));
      await page.waitForTimeout(500);
      expect(await order(id)).toEqual(["Quince", "# Box", "Sage", "Radish", "Pea"]);
      await browserExpect(page.locator(".edit-status")).toHaveCount(0);
      // A section's handle and + never sit on its first link's, at any width.
      const apart = async () => {
        const box = page.locator(".sec").first();
        const mine = [box.locator(":scope > .sec-handle"), box.locator(":scope > .sec-add")];
        const first = box.locator(".res").first();
        const theirs = [first.locator(".handle"), first.locator(".add-after")];
        for (const a of mine)
          for (const b of theirs) {
            const [p, q] = [await a.boundingBox(), await b.boundingBox()];
            if (!p || !q) throw new Error("Expected the controls to be laid out");
            const overlap =
              p.x < q.x + q.width &&
              q.x < p.x + p.width &&
              p.y < q.y + q.height &&
              q.y < p.y + p.height;
            expect(overlap).toBe(false);
          }
      };
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await apart();
        expect(await noOverflow(page)).toBe(true);
      }
      // The editor in its states, light and dark, desktop and phone.
      if (shots)
        for (const scheme of ["light", "dark"] as const) {
          await page.context().addCookies([{ name: "appearance", value: scheme, url: origin }]);
          for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 900 });
            await page.reload();
            await line("Quince").locator(".res-site").click();
            await page.getByRole("textbox", { name: "Section title: Box" }).hover();
            await page.screenshot({ path: `${shots}/states-${width}-${scheme}-selected.png` });
            await page.getByRole("button", { name: "Add a line below Sage", exact: true }).click();
            await page.keyboard.type("/");
            await browserExpect(fits(page)).toHaveText([
              "Link",
              "Section",
              "Section description",
              "Note",
              "Tag",
            ]);
            await page.screenshot({ path: `${shots}/states-${width}-${scheme}-slash.png` });
            await page.keyboard.type("tag");
            await page.keyboard.press("Enter");
            await page.keyboard.type("herbs ");
            await page.screenshot({ path: `${shots}/states-${width}-${scheme}-tags.png` });
            await page.keyboard.press("Escape");
          }
        }
    } finally {
      await close();
    }
  }, 120000);

  it("lets a contributor edit without the owner's actions, and gives a viewer the reader", async () => {
    const { id } = await collection("Shared to edit", ["Shared page"]);
    await share(id, helper, "contributor");
    await share(id, reader, "viewer");
    const contributor = await freshPage();
    try {
      await signInAs(contributor.page, helper);
      await ready(contributor.page, `/c/${id}?mode=editing`);
      const title = contributor.page.getByRole("textbox", { name: "Collection name" });
      await title.click();
      await contributor.page.keyboard.press("ControlOrMeta+A");
      await contributor.page.keyboard.type("Renamed by a contributor");
      await title.blur();
      await browserExpect
        .poll(async () => (await prisma.collection.findUniqueOrThrow({ where: { id } })).title)
        .toBe("Renamed by a contributor");
      await browserExpect(contributor.page.locator(".reader-strip .tb-actions")).toHaveCount(0);
      for (const name of ["Manage access", "Delete collection"])
        await browserExpect(
          contributor.page.getByRole("button", { name, exact: true }),
        ).toHaveCount(0);
      await browserExpect(contributor.page.locator(".reader-strip .keep-ic")).toHaveCount(0);
    } finally {
      await contributor.close();
    }
    const viewer = await freshPage();
    try {
      await signInAs(viewer.page, reader);
      await ready(viewer.page, `/c/${id}?mode=editing`);
      await browserExpect(viewer.page.locator("h1")).toHaveText("Renamed by a contributor");
      await browserExpect(viewer.page.locator(".sheet.editing")).toHaveCount(0);
      await browserExpect(viewer.page.locator("[contenteditable]")).toHaveCount(0);
      await browserExpect(
        viewer.page.locator("#reader-mode .mode-item", { hasText: "Editing" }),
      ).toHaveCount(0);
    } finally {
      await viewer.close();
    }
  }, 60000);

  it("offers no Editing without JavaScript, and says it needs it", async () => {
    const { id } = await collection("Read without script", ["Plain page"]);
    const { page, close } = await freshPage(false);
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}`);
      await page.locator(".reader-strip .mode-btn").click();
      const modes = page.locator("#reader-mode .mode-item");
      await browserExpect(modes).toHaveCount(2);
      await browserExpect(modes.first()).toContainText("Compact");
      // Asked for anyway, Editing says it needs JavaScript (in <noscript>, which Playwright's
      // script-off mode still parses as scripted, so the served page is read).
      const asked = await page.request.get(`${origin}/c/${id}?mode=editing`);
      expect(await asked.text()).toContain("Editing needs JavaScript.");
    } finally {
      await close();
    }
  }, 60000);

  it("renames in Editing, then changes General access, then renames again, each on the current version", async () => {
    const { id } = await collection("Version drift", ["Only page"]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}?mode=editing`);
      const title = page.getByRole("textbox", { name: "Collection name" });
      const rename = async (to: string) => {
        await title.click();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.type(to);
        await title.blur();
        await browserExpect
          .poll(async () => (await prisma.collection.findUniqueOrThrow({ where: { id } })).title)
          .toBe(to);
      };
      await rename("Drift renamed");
      // Manage access, rendered before the rename, still changes General access.
      const access = await openAccess(page);
      await access.getByLabel("Who can read it", { exact: true }).selectOption("link");
      await browserExpect(access.locator(".toast")).toContainText(
        "Anyone with the link can now read it.",
      );
      await browserExpect
        .poll(async () => (await prisma.collection.findUniqueOrThrow({ where: { id } })).visibility)
        .toBe("link");
      await page.keyboard.press("Escape");
      // And the editor, after the access change, still saves its title.
      await rename("Drift renamed again");
      await browserExpect(page.getByText("Someone else changed this collection")).toHaveCount(0);
    } finally {
      await close();
    }
  }, 60000);

  it("deletes a collection from the keeper's toolbar after asking", async () => {
    const { id } = await collection("Soon gone", ["One", "Two"]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}?mode=editing`);
      await page
        .locator(".reader-strip .tb-actions")
        .getByRole("button", { name: "Delete collection", exact: true })
        .click();
      const dialog = page.getByRole("dialog", { name: "Delete “Soon gone”?" });
      await browserExpect(dialog).toBeVisible();
      await browserExpect(dialog.locator(".act-t")).toHaveText(
        "It leaves your hub with its 2 links and its discussion. People you shared it with lose access. This can't be undone.",
      );
      // As the prototype's popup, its verb takes focus once it can act; there is no title band.
      await browserExpect(
        dialog.getByRole("button", { name: "Delete", exact: true }),
      ).toBeFocused();
      await browserExpect(dialog.getByText("Delete collection", { exact: true })).toHaveCount(0);
      if (shots) await page.screenshot({ path: `${shots}/delete-1440.png` });
      // Cancel keeps it.
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await browserExpect(dialog).toBeHidden();
      await page
        .locator(".reader-strip .tb-actions")
        .getByRole("button", { name: "Delete collection", exact: true })
        .click();
      // Changed after the popup opened: Delete is refused, says why, and reads it again.
      await browserExpect(
        dialog.getByRole("button", { name: "Delete", exact: true }),
      ).toBeEnabled();
      await prisma.collection.update({ where: { id }, data: { version: { increment: 1 } } });
      await dialog.getByRole("button", { name: "Delete", exact: true }).click();
      await browserExpect(dialog.getByRole("alert")).toHaveText(
        "Something changed since this opened. Check it again before deleting.",
      );
      await browserExpect(
        dialog.getByRole("button", { name: "Delete", exact: true }),
      ).toBeEnabled();
      await browserExpect(dialog.getByRole("alert")).toHaveText(
        "Something changed since this opened. Check it again before deleting.",
      );
      expect(await prisma.collection.findUnique({ where: { id } })).not.toBeNull();
      await dialog.getByRole("button", { name: "Delete", exact: true }).click();
      await page.waitForURL(`${origin}/manage/content?notice=collection-deleted`);
      await browserExpect(page.locator(".toast")).toContainText("Collection deleted.");
      expect(await prisma.collection.findUnique({ where: { id } })).toBeNull();
    } finally {
      await close();
    }
  }, 60000);

  it("exports a collection as PDF, Word or Markdown for keepers and contributors", async () => {
    const { id } = await collection("Exported guide", ["First page", "Second page"]);
    await prisma.collectionShare.create({
      data: { collectionId: id, userId: helper.id, role: "contributor" },
    });
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}`);
      const open = () =>
        page.locator(".reader-strip").getByRole("button", { name: "Export", exact: true }).click();
      await open();
      const dialog = page.getByRole("dialog", { name: "Export “Exported guide”" });
      await browserExpect(dialog).toBeVisible();
      await browserExpect(dialog.locator(".act-t")).toHaveText(
        "One file, to read, print or pass on.",
      );
      await browserExpect(dialog.getByRole("radio", { name: /PDF/ })).toBeChecked();
      if (shots) await page.screenshot({ path: `${shots}/export-1440.png` });
      const pdf = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Export", exact: true }).click();
      expect((await pdf).suggestedFilename()).toBe("exported-guide.pdf");
      await ready(page, `/c/${id}`);
      await open();
      await dialog.getByRole("radio", { name: /Markdown/ }).check();
      const md = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Export", exact: true }).click();
      const file = await md;
      expect(file.suggestedFilename()).toBe("exported-guide.md");
      const text = await Bun.file((await file.path()) as string).text();
      expect(text).toContain("# Exported guide");
      expect(text).toContain("- [First page](");
    } finally {
      await close();
    }
    // A contributor exports too; a reader gets no Export.
    const helping = await freshPage();
    try {
      await signInAs(helping.page, helper);
      await ready(helping.page, `/c/${id}`);
      await browserExpect(
        helping.page.locator(".reader-strip").getByRole("button", { name: "Export", exact: true }),
      ).toBeVisible();
    } finally {
      await helping.close();
    }
    await prisma.collectionShare.update({
      where: { collectionId_userId: { collectionId: id, userId: helper.id } },
      data: { role: "viewer" },
    });
    const reading = await freshPage();
    try {
      await signInAs(reading.page, helper);
      await ready(reading.page, `/c/${id}`);
      await browserExpect(
        reading.page.locator(".reader-strip").getByRole("button", { name: "Export", exact: true }),
      ).toHaveCount(0);
    } finally {
      await reading.close();
    }
  }, 90000);

  it("reloads after someone else's change and keeps saving", async () => {
    const { id } = await collection("Raced", ["Contested page"]);
    const { page, close } = await freshPage();
    try {
      await signInAs(page, keeper);
      await ready(page, `/c/${id}?mode=editing`);
      const title = page.getByRole("textbox", { name: "Collection name" });
      await browserExpect(title).toHaveText("Raced");
      // Another tab renames it behind the page.
      const current = await prisma.collection.findUniqueOrThrow({ where: { id } });
      await api()
        .patch(`/api/v1/collections/${id}`)
        .auth(keeper.token, { type: "bearer" })
        .send({ title: "Changed elsewhere", version: Number(current.version) })
        .expect(200);
      await title.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" here");
      await title.blur();
      await browserExpect(page.locator(".edit-status")).toHaveText(
        "Someone else changed this collection. It has been reloaded.",
      );
      expect((await prisma.collection.findUniqueOrThrow({ where: { id } })).title).toBe(
        "Changed elsewhere",
      );
      // The next change carries the current version and saves.
      await title.click();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type("Settled title");
      await title.blur();
      await browserExpect
        .poll(async () => (await prisma.collection.findUniqueOrThrow({ where: { id } })).title)
        .toBe("Settled title");
      await browserExpect(page.locator(".edit-status")).toHaveCount(0);
    } finally {
      await close();
    }
  }, 60000);
});

describe("help", () => {
  it("answers from Help's front page, a topic, a question and a search, without JavaScript too", async () => {
    for (const js of [true, false]) {
      const { page, close } = await freshPage(js);
      try {
        await ready(page, "/help");
        await browserExpect(page).toHaveTitle("Help · Ntumie");
        await browserExpect(page.getByRole("heading", { name: "Popular questions" })).toBeVisible();
        await browserExpect(page.locator(".bar .bar-sect")).toHaveAttribute("href", "/help");
        await page.getByRole("link", { name: "See all" }).first().click();
        await browserExpect(page.locator("h1")).toHaveText("Signing in");
        await page.locator(".sp-rows a", { hasText: "I forgot my password" }).click();
        await browserExpect(page).toHaveURL(`${origin}/help/reset`);
        await browserExpect(page.locator("h1")).toHaveText("I forgot my password");
        await browserExpect(
          page
            .getByRole("navigation", { name: "Help", exact: true })
            .locator('[aria-current="page"]'),
        ).toHaveText("I forgot my password");
        await browserExpect(
          page.getByRole("complementary", { name: "On this page" }).getByRole("link"),
        ).toHaveText(["Your new password"]);
        await page.getByRole("button", { name: "No", exact: true }).click();
        await browserExpect(page.locator(".sp-thanks")).toContainText("Thanks for telling us.");
        await browserExpect(
          page.getByRole("link", { name: "Tell us what was missing" }),
        ).toHaveAttribute("href", "/help/contact");
        await browserExpect(page.getByRole("button", { name: "No", exact: true })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await page.getByRole("searchbox", { name: "Search Help" }).fill("passkey");
        await page.getByRole("searchbox", { name: "Search Help" }).press("Enter");
        await browserExpect(page).toHaveURL(`${origin}/help/search?q=passkey`);
        await browserExpect(page.locator("h1")).toContainText("for “passkey”");
        await browserExpect(page.locator(".sp-rows a").first()).toContainText("passkey");
        await ready(page, "/help/search?q=zzqx");
        await browserExpect(page.locator("h1")).toHaveText("Nothing in Help matches “zzqx”");
        // The old support page is gone; Help replaced it.
        expect((await page.goto(`${origin}/support`))?.status()).toBe(404);
      } finally {
        await close();
      }
    }
  }, 60000);

  it("sends a message to support signed out, saying where the reply goes, without JavaScript too", async () => {
    for (const js of [true, false]) {
      await prisma.requestBudget.deleteMany();
      const { page, close } = await freshPage(js);
      try {
        await ready(page, "/help/contact");
        await browserExpect(page).toHaveTitle("Contact support · Ntumie");
        if (js) {
          await page.getByRole("button", { name: "Send", exact: true }).click();
          await browserExpect(page.locator("#sp-email-err")).toHaveText(
            "Enter your email, so we can reply.",
          );
          await browserExpect(page.getByLabel("Your email", { exact: true })).toBeFocused();
        }
        await page.getByLabel("Your email", { exact: true }).fill("Locked-Out@Example.com");
        await page.getByLabel("How can we help?").fill("I lost my phone and my passkey.");
        await page.getByRole("button", { name: "Send", exact: true }).click();
        await browserExpect(page.locator("h1")).toHaveText("Your message is on its way");
        await browserExpect(page.locator("main")).toContainText(
          "We'll reply to locked-out@example.com.",
        );
        expect(page.url()).not.toContain("example.com");
      } finally {
        await close();
      }
    }
  }, 60000);
});

it("preserves a throttled resend journey beyond the normal resend interval", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const { page, close } = await freshPage(js);
    try {
      await ready(page, "/sign-in?returnTo=%2Fhub");
      await page
        .getByLabel("Email", { exact: true })
        .fill(`cooldown-${crypto.randomUUID()}@example.com`);
      await page.getByRole("button", { name: "Continue with email", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      await waitForResend(page);
      const key = requestBudgetKey(
        "auth",
        "127.0.0.1",
        process.env.BETTER_AUTH_SECRET ?? "dev-better-auth-secret",
      );
      await prisma.requestBudget.upsert({
        where: { key },
        create: { key, count: 30, expiresAt: new Date(Date.now() + 60000) },
        update: { count: 30, expiresAt: new Date(Date.now() + 60000) },
      });
      await page.getByRole("button", { name: "Send a new code", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      // The throttled wait shows as a countdown on the disabled resend button.
      await browserExpect(page.locator(".resend-form button")).toBeDisabled();
      await browserExpect(page.locator(".resend-form button")).toContainText(
        /Resend in (0:5\d|1:0\d)/,
      );
      await page.reload();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
    } finally {
      await close();
    }
  }
}, 30000);

it("continues replies on an older question page with the link key and answer intact", async () => {
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `reply-pages-${crypto.randomUUID()}@example.com`,
    name: "Reply contributor",
  });
  const bearer = signed.headers["set-auth-token"] as string;
  const result = await request(app.getHttpServer())
    .post("/api/v1/collections")
    .auth(bearer, { type: "bearer" })
    .send({ visibility: "link", title: "Reply pages" })
    .expect(201);
  const id = result.body.data.id as string;
  const token = result.body.data.linkKey as string;
  expect(token).toBeTruthy();
  const base = Date.now() - 1000000;
  const question = await prisma.collectionComment.create({
    data: {
      collectionId: id,
      authorUserId: signed.body.user.id,
      body: "Older busy question",
      createdAt: new Date(base),
    },
  });
  await prisma.collectionComment.createMany({
    data: Array.from({ length: 21 }, (_, n) => ({
      collectionId: id,
      authorUserId: signed.body.user.id,
      body: `New question ${n}`,
      createdAt: new Date(base + 1000 + n * 1000),
    })),
  });
  await prisma.collectionComment.createMany({
    data: Array.from({ length: 105 }, (_, n) => ({
      collectionId: id,
      parentId: question.id,
      authorUserId: signed.body.user.id,
      body: n === 104 ? "Pinned late answer" : `Continuation reply ${n}`,
      accepted: n === 104,
      createdAt: new Date(base + n * 1000),
    })),
  });
  for (const js of [true]) {
    const { page, close } = await freshPage(js);
    try {
      await ready(page, `/c/${id}?k=${token}`);
      await page.getByRole("link", { name: "Older comments", exact: true }).click();
      await browserExpect(page.locator(`#comment-${question.id}`)).toContainText(
        "Older busy question",
      );
      const cursor = new URL(page.url()).searchParams.get("cc");
      const thread = page.locator(`#comment-${question.id}`);
      // The answer first, under its question; the other 99 folded behind "99 more replies".
      await browserExpect(thread.locator(".reply-msg")).toHaveCount(100);
      await browserExpect(thread.locator(".reply-msg").first()).toContainText("Pinned late answer");
      await thread.locator(".replies > summary").click();
      await page.getByRole("link", { name: "More replies", exact: true }).click();
      await browserExpect(thread.locator(".reply-msg")).toHaveCount(6);
      await browserExpect(thread.locator(".reply-msg").first()).toContainText("Pinned late answer");
      await browserExpect(thread.locator(".replies")).toContainText("Continuation reply 103");
      expect(new URL(page.url()).searchParams.get("k")).toBe(token);
      expect(new URL(page.url()).searchParams.get("cc")).toBe(cursor);
      await browserExpect(
        page.getByRole("link", { name: "More replies", exact: true }),
      ).toHaveCount(0);
    } finally {
      await close();
    }
  }
}, 30000);

it("points a question to a section and a link, filters Answered and searches the hub", async () => {
  await prisma.requestBudget.deleteMany();
  const email = `discuss-item-${crypto.randomUUID()}@example.com`;
  const signed = await signInHubOwner(app.getHttpServer(), { email, name: "Item talker" });
  const token = signed.headers["set-auth-token"] as string;
  const created = await request(app.getHttpServer())
    .post("/api/v1/capture")
    .auth(token, { type: "bearer" })
    .send({
      operationId: crypto.randomUUID(),
      startedAt: Date.now(),
      destination: "new",
      collectionTitle: "Talking guide",
      link: { url: `https://fixture-links.dev/${crypto.randomUUID()}` },
    })
    .expect(201);
  const id = created.body.data.collectionId as string;
  const [link] = await prisma.resource.findMany({ where: { collectionId: id } });
  const heading = await request(app.getHttpServer())
    .post(`/api/v1/collections/${id}/resources/heading`)
    .auth(token, { type: "bearer" })
    .send({
      title: "Getting started",
      firstItemId: link.id,
      firstItemVersion: Number(link.version),
    })
    .expect(201);
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await browserSignIn(page, email);
      // "#" points a question to a section and a link (one of each); without a script, a select
      // offers the same choice.
      await ready(page, `/c/${id}`);
      const composer = page.getByLabel("Add to the discussion");
      await browserExpect(composer).toBeVisible();
      if (js) {
        await composer.pressSequentially("#Gett");
        await page.getByRole("option", { name: /Getting started/ }).click();
        await composer.pressSequentially("#fixture");
        await page.keyboard.press("Enter");
        await browserExpect(page.locator("#comment-composer .refs .ref")).toHaveCount(2);
        await composer.pressSequentially(`Which part first? (${js})`);
      } else {
        await page
          .locator('#comment-composer select[name="ref"]')
          .selectOption(`section:${heading.body.data.id}`);
        await composer.fill(`Which part first? (${js})`);
      }
      await page.getByRole("button", { name: "Post", exact: true }).click();
      await browserExpect(page.locator(".toast")).toContainText("Comment posted");
      const posted = await prisma.collectionComment.findFirstOrThrow({
        where: { body: `Which part first? (${js})` },
      });
      expect(posted).toMatchObject({
        sectionId: heading.body.data.id,
        itemId: js ? link.id : null,
      });
      // Each one is an anchor to its place in the document.
      const comment = page.locator(`#comment-${posted.id}`);
      const section = comment.getByRole("link", { name: "Getting started" });
      await browserExpect(section).toHaveAttribute("href", `#section-${heading.body.data.id}`);
      if (js)
        await browserExpect(comment.locator(`.refs a[href="#item-${link.id}"]`)).toBeVisible();
      // Answered shows only questions with an answer.
      const filter = page.getByRole("navigation", { name: "Show", exact: true });
      await filter.getByRole("link", { name: /^Answered/ }).click();
      await browserExpect(page.locator(".comments-empty")).toHaveText("Nothing has an answer yet.");
      await browserExpect(filter.getByRole("link", { name: /^Answered/ })).toHaveAttribute(
        "aria-current",
        "true",
      );
      // Searching the hub: a dialog, or the same results as a page without JavaScript.
      const hubSearch = page.getByRole("link", { name: /Search this hub/ });
      if (js) {
        await page.keyboard.press("/");
        const dialog = page.getByRole("dialog", { name: "Search this hub" });
        await dialog.getByRole("searchbox").fill("getting");
        const found = dialog.getByRole("link", { name: /Getting started/ });
        await browserExpect(found).toBeVisible();
        await browserExpect(found.locator("mark")).toHaveText("Getting");
        await page.keyboard.press("ArrowDown");
        await browserExpect(dialog.getByRole("link").first()).toBeFocused();
        await page.screenshot({ path: "/tmp/reader-hub-search.png" });
        await page.keyboard.press("Escape");
        await browserExpect(dialog).toBeHidden();
        await browserExpect(hubSearch).toBeFocused();
      } else {
        await hubSearch.click();
        await page.getByRole("searchbox").fill("getting");
        await page.keyboard.press("Enter");
        await browserExpect(page.getByRole("link", { name: /Getting started/ })).toBeVisible();
      }
      if (js) await page.screenshot({ path: "/tmp/reader-discuss-item.png" });
    } finally {
      await close();
    }
  }
}, 60000);

it("lays the reader out as the prototype: side list, sheet, discussion, and the drawer on phones", async () => {
  const { page, close } = await freshPage();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ready(page, `/c/${sourceId}`);
    const rail = page.locator(".doc-reader .rail");
    // The open collection is checked in the side list and marked as the page.
    await browserExpect(rail.locator('a[aria-current="page"]')).toContainText(longTitle);
    await browserExpect(page.locator(".doc-reader h1")).toHaveText(longTitle);
    await browserExpect(page.locator(".doc-reader .byline")).toContainText(
      // A section count shows only when there are sections.
      /Updated .* · \d+ links?( · \d+ sections?)?/,
    );
    await browserExpect(rail.getByRole("link", { name: /Search this hub/ })).toBeVisible();
    for (const width of [320, 390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await page.screenshot({ path: "/tmp/reader-1440.png" });
    // Beside a long list the discussion stays in view while the page scrolls.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 1500));
    await browserExpect
      .poll(() =>
        page.locator(".doc-reader .pane").evaluate((el) => el.getBoundingClientRect().top),
      )
      .toBeGreaterThanOrEqual(64);
    // Tablets and phones: the side list opens as a drawer from the bar.
    await page.setViewportSize({ width: 390, height: 844 });
    await browserExpect(rail).toBeHidden();
    await page.getByRole("button", { name: /^Collections in / }).click();
    const drawer = page.locator("#reader-drawer");
    await browserExpect(drawer.locator('a[aria-current="page"]')).toContainText(longTitle);
    await page.screenshot({ path: "/tmp/reader-phone-drawer.png" });
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await browserExpect(drawer).toBeHidden();
  } finally {
    await close();
  }
}, 30000);

it("ships the designed Discover and hub page, with fake doors that record interest", async () => {
  await prisma.requestBudget.deleteMany();
  const email = `fake-doors-${crypto.randomUUID()}@example.com`;
  const signed = await signInHubOwner(app.getHttpServer(), { email, name: "Door Keeper" });
  const token = signed.headers["set-auth-token"] as string;
  const tag = `door${crypto.randomUUID().slice(0, 6)}`;
  const created = await request(app.getHttpServer())
    .post("/api/v1/capture")
    .auth(token, { type: "bearer" })
    .send({
      operationId: crypto.randomUUID(),
      startedAt: Date.now(),
      destination: "new",
      collectionTitle: "Doors worth opening",
      link: { url: `https://fixture-links.dev/${crypto.randomUUID()}`, tags: [tag] },
    })
    .expect(201);
  const id = created.body.data.collectionId as string;
  const { hubId } = await prisma.collection.findUniqueOrThrow({ where: { id } });
  const person = await prisma.user.findUniqueOrThrow({ where: { email } });
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      await ready(page, "/discover");
      const tabs = page.getByRole("navigation", { name: "Discover", exact: true });
      await browserExpect(tabs.getByRole("link")).toHaveText([
        "Everything",
        "Popular",
        "Newest",
        "Hubs",
      ]);
      // Popular tags filter, removable.
      await ready(page, `/discover?tag=${tag}`);
      await browserExpect(page.locator(".filter-chip")).toContainText(`Tag: ${tag}`);
      await browserExpect(
        page.getByRole("link", { name: "Doors worth opening", exact: true }),
      ).toBeVisible();
      await ready(page, "/discover?tab=hubs");
      const hubCard = page.locator(".hub-card", { hasText: "@" }).first();
      await browserExpect(hubCard.getByRole("button", { name: "Subscribe" })).toBeVisible();
      // The hub's page: Subscribe is a fake door until subscriptions arrive.
      await ready(page, `/h/${hubId}`);
      const subscribers = await prisma.featureInterest.count({
        where: { feature: "subscriptions" },
      });
      await page.locator(".banner-acts").getByRole("button", { name: "Subscribe" }).click();
      await browserExpect(page.locator(".toast")).toContainText("Subscriptions are on the way");
      expect(await prisma.featureInterest.count({ where: { feature: "subscriptions" } })).toBe(
        subscribers + 1,
      );
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      }
      await page.setViewportSize({ width: 1280, height: 900 });
    } finally {
      await close();
    }
  }
  // The owner: Saved on Your home.
  const { page, close } = await freshPage();
  try {
    await prisma.collectionSave.create({ data: { collectionId: sourceId, userId: person.id } });
    await browserSignIn(page, email);
    await ready(page, "/home/saved");
    await browserExpect(
      page.getByRole("navigation", { name: "Home" }).getByRole("link", { name: /^Saved/ }),
    ).toHaveAttribute("aria-current", "page");
    await browserExpect(page.locator(".cols-saved .hrow")).toHaveCount(1);
  } finally {
    await close();
  }
}, 90000);

it("edits a hubless person's username and details without creating a hub", async () => {
  for (const js of [true]) {
    await prisma.requestBudget.deleteMany();
    const email = `hubless-browser-${crypto.randomUUID()}@example.com`;
    const { page, close } = await freshPage(js);
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await browserSignIn(page, email, "/settings");
      const person = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(await prisma.hub.count({ where: { ownerUserId: person.id } })).toBe(0);
      await browserExpect(page.getByLabel("Handle", { exact: true })).toHaveCount(0);
      await settingsSection(page, "Notifications");
      await browserExpect(
        page.getByRole("heading", { name: "Notifications", exact: true }),
      ).toBeVisible();
      await browserExpect(page.getByRole("link", { name: "Hub", exact: true })).toHaveCount(0);
      await settingsSection(page, "Profile");
      const username = `rowan-${crypto.randomUUID().replaceAll("-", "").slice(0, 14)}`;
      await page.getByLabel("Full name", { exact: true }).fill("Rowan Reader");
      await browserExpect(page.getByLabel("Username", { exact: true })).toHaveAttribute(
        "maxlength",
        js ? "255" : "20",
      );
      await page.getByLabel("Username", { exact: true }).fill(username.toUpperCase());
      if (!js) await page.getByRole("button", { name: "Save changes", exact: true }).click();
      await browserExpect(page.locator(".profile-save-status.success")).toContainText("Saved");
      await page.screenshot({ path: `/tmp/people-settings-hubless-${js}.png`, fullPage: true });
      // There is no profile page; the saved username stays in Settings.
      expect((await page.goto(`${origin}/${username}`))?.status()).toBe(404);
      const saved = await prisma.user.findUniqueOrThrow({ where: { id: person.id } });
      expect(saved).toMatchObject({ username, name: "Rowan Reader" });
      // With no hub, Your home is the person's own banner; Start a collection is Save a link with
      // New collection chosen, whose first collection brings the hub.
      await ready(page, "/home");
      await browserExpect(page.locator(".banner h1")).toHaveText("Rowan Reader");
      await browserExpect(page.locator(".banner-by")).toHaveText(`@${username}`);
      await browserExpect(page.locator(".banner-about")).toContainText(
        "Pick one idea you know well and add the first link that explains it.",
      );
      await page.locator(".banner").getByRole("link", { name: "Start a collection" }).click();
      await browserExpect(page).toHaveURL(`${origin}/capture?new=1`);
      if (js)
        await browserExpect(page.locator("#sv-aud")).toHaveAttribute(
          "aria-label",
          /^Who can read it: /,
        );
      else
        await browserExpect(
          page.getByRole("radio", { name: "New collection", exact: true }),
        ).toBeChecked();
      expect(await prisma.hub.count({ where: { ownerUserId: person.id } })).toBe(0);
      await ready(page, "/settings");
      await browserExpect(
        page.getByRole("switch", { name: "Show owner", exact: true }),
      ).toHaveCount(0);
      await browserExpect(page.getByLabel("Bio", { exact: true })).toHaveCount(0);
      // A hub of theirs (an empty one, made here directly) is in the menu's Your hubs.
      const hub = await prisma.hub.create({
        data: { ownerUserId: person.id, handle: username, name: "Rowan's reading" },
      });
      await ready(page, "/settings");
      await page.getByRole("button", { name: /^Your account/ }).click();
      const accountNav = page.getByRole("navigation", { name: "Account navigation", exact: true });
      await browserExpect(accountNav.getByRole("link")).toHaveText([
        "Start a new hub",
        "Notifications",
        "Your account",
      ]);
      await page.screenshot({ path: `/tmp/profile-hub-menu-${js}.png`, fullPage: true });
      await accountNav.locator(".acct-hub").click();
      await browserExpect(page).toHaveURL(`${origin}/home`);
      await browserExpect(page.locator(".banner h1")).toHaveText("Rowan's reading");
      expect((await prisma.user.findUniqueOrThrow({ where: { id: person.id } })).currentHubId).toBe(
        hub.id,
      );
    } finally {
      await close();
    }
  }
}, 45000);

// Your home, the hub switcher and Start a hub.
const signedPage = async (js: boolean, signed: Awaited<ReturnType<typeof signInHubOwner>>) => {
  const fresh = await freshPage(js);
  for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
    const [name, ...value] = raw.split(";")[0].split("=");
    await fresh.page.context().addCookies([{ name, value: value.join("="), url: origin }]);
  }
  return fresh;
};
// Screens to compare with the prototype, written when HUB_REVIEW_DIR is set.
const review = async (page: Page, name: string, open?: () => Promise<void>) => {
  const output = process.env.HUB_REVIEW_DIR;
  if (!output) return;
  await mkdir(output, { recursive: true });
  // Signed in, the saved appearance decides the theme.
  // Light last: it is the default, so the journey carries on as it was.
  for (const theme of ["dark", "light"] as const) {
    await page.context().addCookies([{ name: "appearance", value: theme, url: origin }]);
    await page.reload();
    await open?.();
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: join(output, `${name}-${theme}-${width}.png`) });
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
};
const noOverflow = async (page: Page) => {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1280, height: 900 });
};

it("shows Your home with a current hub: its page, Recent, Shared with me, Saved and Communities", async () => {
  await prisma.requestBudget.deleteMany();
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `home-${crypto.randomUUID()}@example.com`,
    name: "Amina Hassan",
  });
  const token = signed.headers["set-auth-token"];
  const me = await prisma.user.findUniqueOrThrow({
    where: { id: signed.body.user.id },
    include: { currentHub: true },
  });
  const hub = me.currentHub;
  if (!hub) throw new Error("Expected a hub");
  const make = async (as: string, title: string, visibility: Visibility, description?: string) =>
    (
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(as, { type: "bearer" })
        .send({ title, visibility, ...(description ? { description } : {}) })
        .expect(201)
    ).body.data as { id: string };
  await make(token, "Starting a kitchen garden", "public", "What to grow, where, and how.");
  await make(token, "Composting at home", "public");
  await make(token, "Seed list", "link");
  // Another person's hub shares two collections with Amina and has one she saved.
  const other = await signInHubOwner(app.getHttpServer(), {
    email: `home-other-${crypto.randomUUID()}@example.com`,
    name: "Neema Mushi",
  });
  const otherToken = other.headers["set-auth-token"];
  const reading = await make(otherToken, "Allotment reading list", "link");
  const worms = await make(otherToken, "Worm farms for small spaces", "link");
  const saved = await make(otherToken, "Backend building blocks", "public");
  await prisma.collectionShare.createMany({
    data: [
      { collectionId: reading.id, userId: me.id, role: "viewer" },
      { collectionId: worms.id, userId: me.id, role: "contributor" },
    ],
  });
  await request(app.getHttpServer())
    .post(`/api/v1/collections/${saved.id}/save`)
    .auth(token, { type: "bearer" })
    .expect(201);
  for (const js of [true, false]) {
    const { page, close } = await signedPage(js, signed);
    try {
      await ready(page, "/home");
      const nav = page.getByRole("navigation", { name: "Home" });
      await browserExpect(nav.getByRole("link")).toHaveText([
        hub.name,
        "Recent",
        "Shared with me2",
        "Saved1",
        "Communities",
        "Manage",
      ]);
      await browserExpect(nav.getByRole("link", { name: hub.name })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await browserExpect(nav.getByRole("link", { name: "Manage" })).toHaveAttribute(
        "href",
        "/manage",
      );
      // The hub's page as visitors see it, with Share only; never its link-only collection.
      await browserExpect(page.locator(".banner h1")).toHaveText(hub.name);
      await browserExpect(page.locator(".banner-acts").getByRole("button")).toHaveText(["Share"]);
      await browserExpect(page.locator(".visit-note")).toHaveCount(0);
      await browserExpect(page.locator(".collection-item")).toHaveCount(2);
      await browserExpect(page.locator(".collection-item").first()).toContainText(
        "Composting at home",
      );
      await browserExpect(page.locator("main")).not.toContainText("Seed list");
      await page.locator("#home-sort").selectOption("name");
      if (!js) await page.getByRole("button", { name: "Sort", exact: true }).click();
      await browserExpect(page).toHaveURL(`${origin}/home?sort=name`);
      await browserExpect(page.locator(".collection-item").first()).toContainText(
        "Composting at home",
      );
      await browserExpect(page.locator(".collection-item").last()).toContainText(
        "Starting a kitchen garden",
      );
      if (js) await review(page, "home-hub");
      await noOverflow(page);

      // Recent: what she keeps, contributes to and saved, most recent first.
      await nav.getByRole("link", { name: "Recent" }).click();
      await browserExpect(page).toHaveURL(`${origin}/home/recent`);
      await browserExpect(page.locator("h1")).toHaveText("Pick up where you left off");
      await browserExpect(page.locator(".pick")).toHaveCount(5);
      await browserExpect(page.locator(".pick-m").first()).toContainText("Saved · Updated");
      await browserExpect(page.locator(".pick", { hasText: "Worm farms" })).toContainText(
        "Contributor · Updated",
      );
      await browserExpect(page.locator(".pick", { hasText: "Seed list" })).toContainText(
        "Yours · Updated",
      );
      await browserExpect(page.locator(".pick")).not.toContainText(["Allotment reading list"]);
      if (js) await review(page, "home-recent");
      await noOverflow(page);

      // Shared with me: Reader and Contributor, Find narrows it.
      await nav.getByRole("link", { name: /^Shared with me/ }).click();
      await browserExpect(page.locator("h1")).toHaveText("Shared with me");
      await browserExpect(page.locator(".cols-shared .hrow")).toHaveCount(2);
      await browserExpect(page.locator(".cols-shared .hpill")).toHaveText([
        "Contributor",
        "Reader",
      ]);
      await page.getByLabel("Find in Shared with me").fill("worm");
      if (!js) await page.getByLabel("Find in Shared with me").press("Enter");
      await browserExpect(page.locator(".cols-shared .hrow")).toHaveCount(1);
      await browserExpect(page.locator(".home-n")).toHaveText("1 collection matching “worm”");
      if (js) await review(page, "home-shared");

      // Saved, and removing a save.
      await ready(page, "/home/saved");
      await browserExpect(page.locator(".cols-saved .hrow")).toHaveCount(1);
      await page.getByRole("button", { name: "Remove Backend building blocks from Saved" }).click();
      await browserExpect(page.locator(".toast")).toContainText("Removed from Saved");
      await browserExpect(page.locator(".home-empty")).toHaveText(
        "Nothing saved yet. Press Save on a collection to keep it here.",
      );
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${saved.id}/save`)
        .auth(token, { type: "bearer" })
        .expect(201);

      // Communities: a fake door that records interest.
      await ready(page, "/home/communities");
      const before = await prisma.featureInterest.count({ where: { feature: "communities" } });
      await page.getByRole("button", { name: "Tell me when it's ready" }).click();
      await browserExpect(page.locator(".toast")).toContainText(
        "Noted. We'll tell you when communities open.",
      );
      expect(await prisma.featureInterest.count({ where: { feature: "communities" } })).toBe(
        before + 1,
      );
      // The logo goes to Your home.
      await page.locator(".bar .mark").click();
      await browserExpect(page).toHaveURL(`${origin}/home`);
    } finally {
      await close();
    }
  }
}, 120000);

it("shows Your home with no hub: the person's banner, what to pick up and the library", async () => {
  const signed = await signInWithCode(app.getHttpServer(), {
    email: `hubless-home-${crypto.randomUUID()}@example.com`,
    name: "Neema Mushi",
  });
  const me = await prisma.user.findUniqueOrThrow({ where: { id: signed.body.user.id } });
  const other = await signInHubOwner(app.getHttpServer(), {
    email: `hubless-sharer-${crypto.randomUUID()}@example.com`,
  });
  const shared = (
    await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(other.headers["set-auth-token"], { type: "bearer" })
      .send({ title: "Backend building blocks", visibility: "link" })
      .expect(201)
  ).body.data as { id: string };
  await prisma.collectionShare.create({
    data: { collectionId: shared.id, userId: me.id, role: "contributor" },
  });
  for (const js of [true, false]) {
    const { page, close } = await signedPage(js, signed);
    try {
      await ready(page, "/home");
      const nav = page.getByRole("navigation", { name: "Home" });
      await browserExpect(nav.getByRole("link")).toHaveText([
        "Shared with me1",
        "Saved0",
        "Communities",
      ]);
      await browserExpect(page.locator(".banner h1")).toHaveText("Neema Mushi");
      await browserExpect(page.locator(".banner-by")).toHaveText(`@${me.username}`);
      await browserExpect(page.locator(".banner-about")).toHaveText(
        "Pick one idea you know well and add the first link that explains it. Your hub comes with it, and people can subscribe once you publish.",
      );
      await browserExpect(
        page.locator(".banner").getByRole("link", { name: "Start a collection" }),
      ).toHaveAttribute("href", "/capture?new=1");
      await browserExpect(page.locator("#pick-h")).toHaveText("Pick up where you left off");
      await browserExpect(page.locator(".pick")).toHaveCount(1);
      await browserExpect(page.locator(".pick-m")).toContainText("Contributor · Updated");
      await browserExpect(page.locator("h2.home-list-h")).toHaveText("Shared with me");
      await browserExpect(page.locator(".cols-shared .hrow")).toHaveCount(1);
      if (js) await review(page, "home-hubless");
      await noOverflow(page);
      // No hub: no Recent of its own, and the menu offers Start a hub.
      await ready(page, "/home/recent");
      await browserExpect(page).toHaveURL(`${origin}/home`);
      await page.getByRole("button", { name: /^Your account/ }).click();
      const menu = page.getByRole("navigation", { name: "Account navigation" });
      await browserExpect(menu.getByText("Your hubs")).toHaveCount(0);
      await browserExpect(menu.getByRole("link", { name: "Start a hub" })).toHaveAttribute(
        "href",
        "/hubs/new",
      );
    } finally {
      await close();
    }
  }
}, 60000);

it("switches hubs from the account menu and opens Your home on the chosen one", async () => {
  await prisma.requestBudget.deleteMany();
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `switcher-${crypto.randomUUID()}@example.com`,
    name: "Halima Said",
  });
  const token = signed.headers["set-auth-token"];
  const first = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: signed.body.user.id } });
  await request(app.getHttpServer())
    .post("/api/v1/hubs")
    .auth(token, { type: "bearer" })
    .send({ name: "Seed swap", firstCollection: { url: "https://fixture-links.dev/seeds" } })
    .expect(201);
  for (const js of [true, false]) {
    const { page, close } = await signedPage(js, signed);
    try {
      await ready(page, "/home");
      await browserExpect(page.locator(".banner h1")).toHaveText("Seed swap");
      await page.getByRole("button", { name: /^Your account/ }).click();
      const menu = page.getByRole("navigation", { name: "Account navigation" });
      await browserExpect(menu.locator(".acct-hub")).toHaveCount(2);
      // Owned hubs, oldest first; a check on the current one.
      await browserExpect(menu.locator(".acct-hub").first()).toContainText(`${first.name}Owner`);
      await browserExpect(menu.locator('.acct-hub[aria-current="true"]')).toContainText(
        "Seed swapOwner(current)",
      );
      await browserExpect(menu.getByRole("link", { name: "Start a new hub" })).toBeVisible();
      if (js)
        await review(page, "account-menu", () =>
          page.getByRole("button", { name: /^Your account/ }).click(),
        );
      await menu.locator(".acct-hub").first().click();
      await browserExpect(page).toHaveURL(`${origin}/home`);
      await browserExpect(page.locator(".banner h1")).toHaveText(first.name);
      await browserExpect(page.locator("#account-menu")).toBeHidden();
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { id: signed.body.user.id } })).currentHubId,
      ).toBe(first.id);
      // And back, choosing the hub from Your home itself.
      await page.getByRole("button", { name: /^Your account/ }).click();
      await menu.locator(".acct-hub", { hasText: "Seed swap" }).click();
      await browserExpect(page.locator(".banner h1")).toHaveText("Seed swap");
      await browserExpect(page.locator("#account-menu")).toBeHidden();
    } finally {
      await close();
    }
  }
}, 60000);

it("starts a hub in two steps and lands on its first collection", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `start-hub-${crypto.randomUUID()}@example.com`,
      name: "David Otieno",
    });
    const first = await prisma.hub.findFirstOrThrow({
      where: { ownerUserId: signed.body.user.id },
    });
    const { page, close } = await signedPage(js, signed);
    try {
      await ready(page, "/home");
      await page.getByRole("button", { name: /^Your account/ }).click();
      await page.getByRole("link", { name: "Start a new hub" }).click();
      await browserExpect(page).toHaveURL(`${origin}/hubs/new`);
      await browserExpect(page).toHaveTitle("Start a hub · Ntumie");
      // A single task: no bar, the card, the footer strip.
      await browserExpect(page.locator(".bar")).toBeHidden();
      await browserExpect(page.locator(".au-stepof")).toHaveText("Step 1 of 2");
      await browserExpect(page.locator("h1")).toHaveText("Start a hub");
      await browserExpect(page.getByRole("link", { name: "Back" })).toHaveAttribute(
        "href",
        "/home",
      );
      if (js) await review(page, "start-hub-name");
      await noOverflow(page);
      await page.getByRole("button", { name: "Continue" }).click();
      await browserExpect(page.locator("#nh-err")).toHaveText("Give your hub a name.");
      await page.getByLabel("Name", { exact: true }).fill(first.name.toUpperCase());
      await page.getByRole("button", { name: "Continue" }).click();
      await browserExpect(page.locator("#nh-err")).toHaveText(
        `You already run a hub called “${first.name.toUpperCase()}”.`,
      );
      await page.getByLabel("Name", { exact: true }).fill("Seed swap");
      await page.getByRole("button", { name: "Continue" }).click();
      await browserExpect(page.locator(".au-stepof")).toHaveText("Step 2 of 2");
      await browserExpect(page.locator("h1")).toHaveText("Its first collection");
      await browserExpect(page.locator(".au-draft")).toContainText("Seed swapYour new hubEdit");
      if (js) {
        await page.getByRole("button", { name: "Start hub" }).click();
        await browserExpect(page.locator("#st-link-error")).toHaveText(
          "Add the first link: the one that best explains this collection.",
        );
        await review(page, "start-hub-collection");
      }
      await page.getByLabel("First link").fill("https://fixture-links.dev/swapping-seeds");
      await page.getByLabel(/^What is it about\?/).fill("Swapping tomato seeds");
      if (js) {
        await page.getByRole("button", { name: "Who can read it: Public" }).click();
        await browserExpect(page.getByRole("heading", { name: "Who can read it?" })).toBeVisible();
        await page.getByRole("radio", { name: readChoice("link") }).check();
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await browserExpect(
          page.getByRole("button", { name: "Who can read it: Anyone with the link" }),
        ).toBeFocused();
      } else await page.getByRole("radio", { name: readChoice("link") }).check();
      await page.getByRole("button", { name: "Start hub" }).click();
      await browserExpect(page.locator("h1")).toHaveText("Swapping tomato seeds");
      await browserExpect(page.locator(".toast")).toContainText(
        "Seed swap started, with its first collection.",
      );
      const hub = await prisma.hub.findFirstOrThrow({
        where: { ownerUserId: signed.body.user.id, name: "Seed swap" },
        include: { collections: true },
      });
      expect(hub.handle).toMatch(/^seed-swap(-\d+)?$/);
      expect(hub.collections).toHaveLength(1);
      expect(hub.collections[0]).toMatchObject({
        title: "Swapping tomato seeds",
        visibility: "link",
      });
      await browserExpect(page).toHaveURL(new RegExp(`/c/${hub.collections[0].id}`));
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { id: signed.body.user.id } })).currentHubId,
      ).toBe(hub.id);
      // It's the current hub in the menu, and Your home opens on it.
      await page.getByRole("button", { name: /^Your account/ }).click();
      await browserExpect(page.locator('.acct-hub[aria-current="true"]')).toContainText(
        "Seed swap",
      );
      await ready(page, "/home");
      await browserExpect(page.locator(".banner h1")).toHaveText("Seed swap");
    } finally {
      await close();
    }
  }
}, 90000);

it("shows a hub's page to the people in it with the way back, and to visitors with none", async () => {
  await prisma.requestBudget.deleteMany();
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `hub-page-${crypto.randomUUID()}@example.com`,
  });
  const quiet = (
    await request(app.getHttpServer())
      .post("/api/v1/hubs")
      .auth(signed.headers["set-auth-token"], { type: "bearer" })
      .send({
        name: "Quiet corner",
        firstCollection: { url: "https://fixture-links.dev/q", visibility: "link" },
      })
      .expect(201)
  ).body.data as { hubId: string; handle: string };
  for (const who of ["member", "visitor"] as const) {
    const { page, close } = who === "member" ? await signedPage(true, signed) : await freshPage();
    try {
      for (const path of [`/h/${quiet.hubId}`, `/@${quiet.handle}`]) {
        await ready(page, path);
        await browserExpect(page.locator("h1")).toHaveText("Quiet corner");
        if (who === "member") {
          await browserExpect(page.locator(".visit-note")).toHaveText(
            "You're seeing your hub as visitors do.",
          );
          await browserExpect(page.locator(".banner-acts").getByRole("link")).toHaveText([
            "Back to your hub",
          ]);
          await browserExpect(page.locator(".home-empty-card")).toContainText(
            "Nothing here yet. The hub's first public collection shows here.",
          );
          await browserExpect(
            page.locator(".home-empty-card").getByRole("link", { name: "Start a collection" }),
          ).toBeVisible();
        } else {
          await browserExpect(page.locator(".visit-note")).toHaveCount(0);
          await browserExpect(page.getByRole("link", { name: "Back to your hub" })).toHaveCount(0);
          await browserExpect(page.locator(".home-empty-card")).toHaveText(
            "No public collections yet.",
          );
        }
      }
      if (who === "member") {
        await review(page, "hub-page-member");
        await page.getByRole("link", { name: "Back to your hub" }).click();
        await browserExpect(page).toHaveURL(`${origin}/home`);
      } else await review(page, "hub-page-visitor");
    } finally {
      await close();
    }
  }
}, 60000);

// Manage's hub pages: Profile, Collections and Overview.
it("edits the hub's profile: Shuffle, the Upload door, name, description and handle", async () => {
  await prisma.requestBudget.deleteMany();
  for (const js of [true, false]) {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `hub-profile-${js}-${crypto.randomUUID()}@example.com`,
      name: "Amina Hassan",
    });
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: signed.body.user.id } });
    const { page, close } = await signedPage(js, signed);
    try {
      await ready(page, "/manage/hub");
      await browserExpect(page.locator("h1")).toHaveText("Profile");
      const nav = page.getByRole("navigation", { name: "Manage", exact: true });
      await browserExpect(nav.locator(".nav-sect summary.here")).toHaveText("Hub");
      await browserExpect(nav.getByRole("link", { name: "Profile" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      const picture = page.locator(".set-hubpic img");
      await browserExpect(picture).toHaveAttribute("src", /\/avatar\?size=128&v=0$/);
      await browserExpect(page.locator(".set-pic")).toContainText(
        "Generated for your hub. Shuffle draws another.",
      );
      if (js) await review(page, "manage-profile");
      await noOverflow(page);

      // Shuffle draws the next generated picture.
      await page.getByRole("button", { name: "Shuffle", exact: true }).click();
      await browserExpect(picture).toHaveAttribute("src", /&v=1$/);
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).pictureSeed).toBe(1);
      if (js) await browserExpect(page.getByRole("button", { name: "Shuffle" })).toBeFocused();
      await browserExpect
        .poll(() => picture.evaluate((image) => (image as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);

      // Upload is on the way: it records the interest and says so.
      const before = await prisma.featureInterest.count({ where: { feature: "hub_picture" } });
      await page.getByRole("button", { name: "Upload", exact: true }).click();
      await browserExpect(page.locator(".toast")).toContainText(
        "Uploading a picture is coming. We noted that you asked.",
      );
      expect(await prisma.featureInterest.count({ where: { feature: "hub_picture" } })).toBe(
        before + 1,
      );

      // The name and description save as each is left; without a script, with Save.
      const name = page.getByLabel("Name", { exact: true });
      const description = page.getByLabel(/^Description/);
      await browserExpect(name).toHaveAttribute("maxlength", "60");
      await browserExpect(description).toHaveAttribute("maxlength", "500");
      if (js) {
        await name.fill("");
        await name.blur();
        await browserExpect(page.locator('[data-field="name"] .set-err')).toHaveText(
          "Enter a name for your hub.",
        );
        await browserExpect(name).toHaveAttribute("aria-invalid", "true");
      }
      await name.fill("Kitchen garden notes");
      await description.fill("A first-season gardener's shelf.");
      if (js) {
        await name.blur();
        await browserExpect(page.locator('[data-field="name"] .set-saved')).toBeVisible();
        await description.blur();
        await browserExpect(page.locator('[data-field="description"] .set-saved')).toBeVisible();
      } else {
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await browserExpect(page.locator(".toast")).toContainText("Saved.");
      }
      await browserExpect
        .poll(async () => {
          const row = await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } });
          return [row.name, row.description];
        })
        .toEqual(["Kitchen garden notes", "A first-season gardener's shelf."]);

      // The handle: checked as it is typed, changed with its button, then fixed for 30 days.
      const handle = page.getByLabel("Handle", { exact: true });
      await browserExpect(handle).toHaveValue(hub.handle);
      if (js) {
        // An answer to an older spelling never overrides the newer one's.
        const stale = `stale-${crypto.randomUUID().slice(0, 8)}`;
        let release = () => {};
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route(`**/handle-availability?handle=${stale}`, async (route) => {
          await held;
          await route.fulfill({
            headers: apiResponseHeaders(),
            json: { data: { handle: stale, status: "available" } },
          });
        });
        await handle.fill(stale);
        await handle.fill("api");
        await browserExpect(page.locator('[data-field="handle"] .set-err')).toHaveText(
          "That handle is reserved.",
        );
        release();
        await browserExpect(page.locator('[data-field="handle"] .set-err')).toHaveText(
          "That handle is reserved.",
        );
        await browserExpect(page.getByRole("button", { name: "Change handle" })).toBeDisabled();
        await handle.fill("ab");
        await browserExpect(page.locator('[data-field="handle"] .set-err')).toContainText(
          "Use 3 to 60 lowercase letters",
        );
      }
      const next = `garden-${crypto.randomUUID().slice(0, 8)}`;
      await handle.fill(next);
      if (js)
        await browserExpect(page.locator('[data-field="handle"] .set-hint')).toHaveText(
          "Available. After you change it, the next change waits 30 days.",
        );
      await page.getByRole("button", { name: "Change handle", exact: true }).click();
      await browserExpect(handle).toHaveAttribute("readonly", "");
      await browserExpect(handle).toHaveValue(next);
      await browserExpect(page.locator('[data-field="handle"] .set-hint')).toContainText(
        "You can change it again on",
      );
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).handle).toBe(next);
      if (js) await review(page, "manage-profile-saved");
      // Settings has no hub section any more.
      await ready(page, "/settings");
      await browserExpect(
        page.getByRole("navigation", { name: "Settings sections" }).getByRole("link"),
      ).toHaveText(["Profile", "Notifications", "On this device", "Security"]);
    } finally {
      await close();
    }
  }
}, 90000);

it("lists the current hub's collections in Manage, and sums the hub up in Overview", async () => {
  await prisma.requestBudget.deleteMany();
  const signed = await signInHubOwner(
    app.getHttpServer(),
    { email: `hub-manage-${crypto.randomUUID()}@example.com`, name: "Amina Hassan" },
    { plan: "premium" },
  );
  const token = signed.headers["set-auth-token"];
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: signed.body.user.id } });
  const make = async (title: string, visibility: Visibility) =>
    (
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(token, { type: "bearer" })
        .send({ title, visibility })
        .expect(201)
    ).body.data as { id: string };
  const garden = await make("Starting a kitchen garden", "public");
  await request(app.getHttpServer())
    .post(`/api/v1/collections/${garden.id}/resources/external`)
    .auth(token, { type: "bearer" })
    .send({ url: "https://fixture-links.dev/sowing", position: 0 })
    .expect(201);
  const plot = await make("Plot plan for next spring", "private");
  await make("Seed list", "link");
  await prisma.collectionHold.create({
    data: { collectionId: plot.id, actorUserId: signed.body.user.id, reason: "spam" },
  });
  // A reader saves one and asks a question there.
  const reader = await signInHubOwner(app.getHttpServer(), {
    email: `hub-manage-reader-${crypto.randomUUID()}@example.com`,
    name: "Neema Mushi",
  });
  await request(app.getHttpServer())
    .post(`/api/v1/collections/${garden.id}/save`)
    .auth(reader.headers["set-auth-token"], { type: "bearer" })
    .expect(201);
  await prisma.collectionComment.create({
    data: {
      collectionId: garden.id,
      authorUserId: reader.body.user.id,
      body: "Which beans grow best in pots?",
    },
  });
  // A second hub of hers, current after a switch, shows only its own.
  await request(app.getHttpServer())
    .post("/api/v1/hubs")
    .auth(token, { type: "bearer" })
    .send({
      name: "Seed swap",
      firstCollection: { url: "https://fixture-links.dev/seed-swap", title: "Swapping seeds" },
    })
    .expect(201);
  await prisma.user.update({
    where: { id: signed.body.user.id },
    data: { currentHubId: hub.id },
  });
  for (const js of [true, false]) {
    const { page, close } = await signedPage(js, signed);
    try {
      await ready(page, "/manage/content");
      await browserExpect(page.locator("h1")).toHaveText("Collections");
      await browserExpect(page.locator(".op-head .set-hint")).toHaveText(
        `3 collections in ${hub.name}, whoever can see them. Its page shows visitors only the public ones.`,
      );
      await browserExpect(page.getByRole("link", { name: "Start a collection" })).toHaveAttribute(
        "href",
        "/capture?new=1",
      );
      const rows = page.locator(".mg-card .mg-row");
      await browserExpect(rows).toHaveCount(3);
      await browserExpect(rows.filter({ hasText: "Seed list" }).locator(".hpill")).toHaveText(
        "Anyone with the link",
      );
      const plotRow = rows.filter({ hasText: "Plot plan" });
      await browserExpect(plotRow.locator(".hpill")).toHaveText("Only people with access");
      await browserExpect(plotRow.locator(".mg-pill")).toHaveText("Held");
      const gardenRow = rows.filter({ hasText: "Starting a kitchen garden" });
      await browserExpect(gardenRow.locator(".hpill")).toHaveCount(0);
      await browserExpect(gardenRow.locator(".ov-links")).toHaveText("1 link");
      await browserExpect(gardenRow.locator(".ov-saves")).toHaveText("1 save");
      await browserExpect(gardenRow.locator(".ov-updated")).not.toBeEmpty();
      // One width for every page, and columns the rows share.
      await page.setViewportSize({ width: 1440, height: 900 });
      expect((await page.locator(".home-main").boundingBox())?.width).toBe(960);
      for (const cell of [".ov-links", ".ov-saves", ".ov-updated", ".linkish"]) {
        const lefts = await rows
          .locator(cell)
          .evaluateAll((cells) => cells.map((c) => Math.round(c.getBoundingClientRect().left)));
        expect(lefts).toHaveLength(3);
        expect(new Set(lefts).size).toBe(1);
      }
      await browserExpect(gardenRow.getByRole("link", { name: "Access" })).toHaveAttribute(
        "href",
        `/manage/access/${garden.id}`,
      );
      await browserExpect(page.locator("main")).not.toContainText("Swapping seeds");
      if (js) await review(page, "manage-collections");
      await noOverflow(page);

      await ready(page, "/manage");
      await browserExpect(page.locator("h1")).toHaveText("Overview");
      await browserExpect(page.locator(".mg-sub")).toHaveText(`${hub.name} · the last 28 days`);
      await browserExpect(page.locator(".mg-glance dt")).toHaveText(["Saves"]);
      await browserExpect(page.locator(".mg-glance dd")).toHaveText(["1"]);
      await browserExpect(page.locator("main")).not.toContainText("Subscribers");
      await browserExpect(page.locator("main")).not.toContainText("Analytics");
      const todo = page.locator('section[aria-labelledby="ov-todo"] .mg-row');
      await browserExpect(todo).toHaveText(["1 question is waiting for an answer"]);
      await browserExpect(todo.locator("a")).toHaveAttribute(
        "href",
        "/manage/comments?state=waiting",
      );
      const latest = page.locator('section[aria-labelledby="ov-latest"] .mg-row');
      await browserExpect(latest).toHaveCount(3);
      await browserExpect(latest.first()).toContainText("saves");
      await browserExpect(latest.first()).not.toContainText("views");
      const comment = page.locator('section[aria-labelledby="ov-cm"] .mg-row');
      await browserExpect(comment).toHaveCount(1);
      await browserExpect(comment.locator(".mg-cm-q")).toHaveText("Which beans grow best in pots?");
      await browserExpect(comment.locator("small")).toContainText("Starting a kitchen garden");
      await browserExpect(comment.locator("a")).toHaveAttribute(
        "href",
        new RegExp(`^/c/${garden.id}#comment-`),
      );
      await browserExpect(page.getByRole("link", { name: "All comments" })).toHaveAttribute(
        "href",
        "/manage/comments",
      );
      if (js) await review(page, "manage-overview");
      await noOverflow(page);
    } finally {
      await close();
    }
  }
  // After a switch, Manage acts on the hub chosen.
  const second = await prisma.hub.findFirstOrThrow({
    where: { ownerUserId: signed.body.user.id, name: "Seed swap" },
  });
  await prisma.user.update({
    where: { id: signed.body.user.id },
    data: { currentHubId: second.id },
  });
  const { page, close } = await signedPage(true, signed);
  try {
    await ready(page, "/manage/content");
    await browserExpect(page.locator(".mg-card .mg-row")).toHaveCount(1);
    await browserExpect(page.locator(".mg-card .mg-row a").first()).toHaveText("Swapping seeds");
    await ready(page, "/manage");
    await browserExpect(page.locator(".mg-sub")).toHaveText("Seed swap · the last 28 days");
    await browserExpect(page.locator('section[aria-labelledby="ov-todo"]')).toContainText(
      "Nothing needs you right now.",
    );
  } finally {
    await close();
  }
}, 90000);

it("starts a collection signed in and lands in its reader", async () => {
  await prisma.requestBudget.deleteMany();
  const { page, close } = await freshPage();
  try {
    const email = `start-${crypto.randomUUID()}@example.com`;
    await browserSignIn(page, email, "/home");
    // Signed in, Start a collection is Save a link with New collection chosen: nothing to name yet.
    await ready(page, "/start");
    await browserExpect(page).toHaveURL(`${origin}/capture?new=1`);
    await browserExpect(page.locator(".start-steps")).toHaveCount(0);
    await browserExpect(page.getByLabel("What is it about?")).toHaveCount(0);
    await page.getByLabel("Link", { exact: true }).fill("https://fixture-links.dev/garden-1");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await browserExpect(page.locator("h1")).toHaveText(/^Saved links, \d{1,2} [A-Z][a-z]{2,3}$/);
    await browserExpect(page.locator(".toast")).toContainText(
      "Collection started. Name it, and say what it's for.",
    );
    // The hub comes with the first collection.
    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { currentHub: true },
    });
    if (!user.currentHub) throw new Error("Missing hub");
    const collection = await prisma.collection.findFirstOrThrow({
      where: { hubId: user.currentHub.id },
    });
    expect(collection.visibility).toBe("public");
    await browserExpect(page.locator(".doc-reader .byline")).toContainText("1 link");
    await browserExpect(page.locator(".comments-empty")).toContainText(
      "No one has said anything yet.",
    );
    await browserExpect(page.getByLabel("Add to the discussion")).toBeVisible();
    await page.screenshot({ path: "/tmp/start-landed.png", fullPage: true });
  } finally {
    await close();
  }
}, 45000);

it("offers the three read settings on Start, with no cap on a premium account's private collections", async () => {
  const { page, close } = await freshPage();
  try {
    const email = `read-settings-${crypto.randomUUID()}@example.com`;
    const signed = await signInWithCode(app.getHttpServer(), { email }, { plan: "premium" });
    const token = signed.headers["set-auth-token"];
    await prisma.requestBudget.deleteMany();
    await browserSignIn(page, email, "/home");
    // More private collections than the old free allowance: none is refused.
    for (let i = 0; i < 4; i++)
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(token, { type: "bearer" })
        .send({ title: `Private ${i}`, visibility: "private" })
        .expect(201);
    // Signed in, Start opens Save a link at New collection; who can read it is its own step.
    await ready(page, "/start");
    await browserExpect(page).toHaveURL(`${origin}/capture?new=1`);
    const pill = page.locator("#sv-aud");
    await browserExpect(pill).toHaveAttribute("aria-label", "Who can read it: Public");
    await pill.click();
    await browserExpect(page.getByRole("heading", { name: "Who can read it?" })).toBeVisible();
    await browserExpect(page.locator('input[name="sv-aud"]')).toHaveCount(3);
    for (const visibility of ["public", "link", "private"] as const)
      await browserExpect(page.getByRole("radio", { name: readChoice(visibility) })).toBeEnabled();
    await browserExpect(page.getByRole("radio", { name: readChoice("public") })).toBeChecked();
    await page.getByRole("radio", { name: readChoice("link") }).check();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await browserExpect(pill).toHaveAttribute(
      "aria-label",
      "Who can read it: Anyone with the link",
    );
    await page.getByLabel("Link", { exact: true }).fill("https://fixture-links.dev/by-link");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await browserExpect(page.locator("h1")).toHaveText(/^Saved links, /);
    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { currentHub: true },
    });
    if (!user.currentHub) throw new Error("Missing hub");
    const made = await prisma.collection.findFirstOrThrow({
      where: { hubId: user.currentHub.id, title: { startsWith: "Saved links, " } },
    });
    expect(made.visibility).toBe("link");
    expect(made.linkNonce).toBeTruthy();
    await page.screenshot({ path: "/tmp/start-read-settings.png", fullPage: true });
  } finally {
    await close();
  }
}, 45000);

it("searches Discover: hubs, best matches with marked words, tags, more results and nothing found", async () => {
  const word = `mulch${crypto
    .randomUUID()
    .replace(/[^a-f]/g, "")
    .slice(0, 6)}`;
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `search-${crypto.randomUUID()}@example.com`,
    name: "Searcher",
  });
  const hub = await prisma.hub.findFirstOrThrow({
    where: { ownerUserId: signed.body.user.id },
  });
  await prisma.hub.update({ where: { id: hub.id }, data: { name: `The ${word} shelf` } });
  const collection = (title: string, description?: string) =>
    prisma.collection.create({
      data: {
        hubId: hub.id,
        creatorUserId: signed.body.user.id,
        title,
        description,
        visibility: "public",
      },
    });
  const best = await collection(`All about ${word}`);
  // Equal matches rank by saves, so this one leads.
  await prisma.collectionSave.create({
    data: { collectionId: best.id, userId: signed.body.user.id },
  });
  const second = await collection("Feeding your soil", `Why ${word} matters.`);
  for (let i = 0; i < 21; i++) await collection(`Notes ${i} on ${word}`);
  const tagged = await prisma.tag.upsert({
    where: { name: word },
    update: {},
    create: { name: word },
  });
  await prisma.collectionTag.create({
    data: { collectionId: second.id, tagId: tagged.id, itemCount: 1 },
  });
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      await ready(page, "/discover");
      await page.getByLabel("Search collections").fill(word);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await browserExpect(page).toHaveURL(`${origin}/discover?q=${word}`);
      await browserExpect(page.getByLabel("Search collections")).toHaveValue(word);
      // The board's search band: the title and the box, no lead, tags or tabs.
      await browserExpect(page.locator(".band-lead")).toHaveCount(0);
      await browserExpect(
        page.getByRole("navigation", { name: "Discover", exact: true }),
      ).toHaveCount(0);
      await browserExpect(page.getByRole("heading", { level: 2 }).first()).toHaveText(
        `1 hub for “${word}”`,
      );
      await browserExpect(page.locator(".hub-card")).toContainText(`The ${word} shelf`);
      await browserExpect(
        page.getByRole("heading", { name: `23 collections for “${word}”`, exact: true }),
      ).toBeVisible();
      await browserExpect(page.locator(".band-section-head .meta")).toHaveText("Best match");
      const cards = page.locator(".collection-card");
      await browserExpect(cards).toHaveCount(20);
      await browserExpect(cards.first().locator("h3 a")).toHaveAttribute("href", `/c/${best.id}`);
      await browserExpect(cards.first().locator("h3 mark")).toHaveText(word);
      await page.getByRole("link", { name: "Show more results", exact: true }).click();
      // With JavaScript the next page joins the list; without, it is the next page.
      if (js) await browserExpect(cards).toHaveCount(23);
      else {
        await browserExpect(page).toHaveURL(/cursor=/);
        await browserExpect(cards).toHaveCount(3);
      }
      await browserExpect(page.getByRole("link", { name: "Show more results" })).toHaveCount(0);
      // A tag narrows the search, shown as a removable chip.
      await ready(page, `/discover?q=${word}&tag=${word}`);
      await browserExpect(page.locator(".filter-chip")).toContainText(`Tag: ${word}`);
      await browserExpect(cards).toHaveCount(1);
      await browserExpect(cards.locator("p mark")).toHaveText(word);
      await page.getByRole("link", { name: `Remove tag filter ${word}` }).click();
      await browserExpect(page).toHaveURL(`${origin}/discover?q=${word}`);
      // A tag on a result narrows that search; the card still opens the collection.
      await ready(page, "/discover?q=Feeding");
      const result = page.locator(".collection-card", { hasText: "Feeding your soil" });
      await result.locator(".card-tags").getByRole("link", { name: word, exact: true }).click();
      await browserExpect(page).toHaveURL(`${origin}/discover?q=Feeding&tag=${word}`);
      await browserExpect(page.locator(".filter-chip")).toContainText(`Tag: ${word}`);
      await browserExpect(cards).toHaveCount(1);
      // Elsewhere a tag opens that tag's page.
      await ready(page, `/discover?tag=${word}`);
      await browserExpect(
        page.locator(".card-tags").getByRole("link", { name: word, exact: true }),
      ).toHaveAttribute("href", `/discover?tag=${word}`);
      await ready(page, `/discover?q=${word}`);
      for (const colorScheme of ["light", "dark"] as const) {
        // Reduced motion drops the 160 ms colour fade, so a shot shows settled colours.
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        for (const width of [390, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: `/tmp/discover-search-${js}-${colorScheme}-${width}.png`,
            fullPage: true,
          });
        }
      }
      await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
      // Nothing found names the problem and offers a way forward.
      await ready(page, "/discover?q=xylophonequartz");
      await browserExpect(
        page.getByRole("heading", { name: "No collections for “xylophonequartz”", exact: true }),
      ).toBeVisible();
      await browserExpect(page.locator(".search-empty")).toContainText("Check the spelling");
      // Punctuation alone finds nothing rather than failing.
      await ready(page, "/discover?q=%21%21%21");
      await browserExpect(page.locator(".search-empty")).toBeVisible();
      // Clearing the search returns to Everything.
      await page.getByLabel("Search collections").fill("");
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await browserExpect(
        page.getByRole("navigation", { name: "Discover", exact: true }),
      ).toBeVisible();
    } finally {
      await close();
    }
  }
}, 60000);

it("finds only the title and validates the first link before sign-in, with a lookup-failure fallback", async () => {
  const { page, close } = await freshPage();
  const setting = process.env.LINK_TITLES;
  const url = `https://fixture-links.dev/first-title-${crypto.randomUUID()}`;
  await prisma.linkMetadata.create({
    data: {
      url,
      title: "Why WorkLog became a notebook",
      description: "This belongs in collection details, not the save form.",
      siteName: "A notebook",
      state: "ready",
    },
  });
  process.env.LINK_TITLES = "on";
  try {
    // Signed out, saving a first link starts a collection.
    await ready(page, "/capture?title=Notebooks");
    await browserExpect(page).toHaveURL(`${origin}/start?title=Notebooks`);
    await browserExpect(page.getByLabel("What is it about?")).toHaveValue("Notebooks");
    await browserExpect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    const input = page.getByLabel("First link", { exact: true });
    await input.fill(url);
    await browserExpect(page.locator(".link-preview b")).toHaveText(
      "Why WorkLog became a notebook",
    );
    await browserExpect(page.locator(".link-preview")).toContainText("fixture-links.dev");
    await browserExpect(page.locator("main")).not.toContainText(
      "This belongs in collection details",
    );
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: "/tmp/first-link-title-dark.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: "/tmp/first-link-title-mobile.png", fullPage: true });
    await input.fill("http://localhost/private");
    await input.blur();
    await browserExpect(input).toHaveAttribute("aria-invalid", "true");
    expect(await input.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(
      false,
    );
    await page.route("**/api/v1/link-preview?**", (route) => route.abort());
    await input.fill("https://fixture-links.dev/unavailable-title");
    // No title found: the site stands in, and the link can still be used.
    await browserExpect(page.locator(".link-preview b")).toHaveText("fixture-links.dev");
    expect(await input.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(true);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await browserExpect(page.getByLabel("Email", { exact: true })).toBeVisible();
  } finally {
    await close();
    if (setting === undefined) delete process.env.LINK_TITLES;
    else process.env.LINK_TITLES = setting;
  }
}, 30000);

it("frames Manage by role: the owner's side list, a page outside the role, and no hub", async () => {
  const email = `manage-owner-${crypto.randomUUID()}@example.com`;
  const signed = await signInHubOwner(
    app.getHttpServer(),
    { email, name: "Manage owner" },
    { plan: "premium" },
  );
  const token = signed.headers["set-auth-token"];
  const created = await request(app.getHttpServer())
    .post("/api/v1/collections")
    .auth(token, { type: "bearer" })
    .send({
      title: "My private managed collection",
      visibility: "private",
    })
    .expect(201);
  const colleagueEmail = `manage-colleague-${crypto.randomUUID()}@example.com`;
  const colleague = await signInWithCode(app.getHttpServer(), {
    email: colleagueEmail,
    name: "Colleague",
  });
  await request(app.getHttpServer())
    .post(`/api/v1/collections/${created.body.data.id}/shares`)
    .auth(token, { type: "bearer" })
    .send({ emails: [colleagueEmail], role: "viewer" })
    .expect(201);
  const person = await prisma.user.findUniqueOrThrow({ where: { id: colleague.body.user.id } });
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      // Manage opens on the hub's Overview; its side list follows the prototype's order.
      await browserSignIn(page, email);
      await browserExpect(page.locator("h1")).toHaveText("Overview");
      const nav = page.getByRole("navigation", { name: "Manage", exact: true });
      await browserExpect(nav.getByRole("link")).toHaveText([
        "Overview",
        "Collections",
        "Comments",
        "Audit log",
      ]);
      await browserExpect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      // Hub and Import are chevron items that open their pages, one at a time.
      const hubItem = nav.locator(".nav-sect").filter({ hasText: "Hub" });
      const importItem = nav.locator(".nav-sect").filter({ hasText: "Import" });
      await browserExpect(nav.locator(".nav-sect summary")).toHaveText(["Hub", "Import"]);
      const originalUrl = page.url();
      await hubItem.locator("summary").click();
      await browserExpect(hubItem.getByRole("link")).toHaveText(["Access", "People", "Profile"]);
      await importItem.locator("summary").click();
      await browserExpect(importItem.getByRole("link")).toHaveText(["New import", "Review"]);
      if (js) await browserExpect(hubItem.getByRole("link")).toHaveCount(0);
      expect(page.url()).toBe(originalUrl);
      await importItem.locator("summary").click();
      await browserExpect(importItem.getByRole("link")).toHaveCount(0);
      if (!js) await hubItem.locator("summary").click();
      else await hubItem.locator("summary").click();
      await hubItem.getByRole("link", { name: "Access", exact: true }).click();
      await browserExpect(page.locator("section[aria-labelledby=pp-h]")).toContainText(
        `@${person.username}`,
      );
      // The page's own group stays open, its name bold.
      await browserExpect(hubItem).toHaveAttribute("open", "");
      await browserExpect(hubItem.locator("summary")).toHaveClass("here");
      await browserExpect(hubItem.getByRole("link", { name: "Access" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await nav.getByRole("link", { name: "Collections", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Collections");
      await browserExpect(page.locator(".mg-card")).toContainText("My private managed collection");
      await nav.getByRole("link", { name: "Audit log", exact: true }).click();
      await browserExpect(page.locator(".au-events")).toContainText("started a collection");
      expect((await page.request.get(`${origin}/manage/audit/more`)).status()).toBe(200);
      // The service's pages aren't part of an owner's role.
      for (const path of ["/manage/accounts", "/manage/team", "/manage/collections"]) {
        await ready(page, path);
        await browserExpect(page.locator("h1")).toHaveText("Not available");
        await browserExpect(page.locator("main")).toContainText(
          "This page isn't part of your role here.",
        );
        await browserExpect(page.getByRole("link", { name: "Go to Manage" })).toHaveAttribute(
          "href",
          "/manage",
        );
      }
      if (js) {
        await ready(page, "/manage/team");
        await review(page, "manage-not-in-role");
      }
    } finally {
      await close();
    }
  }
  // Someone who neither runs a hub nor works for the service: Not available, and how to start one.
  for (const js of [true, false]) {
    const hubless = await signInWithCode(app.getHttpServer(), {
      email: `manage-hubless-${crypto.randomUUID()}@example.com`,
    });
    const { page, close } = await signedPage(js, hubless);
    try {
      await ready(page, "/manage");
      await browserExpect(page.locator("h1")).toHaveText("Not available");
      await browserExpect(page.locator("main")).toContainText(
        "You don't run a hub. Start one from your picture's menu, or with your first collection.",
      );
      await browserExpect(page.getByRole("navigation", { name: "Manage" })).toHaveCount(0);
      await browserExpect(page.getByRole("link", { name: "Go home" })).toHaveAttribute(
        "href",
        "/home",
      );
      await ready(page, "/manage/hub");
      await browserExpect(page.locator("h1")).toHaveText("Not available");
      if (js) await review(page, "manage-no-hub");
    } finally {
      await close();
    }
  }
  await prisma.adminGrant.create({
    data: { userId: signed.body.user.id, invitationId: crypto.randomUUID() },
  });
  const { page, close } = await freshPage(true);
  try {
    await browserSignIn(page, email);
    const nav = page.getByRole("navigation", { name: "Manage", exact: true });
    await browserExpect(nav.getByRole("link")).toHaveText([
      "Overview",
      "Collections",
      "Comments",
      "Accounts",
      "Collection review",
      "Team",
      "Invitations",
      "Analytics",
      "Audit log",
    ]);
    // The team's review holds public and held collections; a hub's own stay in its Collections.
    await nav.getByRole("link", { name: "Collection review", exact: true }).click();
    await browserExpect(page.locator("h1")).toHaveText("Collection review");
    await browserExpect(page.locator("main")).not.toContainText("My private managed collection");
    await page.screenshot({ path: "/tmp/manage-admin-context.png" });
  } finally {
    await close();
  }
  // Staff without a hub open Manage on Accounts, and the hub's pages aren't theirs.
  const op = await operatorFixture(`manage-staff-${crypto.randomUUID().slice(0, 8)}`);
  const staff = await freshPage(true);
  try {
    await browserSignIn(staff.page, op.email);
    await browserExpect(staff.page).toHaveURL(`${origin}/manage/accounts`);
    await browserExpect(staff.page.locator("h1")).toHaveText("Accounts");
    await ready(staff.page, "/manage/hub");
    await browserExpect(staff.page.locator("main")).toContainText(
      "This page isn't part of your role here.",
    );
  } finally {
    await staff.close();
  }
}, 90000);

it("sizes discussion by its own content within the reader frame", async () => {
  for (const js of [true]) {
    await prisma.requestBudget.deleteMany();
    const email = `discussion-sizing-${crypto.randomUUID()}@example.com`;
    const signed = await signInWithCode(app.getHttpServer(), { email, name: "Reader" });
    const made = await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(signed.headers["set-auth-token"] as string, { type: "bearer" })
      .send({
        title: "Flexible discussion",

        visibility: "public",
      })
      .expect(201);
    const id = made.body.data.id as string;
    await prisma.resource.createMany({
      data: Array.from({ length: 20 }, (_, position) => ({
        collectionId: id,
        kind: "heading",
        titleOverride: `Reading section ${position + 1}`,
        position,
        addedByUserId: signed.body.user.id,
      })),
    });
    const { page, close } = await freshPage(js);
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await browserSignIn(page, email, `/c/${id}`);
      // Desktop: the discussion sits in the right column, sticky and capped to
      // the window; it scrolls on its own when long (board).
      const panel = page.locator(".doc-reader .pane");
      const height = () => panel.evaluate((el) => el.getBoundingClientRect().height);
      const empty = await height();
      expect(empty).toBeLessThan(360);
      await page.screenshot({ path: `/tmp/discussion-empty-${js}.png` });
      // The comment box is always there, the owner's too (prototype).
      await browserExpect(page.getByLabel("Add to the discussion")).toBeVisible();

      await prisma.resource.deleteMany({ where: { collectionId: id, position: { gt: 0 } } });
      await prisma.collectionComment.createMany({
        data: Array.from({ length: 20 }, (_, index) => ({
          collectionId: id,
          authorUserId: signed.body.user.id,
          body: `Discussion note ${index + 1}: a useful question about the reading.`,
        })),
      });
      await ready(page, `/c/${id}`);
      const fits = await panel.evaluate((el) => ({
        height: el.getBoundingClientRect().height,
        scrolls: el.scrollHeight > el.clientHeight + 1,
      }));
      expect(fits.height).toBeLessThanOrEqual(900);
      expect(fits.scrolls).toBe(true);
      // Scrolling over the discussion scrolls it, not the page.
      const box = await panel.boundingBox();
      if (!box) throw new Error("Missing discussion");
      await page.mouse.move(box.x + box.width / 2, box.y + 200);
      await page.mouse.wheel(0, 400);
      await browserExpect.poll(() => panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await page.screenshot({ path: `/tmp/discussion-busy-short-collection-${js}.png` });

      // Phones: it flows with the page.
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    } finally {
      await close();
    }
  }
}, 30000);

it("appends Manage table pages with fixed headers, retry and native fallback", async () => {
  await prisma.requestBudget.deleteMany();
  const op = await operatorFixture("manage-pagination", { hub: true });
  await prisma.adminGrant.deleteMany();
  await prisma.adminGrant.create({ data: { userId: op.id, invitationId: crypto.randomUUID() } });
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: op.id } });
  const prefix = `page-${crypto.randomUUID().slice(0, 8)}`;
  const people = await prisma.user.createManyAndReturn({
    data: Array.from({ length: 45 }, (_, i) => ({
      name: `${prefix} Person ${i}`,
      username: `${prefix}-${i}`,
      email: `${prefix}-${i}@example.com`,
    })),
  });
  await prisma.operatorGrant.createMany({
    data: people.map((p) => ({ userId: p.id, authority: "browser-pagination" })),
  });
  const collections = await prisma.collection.createManyAndReturn({
    data: Array.from({ length: 45 }, (_, i) => ({
      hubId: hub.id,
      title: `${prefix} Collection ${i}`,

      creatorUserId: op.id,
    })),
  });
  await prisma.serviceInvitation.createMany({
    data: people.map((p) => ({
      role: "operator",
      email: p.email,
      invitedById: op.id,
      expiresAt: new Date(Date.now() + 86400000),
    })),
  });
  await prisma.collectionHold.createMany({
    data: collections.map((c) => ({ collectionId: c.id, actorUserId: op.id, reason: "spam" })),
  });
  const paths = [
    "/manage/accounts",
    "/manage/collections",
    "/manage/collections",
    "/manage/team",
    "/manage/invitations",
  ];
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      await browserSignIn(page, op.email, "/manage/accounts");
      for (const path of paths) {
        await ready(page, path);
        if (path === "/manage/accounts") {
          await page.getByRole("searchbox").fill(prefix);
          await page.getByRole("button", { name: "Search", exact: true }).click();
          expect(page.url()).not.toContain(prefix);
        }
        const rows = page.locator(".ops-table tbody tr");
        await browserExpect(rows).toHaveCount(20);
        // Hydration localizes timestamps; compare their stable values while
        // retaining the complete row content in the pagination/retry assertion.
        const contents = () =>
          rows.evaluateAll((elements) =>
            elements.map((element) => {
              const row = element.cloneNode(true) as HTMLElement;
              // With scripting enabled, an unhydrated noscript contains the
              // literal fallback markup; normalize its immutable date too.
              for (const fallback of row.querySelectorAll("noscript")) {
                const parsed = new DOMParser().parseFromString(
                  fallback.textContent ?? "",
                  "text/html",
                );
                const time = parsed.querySelector("time");
                if (time) fallback.replaceWith(time);
              }
              for (const time of row.querySelectorAll("time")) time.textContent = time.dateTime;
              return row.textContent;
            }),
          );
        const first = await contents();
        const load = page.getByRole("link", { name: "Load more", exact: true });
        const panel = page.locator(".ops-table-scroll");
        const headingTop = await page
          .locator("h1")
          .evaluate((el) => el.getBoundingClientRect().top);
        await panel.focus();
        await panel.press("End");
        await browserExpect.poll(() => panel.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        expect(await page.evaluate(() => scrollY)).toBe(0);
        expect(await page.locator("h1").evaluate((el) => el.getBoundingClientRect().top)).toBe(
          headingTop,
        );
        await browserExpect(page.getByRole("columnheader").first()).toBeInViewport();
        if (!js) {
          await load.focus();
          await load.press("Enter");
          await browserExpect(page).toHaveURL(/cursor=/);
          await browserExpect(rows).toHaveCount(20);
          expect((await contents())[0]).not.toBe(first[0]);
          continue;
        }
        const address = page.url();
        if (path === "/manage/accounts") {
          await page.route(
            "**/manage/accounts?**",
            async (route) => {
              if (route.request().headers()["next-action"]) await route.abort();
              else await route.continue();
            },
            { times: 1 },
          );
          await load.click();
          await browserExpect(
            page.getByText("Couldn't load more. Your current results are still here."),
          ).toBeVisible();
          expect(await contents()).toEqual(first);
          await page.getByRole("button", { name: "Try again", exact: true }).click();
        } else await load.click();
        await browserExpect(rows).toHaveCount(40);
        expect((await contents()).slice(0, 20)).toEqual(first);
        expect(page.url()).toBe(address);
        for (let i = 0; i < 10 && (await load.count()); i++) {
          const before = await rows.count();
          await load.click();
          await browserExpect.poll(() => rows.count()).toBeGreaterThan(before);
        }
        await browserExpect(load).toHaveCount(0);
        expect(await rows.count()).toBeGreaterThanOrEqual(45);
        await browserExpect(
          page.getByRole("status").filter({ hasText: "All rows loaded." }),
        ).toBeAttached();
        if (path === "/manage/team") {
          const removable = rows
            .filter({ has: page.getByRole("button", { name: "Remove", exact: true }) })
            .last();
          await removable.getByRole("button", { name: "Remove", exact: true }).focus();
          await browserExpect(removable.locator('input[name="operationId"]')).toHaveAttribute(
            "value",
            /^[a-f0-9-]{36}$/,
          );
        }
      }
      if (js) {
        await ready(page, "/manage/accounts");
        await page.context().clearCookies();
        await page.getByRole("link", { name: "Load more", exact: true }).click();
        await browserExpect(page).toHaveURL(/sign-in/);
      }
    } finally {
      await close();
    }
  }
  await prisma.adminGrant.deleteMany({ where: { userId: op.id } });
}, 60000);

it("normalizes hub and service audit identities with full ID copying and stable actor filters", async () => {
  const op = await operatorFixture("audit-identities", { hub: true });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: op.id } });
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: op.id } });
  const missing = "019abcde-0123-7000-8000-aaaa12345678";
  const other = "019abcde-0123-7000-8000-bbbb12345678";
  const collectionId = "019abcde-0123-7000-8000-cccc12345678";
  const resourceId = "019abcde-0123-7000-8000-dddd12345678";
  await prisma.auditLog.createMany({
    data: [missing, other].map((actorUserId) => ({
      hubId: hub.id,
      actorUserId,
      action: "collection.updated",
      collectionId,
    })),
  });
  await prisma.auditLog.create({
    data: { hubId: hub.id, actorUserId: op.id, action: "hub.name_changed" },
  });
  await prisma.auditLog.create({
    data: {
      hubId: hub.id,
      actorUserId: op.id,
      action: "item.link_added",
      collectionId,
      resourceId,
    },
  });
  await prisma.auditLog.create({
    data: {
      category: "operation",
      actorKind: "user",
      actorUserId: op.id,
      targetUserId: op.id,
      action: "account.suspend",
      outcome: "success",
      beforeState: "active",
      afterState: "suspended",
      reason: "spam",
    },
  });
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      await browserSignIn(page, op.email, "/manage/audit");
      // A deleted account's events say so; the reader's own carry their username.
      const rows = page.locator(".au-row");
      await browserExpect(rows.filter({ hasText: "Deleted account" })).toHaveCount(2);
      const link = rows.filter({ hasText: "added a link" });
      await browserExpect(link.locator(".au-s b")).toHaveText(user.username);
      // A collection no longer in the hub has no title to show, so the row names none.
      await browserExpect(link.locator(".au-target")).toHaveCount(0);
      await link.locator("summary .au-ic").click();
      await browserExpect(link.locator(".au-exp")).toContainText("item.link_added");
      await browserExpect(link.locator(".au-exp")).toContainText("Owner");
      const suspended = rows.filter({ hasText: "suspended an account" });
      await suspended.locator("summary .au-ic").click();
      await browserExpect(suspended.locator(".au-exp")).toContainText("spam");
      await browserExpect(suspended.locator(".au-changes")).toContainText("Active");
      await browserExpect(suspended.locator(".au-changes")).toContainText("Suspended");
      await browserExpect(
        suspended.getByRole("link", { name: user.username }).first(),
      ).toHaveAttribute("href", `/manage/accounts/${op.id}`);
      await page.screenshot({ path: `/tmp/audit-identities-expanded-${js}.png` });
      // Searching a username keeps that person's events only.
      await page.getByRole("searchbox", { name: "Search", exact: true }).fill(user.username);
      await page.getByRole("searchbox", { name: "Search", exact: true }).press("Enter");
      await browserExpect(page).toHaveURL(new RegExp(`q=${user.username}`));
      await browserExpect(rows.filter({ hasText: "Deleted account" })).toHaveCount(0);
      expect(page.url()).not.toContain("scope=");
      await browserExpect(page.getByRole("navigation", { name: "Management context" })).toHaveCount(
        0,
      );
      await page.screenshot({ path: `/tmp/audit-identities-hub-${js}.png` });
      const actorId = op.id;
      await ready(page, "/manage/accounts");
      await page
        .getByRole("searchbox", { name: "User ID, username, email or hub handle", exact: true })
        .fill(actorId);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await browserExpect(page.locator(".ops-table tbody tr")).toHaveCount(1);
      await browserExpect(page.locator('td[data-label="Email"]')).toContainText(op.email);
      await browserExpect(page.locator('td[data-label="Email"]')).not.toContainText("Verified");
      await browserExpect(page.locator('td[data-label="Account"] .ops-primary')).toHaveText(
        user.name,
      );
      await browserExpect(page.locator('td[data-label="Account"] .ops-secondary')).toHaveText(
        user.username,
      );
      const accountRow = page.locator(".ops-table tbody tr").filter({ hasText: op.email });
      const loggedIn = await prisma.user.findUniqueOrThrow({ where: { id: op.id } });
      await browserExpect(accountRow.locator('td[data-label="Last login"] time')).toHaveAttribute(
        "datetime",
        loggedIn.lastLoginAt?.toISOString() ?? "missing-login",
      );
      await page.screenshot({ path: `/tmp/accounts-stable-id-${js}.png` });
      for (const width of [1280, 1024, 768, 390]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
      }
      await page.screenshot({ path: `/tmp/audit-identities-mobile-${js}.png`, fullPage: true });
      await browserExpect(accountRow.locator('td[data-label="Member since"] time')).toHaveAttribute(
        "datetime",
        user.createdAt.toISOString(),
      );
      if (js) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await accountRow.locator('td[data-label="Email"]').click();
      } else await accountRow.getByRole("button", { name: user.name, exact: true }).click();
      await browserExpect(page.locator(".account-details")).toContainText("Last login");
      const currentUser = await prisma.user.findUniqueOrThrow({ where: { id: op.id } });
      await browserExpect(
        page
          .locator(".account-details dt")
          .filter({ hasText: /^Last login$/ })
          .locator("+ dd time"),
      ).toHaveAttribute("datetime", currentUser.lastLoginAt?.toISOString() ?? "missing-login");
      await browserExpect(page.locator("details.action-menu")).toHaveCount(0);
      // The username is plain text: there are no person profile pages.
      await browserExpect(page.locator(".account-profile-heading")).toContainText(user.username);
      await browserExpect(page.locator(".account-profile-heading a")).toHaveCount(0);
      await browserExpect(
        page.locator(".account-details").getByRole("link", { name: hub.name, exact: true }),
      ).toHaveAttribute("href", `/h/${hub.id}`);
      const sessions = page.getByRole("region", { name: "Active sessions", exact: true });
      await browserExpect(sessions).toContainText("Your current session");
      await browserExpect(sessions).toContainText("Last verified");
      await page.screenshot({ path: `/tmp/account-profile-${js}.png`, fullPage: true });
    } finally {
      await close();
    }
  }
}, 30000);

it("filters audit calendar days in the saved timezone with native and enhanced forms", async () => {
  const op = await operatorFixture("timezone-audit");
  await request(app.getHttpServer())
    .patch("/api/v1/profile")
    .auth(op.token, { type: "bearer" })
    .send({ timeZone: "America/New_York" })
    .expect(200);
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js, "Asia/Tokyo");
    try {
      await browserSignIn(page, op.email, "/manage/audit");
      await ready(
        page,
        "/manage/audit?from=2026-03-07T05%3A00%3A00.000Z&to=2026-03-08T04%3A59%3A59.999Z",
      );
      await browserExpect(page.getByLabel("From", { exact: true })).toHaveValue("2026-03-07");
      await page.getByLabel("From", { exact: true }).fill("2026-03-08");
      await page.getByLabel("To", { exact: true }).fill("2026-03-08");
      if (!js) await page.getByRole("button", { name: "Apply", exact: true }).click();
      // The fields already show the typed days; wait for the submitted result.
      await page.waitForURL((url) => url.searchParams.get("to")?.startsWith("2026-03-09") ?? false);
      await browserExpect(page.getByLabel("From", { exact: true })).toHaveValue("2026-03-08");
      const query = new URL(page.url()).searchParams;
      expect(query.get("from")).toBe("2026-03-08T05:00:00.000Z");
      expect(query.get("to")).toBe("2026-03-09T03:59:59.999Z");
      await browserExpect(page.getByText("Times shown in UTC.")).toBeHidden();
    } finally {
      await close();
    }
  }
}, 60000);

it("shows recorded audit effects, honest legacy gaps, international dates and no routine reads", async () => {
  const op = await operatorFixture("audit-effects");
  const created = await request(app.getHttpServer())
    .post("/api/v1/collections")
    .auth(op.token, { type: "bearer" })
    .send({
      visibility: "private",
      title: "Audit evidence fixture",
    })
    .expect(201);
  const id = created.body.data.id as string;
  await setVisibility(id, "link", op.token);
  // Removing access nobody had records no change.
  const stranger = await signInWithCode(app.getHttpServer(), {
    email: `audit-stranger-${crypto.randomUUID()}@example.com`,
  });
  await request(app.getHttpServer())
    .delete(`/api/v1/collections/${id}/shares/${stranger.body.user.id}`)
    .auth(op.token, { type: "bearer" })
    .expect(200);
  const captured = await prisma.auditLog.findFirstOrThrow({
    where: { collectionId: id, action: "collection.visibility_changed", outcome: "success" },
  });
  const expectedLocal = new Date(captured.createdAt.getTime() + 3 * 3600000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  const expectedUtc = captured.createdAt.toISOString().slice(0, 19).replace("T", " ");
  const invitationId = crypto.randomUUID();
  await prisma.auditLog.create({
    data: {
      category: "operation",
      actorKind: "user",
      actorUserId: op.id,
      targetUserId: op.id,
      invitationId,
      action: "invitation.verified",
      beforeState: "verifying",
      afterState: "accepted",
      outcome: "success",
    },
  });
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js, "Africa/Dar_es_Salaam");
    try {
      await browserSignIn(page, op.email, "/manage/audit");
      const events = page.locator(".au-events");
      await browserExpect(events).not.toContainText("viewed the audit log");
      const changed = page
        .locator(".au-row")
        .filter({ hasText: "changed general access" })
        .filter({ has: page.getByRole("link", { name: "Audit evidence fixture" }) })
        .first();
      // Rows show the reader's clock: the browser's zone, or UTC without a script.
      await browserExpect(changed.locator("time")).toHaveText(
        (js ? expectedLocal : expectedUtc).slice(11, 16),
      );
      await changed.locator("summary .au-ic").click();
      await browserExpect(changed.locator(".au-outcome")).toHaveText("Succeeded");
      await browserExpect(changed.locator(".au-changes tbody")).toHaveText(
        "General accessOnly people with accessAnyone with the link",
      );
      await browserExpect(changed.locator(".au-exp")).toContainText(
        `${js ? expectedLocal.slice(11) : expectedUtc.slice(11)} (${js ? "Africa/Dar_es_Salaam" : "UTC"})`,
      );
      const unchanged = page.locator(".au-row").filter({ hasText: "removed someone's access" });
      await unchanged.locator("summary .au-ic").click();
      await browserExpect(unchanged.locator(".au-outcome")).toHaveText("No change");
      // An event recorded without its effect says so rather than inventing one.
      const created = page.locator(".au-row").filter({ hasText: "started a collection" });
      await created.locator("summary .au-ic").click();
      await browserExpect(created.locator(".au-exp")).toContainText(
        "No more details were recorded for this event.",
      );
      // Custom days, in the reader's zone.
      const day = (js ? expectedLocal : expectedUtc).slice(0, 10);
      await page.getByLabel("When", { exact: true }).selectOption("custom");
      if (!js) await page.getByRole("button", { name: "Apply", exact: true }).click();
      await page.getByLabel("From", { exact: true }).fill(day);
      await page.getByLabel("To", { exact: true }).fill(day);
      if (!js) await page.getByRole("button", { name: "Apply", exact: true }).click();
      await page.waitForURL((url) => url.searchParams.has("from") && url.searchParams.has("to"));
      await browserExpect(page.getByLabel("From", { exact: true })).toHaveValue(day);
      const start = new Date(`${day}T00:00:00.000Z`).getTime() - (js ? 3 * 3600000 : 0);
      const query = new URL(page.url()).searchParams;
      expect(query.get("from")).toBe(new Date(start).toISOString());
      expect(query.get("to")).toBe(new Date(start + 86400000 - 1).toISOString());
      expect(query.get("range")).toBe("custom");

      await page
        .getByRole("searchbox", { name: "Search", exact: true })
        .fill("Only People Anyone Succeeded");
      await page.getByRole("searchbox", { name: "Search", exact: true }).press("Enter");
      await browserExpect(page.locator(".au-row")).toHaveCount(1);
      await browserExpect(page.locator(".au-row")).toContainText("changed general access");
      await browserExpect(page.getByRole("searchbox", { name: "Search", exact: true })).toHaveValue(
        "only people anyone succeeded",
      );
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await browserExpect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBe(true);
      }
      await page.screenshot({ path: `/tmp/audit-effects-hub-${js}.png`, fullPage: true });
      await page.emulateMedia({ colorScheme: "dark" });
      await page.screenshot({ path: `/tmp/audit-effects-dark-${js}.png`, fullPage: true });
      // Routine reads stay out of the page; it offers no switch for them.
      await browserExpect(page.getByRole("checkbox")).toHaveCount(0);
      await ready(page, `/manage/audit?targetId=${invitationId}`);
      const invitation = page.locator(".au-row").filter({ hasText: "verified a team invitation" });
      await invitation.locator("summary .au-ic").click();
      await browserExpect(invitation.locator(".au-changes")).toContainText("Verifying");
      await page.screenshot({ path: `/tmp/audit-effects-service-${js}.png`, fullPage: true });
    } finally {
      await close();
    }
  }
}, 60000);

it("uses action dialogs and owner collection operations with native fallback", async () => {
  for (const js of [true, false]) {
    const actor = await operatorFixture(`collection-actions-${js}`);
    const made = await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(actor.token, { type: "bearer" })
      .send({
        visibility: "public",
        title: "Collection action fixture",
      })
      .expect(201);
    const id = made.body.data.id;
    // A hub is never empty (ADR-0079): a second collection lets this one go on its own.
    await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(actor.token, { type: "bearer" })
      .send({ title: "Kept" })
      .expect(201);
    const { page, close } = await freshPage(js);
    try {
      await browserSignIn(page, actor.email, "/manage/collections");
      await browserExpect(page.getByRole("link", { name: "My hub", exact: true })).toHaveCount(0);
      await page.getByLabel("Collection ID or link", { exact: true }).fill(id);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      const row = page.locator(".ops-table tbody tr");
      await browserExpect(row).toHaveCount(1);
      await browserExpect(
        page.getByRole("columnheader", { name: "Action", exact: true }),
      ).toHaveCount(0);
      if (js) {
        // Slow scripts must never expose a native disclosure before hydration.
        let releaseScripts = () => {};
        const scriptsReady = new Promise<void>((resolve) => {
          releaseScripts = resolve;
        });
        await page.route(/\/_next\/static\/.*\.js(?:\?.*)?$/, async (route) => {
          await scriptsReady;
          await route.continue();
        });
        try {
          await page.reload({ waitUntil: "commit" });
          const trigger = row.getByRole("button", {
            name: "Actions for Collection action fixture",
          });
          await browserExpect(trigger).toBeVisible();
          await browserExpect(trigger).toBeDisabled();
          await trigger.click({ force: true });
          await browserExpect(row.locator(".action-choices:visible")).toHaveCount(0);
          releaseScripts();
          await browserExpect(trigger).toBeEnabled();
          await row.locator('td[data-label="Status"]').click();
          await browserExpect(page.getByRole("dialog")).toBeVisible();
          await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
          await browserExpect(trigger).toBeFocused();
          await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
          await row.getByRole("button", { name: "Copy collection ID" }).click();
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
          await browserExpect(page.getByRole("dialog")).toHaveCount(0);
          await trigger.focus();
          await page.keyboard.press("Enter");
          await browserExpect(page.getByRole("dialog")).toBeVisible();
          await page.keyboard.press("Escape");
          await browserExpect(trigger).toBeFocused();
        } finally {
          releaseScripts();
          await page.unroute(/\/_next\/static\/.*\.js(?:\?.*)?$/);
        }
      }
      if (js) {
        await row.locator('td[data-label="Status"]').click();
        const dialog = page.getByRole("dialog");
        await browserExpect(
          dialog.getByRole("link", { name: "View", exact: true }),
        ).toHaveAttribute("href", `/c/${id}`);
        await browserExpect(
          dialog.getByRole("link", { name: "Edit", exact: true }),
        ).toHaveAttribute("href", `/c/${id}?mode=editing`);
        // Share opens the collection, whose bar holds the Share popup.
        await browserExpect(
          dialog.getByRole("link", { name: "Share", exact: true }),
        ).toHaveAttribute("href", `/c/${id}`);
        // Who can read it is set in the collection's Manage access, not from this dialog.
        await browserExpect(dialog.getByRole("link", { name: "Publish" })).toHaveCount(0);
        const edit = dialog.getByRole("link", { name: "Edit", exact: true });
        // Keep the current document in place: disappearance must come from
        // selecting the action, not from the destination replacing the page.
        await edit.evaluate((link) => {
          link.addEventListener("click", (event) => event.preventDefault(), { once: true });
        });
        await edit.click();
        await browserExpect(dialog).toHaveCount(0);
      }
      // The owner's Manage access popup says who can read it.
      await ready(page, `/c/${id}`);
      const access = await openAccess(page, js);
      await browserExpect(access.getByLabel("Who can read it", { exact: true })).toHaveValue(
        "public",
      );
      await browserExpect(access.locator(".share-general small")).toHaveText(
        "Anyone can find and read it, on Discover and your hub.",
      );
      await ready(page, `/c/${id}`);
      const popup = await openShare(page, page.locator(".bar-page"));
      await browserExpect(popup.getByRole("textbox")).toHaveValue(`${origin}/c/${id}`);
      await browserExpect(popup.getByRole("link", { name: "Share on WhatsApp" })).toBeVisible();
      const copyLink = popup.getByRole("button", { name: "Copy", exact: true });
      if (js) {
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        await copyLink.click();
        await browserExpect(page.locator(".toast")).toContainText("Link copied");
        await browserExpect(
          popup.getByRole("button", { name: "Copied", exact: true }),
        ).toBeVisible();
        const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()));
        expect(copied.origin + copied.pathname).toBe(`${origin}/c/${id}`);
        expect(copied.searchParams.get("via")).toBeTruthy();
        await page.keyboard.press("Escape");
        await browserExpect(popup).toHaveCount(0);
      }
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({ path: `/tmp/collection-share-${js}-${width}.png` });
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      await ready(page, `/manage/collections?q=${id}`);
      await chooseAction(page, "share", page.locator(".ops-table tbody tr"));
      await browserExpect(page).toHaveURL(`${origin}/c/${id}`);
      await ready(page, `/manage/collections?q=${id}`);
      if (js) {
        const trigger = page.getByRole("button", { name: "Actions for Collection action fixture" });
        await trigger.click();
        const dialog = page.getByRole("dialog");
        await browserExpect(dialog).toBeVisible();
        const bounds = await dialog.boundingBox();
        expect(
          Math.abs(
            (bounds?.x ?? 0) + (bounds?.width ?? 0) / 2 - (page.viewportSize()?.width ?? 0) / 2,
          ),
        ).toBeLessThan(2);
        await browserExpect(dialog.getByRole("link", { name: "Share", exact: true })).toBeVisible();
        await page.screenshot({ path: "/tmp/manage-action-dialog.png", animations: "disabled" });
        await page.emulateMedia({ colorScheme: "dark" });
        await page.screenshot({
          path: "/tmp/manage-action-dialog-dark.png",
          animations: "disabled",
        });
        await page.keyboard.press("Escape");
        await browserExpect(trigger).toBeFocused();
        await page.setViewportSize({ width: 390, height: 844 });
        await trigger.click();
        expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        await page.screenshot({ path: "/tmp/manage-action-dialog-mobile.png" });
        await page.keyboard.press("Escape");
      }
      // Link-only: Share shows the link with its key, and its Reset link replaces it. Its markup
      // hydrates as it was served (a form can't sit in a paragraph).
      const hydration: string[] = [];
      const listen = (text: string) => {
        if (/hydrat|Minified React error #4(18|25)|cannot be a descendant/i.test(text))
          hydration.push(text);
      };
      page.on("console", (message) => {
        if (message.type() === "error") listen(message.text());
      });
      page.on("pageerror", (error) => listen(error.message));
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({ colorScheme: "light" });
      await ready(page, `/c/${id}`);
      await chooseReadSetting(await openAccess(page, js), js, "link");
      await browserExpect
        .poll(async () => (await prisma.collection.findUniqueOrThrow({ where: { id } })).visibility)
        .toBe("link");
      await ready(page, `/c/${id}`);
      let shared = await openShare(page, page.locator(".bar-page"));
      await browserExpect(shared.getByText("Anyone with this link can read it.")).toBeVisible();
      const linkField = shared.getByRole("textbox");
      await browserExpect(linkField).toHaveValue(new RegExp(`^${origin}/c/${id}\\?k=`));
      const shown = await linkField.inputValue();
      await shared.getByRole("button", { name: "Reset link", exact: true }).click();
      if (js)
        await browserExpect(shared.getByRole("status")).toHaveText(
          "New link made. The old link no longer works.",
        );
      else {
        await browserExpect(page).toHaveURL(`${origin}/c/${id}?notice=link-reset`);
        shared = await openShare(page, page.locator(".bar-page"));
      }
      await browserExpect(shared.getByRole("textbox")).toHaveValue(
        new RegExp(`^${origin}/c/${id}\\?k=`),
      );
      expect(hydration).toEqual([]);
      await browserExpect(shared.getByRole("textbox")).not.toHaveValue(shown);
      // The team's review finds public collections: its Delete opens the keeper's toolbar.
      await setVisibility(id, "public", actor.token);
      await ready(page, `/manage/collections?q=${id}`);
      // Delete opens the collection, whose keeper's toolbar holds the Delete popup.
      await chooseAction(page, "delete", page.locator(".ops-table tbody tr"));
      await browserExpect(page).toHaveURL(new RegExp(`/c/${id}(\\?|$)`));
      if (js) {
        await page.getByRole("button", { name: "Delete collection", exact: true }).click();
        const confirm = page.getByRole("dialog", { name: /^Delete “/ });
        await confirm.getByRole("button", { name: "Delete", exact: true }).click();
        await browserExpect(page).toHaveURL(`${origin}/manage/content?notice=collection-deleted`);
        await browserExpect(page.locator("h1")).toHaveText("Collections");
        expect(await prisma.collection.findUnique({ where: { id } })).toBeNull();
      }
    } finally {
      await close();
    }
  }
}, 60000);

it("shares hubs, collections and the site through one popup", async () => {
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `sharing-${crypto.randomUUID()}@example.com`,
    name: "Sharing fixture",
  });
  const actor = await prisma.user.findUniqueOrThrow({
    where: { id: signed.body.user.id },
    include: { currentHub: true },
  });
  const token = signed.headers["set-auth-token"];
  const create = async (visibility: Visibility) =>
    (
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(token, { type: "bearer" })
        .send({
          title: visibility === "public" ? "Shareable collection" : "Restricted share fixture",
          visibility,
        })
        .expect(201)
    ).body.data as { id: string; linkKey: string | null };
  const publicId = (await create("public")).id;
  const restricted = await create("link");
  const restrictedId = restricted.id;
  const access = restricted.linkKey ?? "";
  expect(access).not.toBe("");
  const ownedHub = actor.currentHub;
  if (!ownedHub) throw new Error("Sharing fixture requires a hub");
  for (const js of [true, false]) {
    const { page, close } = await freshPage(js);
    try {
      const cases = [
        {
          from: `/@${ownedHub.handle}`,
          kind: "hub",
          // The hub's permanent address, so a renamed handle never breaks the link.
          url: `${origin}/h/${ownedHub.id}`,
          within: page.locator("main"),
          trigger: "Share",
        },
        {
          from: `/c/${publicId}`,
          kind: "collection",
          url: `${origin}/c/${publicId}`,
          within: page.locator(".bar-page"),
          trigger: "Share",
        },
        {
          from: "/about",
          kind: "site",
          url: origin,
          within: page.locator("main"),
          trigger: "Share Ntumie",
        },
      ];
      if (js) await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
      for (const item of cases) {
        await ready(page, item.from);
        // One popup on every page that shares: the apps, then the link with Copy; the page stays.
        const popup = await openShare(page, item.within, item.trigger);
        expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(item.from);
        await browserExpect(popup.getByRole("textbox")).toHaveValue(item.url);
        await browserExpect(popup.locator(".app-btn")).toHaveCount(4);
        const copy = popup.getByRole("button", { name: "Copy", exact: true });
        if (js) {
          await copy.click();
          expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(item.url);
        }
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({ path: `/tmp/share-${item.kind}-${js}-${width}.png` });
        }
        await popup.getByRole("button", { name: "Close", exact: true }).click();
        await browserExpect(popup).toHaveCount(0);
      }
      // A link-only collection read through its link shares that link.
      await ready(page, `/c/${restrictedId}?k=${encodeURIComponent(access)}`);
      const linkOnly = await openShare(page, page.locator(".bar-page"));
      await browserExpect(linkOnly.getByRole("textbox")).toHaveValue(
        `${origin}/c/${restrictedId}?k=${encodeURIComponent(access)}`,
      );
      await browserExpect(linkOnly).toContainText("Anyone with this link can read it.");
      // Without its link, it isn't there to share.
      await ready(page, `/c/${restrictedId}`);
      await browserExpect(page.locator(".share-btn")).toHaveCount(0);
      await browserExpect(page.locator("main")).not.toContainText("Restricted share fixture");
      // The share page is gone.
      const gone = await page.goto(`${origin}/share?kind=collection&id=${publicId}`);
      expect(gone?.status()).toBe(404);
    } finally {
      await close();
    }
  }
}, 60000);

it("records authenticated copy links and successful opens across all share targets", async () => {
  const signed = await signInHubOwner(
    app.getHttpServer(),
    {
      email: `share-cycle-${crypto.randomUUID()}@example.com`,
      name: "Sharing cycle",
    },
    { plan: "premium" },
  );
  const actor = await prisma.user.findUniqueOrThrow({
    where: { id: signed.body.user.id },
    include: { currentHub: true },
  });
  const collection = (
    await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(signed.headers["set-auth-token"], { type: "bearer" })
      .send({ title: "Sharing cycle guide", visibility: "public" })
      .expect(201)
  ).body.data;
  const { page, close } = await freshPage();
  const recipient = await freshPage();
  try {
    for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
      const [name, ...value] = raw.split(";")[0].split("=");
      await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
    }
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    for (const [kind, id, from, within, trigger] of [
      // Their own hub's Share is on Your home (its page shows them the way back instead).
      ["hub", actor.currentHub?.id, "/home", "main", "Share"],
      ["collection", collection.id, `/c/${collection.id}`, ".bar-page", "Share"],
      ["site", null, "/about", "main", "Share Ntumie"],
    ] as const) {
      const before = await prisma.shareEntry.count({ where: { createdByUserId: actor.id } });
      await ready(page, from);
      // Opening Share records nothing; the first Copy makes the tracked link.
      const popup = await openShare(page, page.locator(within), trigger);
      expect(await prisma.shareEntry.count({ where: { createdByUserId: actor.id } })).toBe(before);
      const copy = popup.getByRole("button", { name: /^Cop/ });
      await copy.click();
      await browserExpect(page.locator(".toast")).toContainText("Link copied");
      const link = await page.evaluate(() => navigator.clipboard.readText());
      await browserExpect(popup.getByRole("textbox")).toHaveValue(link);
      const shareId = new URL(link).searchParams.get("via");
      expect(shareId).toBeTruthy();
      const stored = await prisma.shareEntry.findUniqueOrThrow({
        where: { id: shareId as string },
      });
      expect(stored.createdByUserId).toBe(actor.id);
      expect(stored.context).toEqual({ destination: "copy_link" });
      expect(stored.message).toBe(`Share ${kind}`);
      expect(stored.resourceId).toBe(id);
      expect(stored.openCount).toBe(0);
      await copy.click();
      expect(await prisma.shareEntry.count({ where: { createdByUserId: actor.id } })).toBe(
        before + 1,
      );
      await recipient.page.request.get(link);
      expect(
        (await prisma.shareEntry.findUniqueOrThrow({ where: { id: stored.id } })).openCount,
      ).toBe(0);
      const attributedLink = new URL(link);
      attributedLink.searchParams.set("utm_source", "newsletter");
      attributedLink.searchParams.set("utm_campaign", "reading-week");
      attributedLink.searchParams.set("unrelated", "do-not-store");
      await recipient.page.goto(attributedLink.href);
      await browserExpect
        .poll(
          async () =>
            (await prisma.shareEntry.findUniqueOrThrow({ where: { id: stored.id } })).openCount,
        )
        .toBe(1);
      await recipient.page.reload();
      await browserExpect
        .poll(
          async () =>
            (await prisma.shareEntry.findUniqueOrThrow({ where: { id: stored.id } })).openCount,
        )
        .toBe(2);
      expect(await prisma.shareOpen.count({ where: { shareId: stored.id } })).toBe(2);
      const opens = await prisma.shareOpen.findMany({ where: { shareId: stored.id } });
      expect(opens[0].eventId).not.toBe(opens[1].eventId);
      expect(opens[0].payloadHash).toBe(opens[1].payloadHash);
      expect(opens[0].occurredAt).toBeInstanceOf(Date);
      expect(opens[0].attribution).toEqual({
        utm_source: "newsletter",
        utm_campaign: "reading-week",
      });
      expect(JSON.stringify(opens)).not.toContain("do-not-store");
    }
    const privateCollection = (
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(signed.headers["set-auth-token"], { type: "bearer" })
        .send({
          title: "Private tracked collection",

          visibility: "private",
        })
        .expect(201)
    ).body.data;
    const privateEntry = (
      await request(app.getHttpServer())
        .post("/api/v1/share")
        .auth(signed.headers["set-auth-token"], { type: "bearer" })
        .send({ kind: "collection", id: privateCollection.id })
        .expect(201)
    ).body.data;
    await recipient.page.goto(`${privateEntry.resource.url}&utm_source=email`);
    await browserExpect(recipient.page.locator("h1")).toHaveText(
      "This collection isn't available.",
    );
    const signIn = recipient.page
      .locator("main")
      .getByRole("link", { name: "Sign in", exact: true });
    const resumePath = new URL(
      (await signIn.getAttribute("href")) as string,
      origin,
    ).searchParams.get("returnTo");
    expect(resumePath).toBe(`${privateEntry.resource.path}&utm_source=email`);
    expect(
      (await prisma.shareEntry.findUniqueOrThrow({ where: { id: privateEntry.id } })).openCount,
    ).toBe(0);
    await browserSignIn(recipient.page, actor.email, resumePath as string);
    await browserExpect(recipient.page.locator("h1")).toHaveText("Private tracked collection");
    await browserExpect
      .poll(
        async () =>
          (await prisma.shareEntry.findUniqueOrThrow({ where: { id: privateEntry.id } })).openCount,
      )
      .toBe(1);
  } finally {
    await close();
    await recipient.close();
  }
}, 60000);

it("shows sharing analytics to operators and admins and refreshes after copying and opening", async () => {
  await prisma.shareEntry.deleteMany();
  const operator = await signInHubOwner(app.getHttpServer(), {
    email: `analytics-op-${crypto.randomUUID()}@example.com`,
    name: "Analytics operator",
  });
  const admin = await signInWithCode(app.getHttpServer(), {
    email: `analytics-admin-${crypto.randomUUID()}@example.com`,
    name: "Analytics admin",
  });
  await prisma.operatorGrant.create({ data: { userId: operator.body.user.id, authority: "test" } });
  await prisma.adminGrant.create({
    data: { userId: admin.body.user.id, invitationId: crypto.randomUUID() },
  });
  const operatorBrowser = await freshPage();
  const adminBrowser = await freshPage(false);
  const recipient = await freshPage();
  const page = operatorBrowser.page;
  try {
    for (const [target, signed] of [
      [page, operator],
      [adminBrowser.page, admin],
    ] as const) {
      for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
        const [name, ...value] = raw.split(";")[0].split("=");
        await target.context().addCookies([{ name, value: value.join("="), url: origin }]);
      }
    }
    await recipient.page.goto(`${origin}/manage/analytics`);
    await browserExpect(recipient.page).toHaveURL(/\/sign-in\?/);
    expect(new URL(recipient.page.url()).searchParams.get("returnTo")).toBe("/manage/analytics");
    await ready(page, "/manage/analytics");
    await browserExpect(page.locator("[data-metric=shares]")).toHaveText("0");
    await browserExpect(page.locator("[data-metric=opens]")).toHaveText("0");
    await browserExpect(page.getByText(/No shares recorded yet/)).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Manage", exact: true });
    expect((await nav.getByRole("link").allTextContents()).slice(-2)).toEqual([
      "Analytics",
      "Audit log",
    ]);
    await browserExpect(nav.getByRole("link", { name: "Analytics", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const sharing = await page.context().newPage();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await ready(sharing, "/about");
    const popup = await openShare(sharing, sharing.locator("main"), "Share Ntumie");
    await popup.getByRole("button", { name: "Copy", exact: true }).click();
    await browserExpect(sharing.locator(".toast")).toContainText("Link copied");
    const link = await popup.getByRole("textbox").inputValue();
    const shareId = new URL(link).searchParams.get("via") as string;
    expect(shareId).toBeTruthy();
    expect((await prisma.shareEntry.findUniqueOrThrow({ where: { id: shareId } })).message).toBe(
      "Share site",
    );
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await browserExpect(page.locator("[data-metric=shares]")).toHaveText("1");
    await browserExpect(page.locator("[data-metric=opens]")).toHaveText("0");
    await recipient.page.goto(link);
    await browserExpect
      .poll(
        async () =>
          (await prisma.shareEntry.findUniqueOrThrow({ where: { id: shareId } })).openCount,
      )
      .toBe(1);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await browserExpect(page.locator("[data-metric=opens]")).toHaveText("1");
    await browserExpect(page.getByRole("table", { name: "Sharing by destination" })).toContainText(
      "Copy link",
    );
    await browserExpect(page.getByRole("table", { name: "Sharing by resource" })).toContainText(
      "Site",
    );
    await page.screenshot({ path: "/tmp/manage-analytics-light.png", fullPage: true });
    await recipient.page.reload();
    await browserExpect
      .poll(
        async () =>
          (await prisma.shareEntry.findUniqueOrThrow({ where: { id: shareId } })).openCount,
      )
      .toBe(2);
    await ready(adminBrowser.page, "/manage/analytics");
    await browserExpect(adminBrowser.page.locator("[data-metric=opens]")).toHaveText("2");
    expect(
      (
        await adminBrowser.page
          .getByRole("navigation", { name: "Manage", exact: true })
          .getByRole("link")
          .allTextContents()
      ).slice(-2),
    ).toEqual(["Analytics", "Audit log"]);
    await adminBrowser.page.getByRole("button", { name: "Refresh", exact: true }).click();
    await browserExpect(adminBrowser.page.locator("[data-metric=shares]")).toHaveText("1");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: "/tmp/manage-analytics-dark-phone.png", fullPage: true });
    await prisma.operatorGrant.delete({ where: { userId: operator.body.user.id } });
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await browserExpect(page.locator("h1")).toHaveText("Not available");
    await ready(page, "/manage/collections");
    await browserExpect(
      page
        .getByRole("navigation", { name: "Manage", exact: true })
        .getByRole("link", { name: "Analytics", exact: true }),
    ).toHaveCount(0);
  } finally {
    await operatorBrowser.close();
    await adminBrowser.close();
    await recipient.close();
  }
}, 60000);

describe("reading by link", () => {
  for (const js of [true, false]) {
    it(`reads every link with the link's key, lands on a link's anchor and filters without losing the key (${js})`, async () => {
      const signed = await signInHubOwner(app.getHttpServer(), {
        email: `item-routes-${crypto.randomUUID()}@example.com`,
        name: "Item owner",
      });
      const owner = signed.headers["set-auth-token"] as string;
      const created = await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(owner, { type: "bearer" })
        .send({
          visibility: "link",
          title: "Item route guide",
          description: "A guide with enough context to fold while reading its items.",
        })
        .expect(201);
      const id = created.body.data.id as string;
      const token = created.body.data.linkKey as string;
      expect(token).toBeTruthy();
      await prisma.resource.create({
        data: {
          collectionId: id,
          kind: "heading",
          titleOverride: "A later section",
          sectionDescription: "Context stays visible when this section is collapsed.",
          position: 22,
        },
      });
      await prisma.resource.createMany({
        data: Array.from({ length: 21 }, (_, position) => ({
          collectionId: id,
          kind: "external_link",
          url: `https://fixture-links.dev/earlier-${position}`,
          position,
        })),
      });
      const link = await prisma.resource.create({
        data: {
          collectionId: id,
          kind: "external_link",
          url: "https://fixture-links.dev/details",
          position: 23,
          tags: await itemTags(prisma, ["reference"]),
        },
      });
      await prisma.linkMetadata.upsert({
        where: { url: link.url as string },
        create: {
          url: link.url as string,
          state: "ready",
          fetchedAt: new Date(),
          title: "A useful resource",
          description: "Context for this saved link.",
          siteName: "Reference library",
        },
        update: {
          state: "ready",
          fetchedAt: new Date(),
          title: "A useful resource",
          description: "Context for this saved link.",
          siteName: "Reference library",
        },
      });
      const { page, close } = await freshPage(js);
      try {
        const base = `/c/${id}`;
        await ready(page, `${base}?k=${token}#item-${link.id}`);
        // The whole collection, the 24th item included, with the link's note area and anchor.
        await browserExpect(page.locator(".doc-reader .res")).toHaveCount(22);
        const row = page.locator(`#item-${link.id}`);
        await browserExpect(row).toContainText("A useful resource");
        await browserExpect(row).toContainText("Reference library");
        await browserExpect(row).toContainText("Context for this saved link.");
        if (js) await browserExpect(row).toBeInViewport();
        // Compact leaves out what each page is about.
        await page.getByRole("button", { name: /^View: / }).click();
        await page
          .locator("#reader-mode")
          .getByRole("link", { name: /^Compact/ })
          .click();
        await browserExpect(row).not.toContainText("Context for this saved link.");
        expect(new URL(page.url()).searchParams.get("k")).toBe(token);
        // A tag narrows to its links and keeps the key.
        await row.getByRole("link", { name: "reference", exact: true }).click();
        await browserExpect(page.locator(".doc-reader .res")).toHaveCount(1);
        await browserExpect(
          page.getByRole("status").filter({ hasText: "Showing 1 link tagged reference" }),
        ).toBeVisible();
        expect(new URL(page.url()).searchParams.get("k")).toBe(token);
        // Find narrows by words, and keeps the key and the tag.
        await page.getByRole("link", { name: "Find in this collection" }).click();
        await page
          .getByRole("searchbox", { name: "Find in this collection" })
          .fill("nothing like it");
        await page.getByRole("button", { name: "Find", exact: true }).click();
        await browserExpect(
          page.getByRole("status").filter({ hasText: "No links match." }),
        ).toBeVisible();
        const url = new URL(page.url());
        expect(url.searchParams.get("k")).toBe(token);
        expect(url.searchParams.getAll("tag")).toEqual(["reference"]);
        // The section that holds no match is left out while filtering.
        await browserExpect(page.getByRole("heading", { name: "A later section" })).toHaveCount(0);
        await page.getByRole("link", { name: "Clear", exact: true }).click();
        await browserExpect(page.locator(".doc-reader .res")).toHaveCount(22);
        // Without the key, the link-only collection isn't there.
        await ready(page, base);
        await browserExpect(page.locator("h1")).toHaveText("This collection isn't available.");
      } finally {
        await close();
        await prisma.collection.delete({ where: { id } });
      }
    }, 30000);
  }
});

it("lets a signed-in link reader read and save a link-only collection, but not comment or join it", async () => {
  const author = await signInHubOwner(app.getHttpServer(), {
    email: `link-author-${crypto.randomUUID()}@example.com`,
    name: "Link author",
  });
  const created = await request(app.getHttpServer())
    .post("/api/v1/collections")
    .auth(author.headers["set-auth-token"], { type: "bearer" })
    .send({ title: "Read by link only", visibility: "link" })
    .expect(201);
  const id = created.body.data.id as string;
  const key = created.body.data.linkKey as string;
  expect(key).toBeTruthy();
  const reader = await signInHubOwner(app.getHttpServer(), {
    email: `link-reader-${crypto.randomUUID()}@example.com`,
    name: "Link reader",
  });
  const readerId = reader.body.user.id as string;
  // The API refuses a link reader's comment: only people added can comment.
  const refused = await request(app.getHttpServer())
    .post(`/api/v1/collections/${id}/comments`)
    .auth(reader.headers["set-auth-token"], { type: "bearer" })
    .set("x-link-key", key)
    .send({ body: "May I comment?" })
    .expect(403);
  expect(refused.body.error.code).toBe("comment_needs_access");
  for (const js of [true, false]) {
    await prisma.collectionSave.deleteMany({ where: { collectionId: id, userId: readerId } });
    const { page, close } = await freshPage(js);
    try {
      for (const raw of reader.headers["set-cookie"] as unknown as string[]) {
        const [name, ...value] = raw.split(";")[0].split("=");
        await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      }
      await ready(page, `/c/${id}?k=${key}`);
      await browserExpect(page.locator("h1")).toHaveText("Read by link only");
      await browserExpect(page.getByLabel("Add to the discussion")).toHaveCount(0);
      await browserExpect(page.locator(".disc-note")).toContainText(
        "Only people added to this collection can comment",
      );
      const save = page.locator(".reader-strip .keep-ic");
      await browserExpect(save).toHaveAttribute("aria-pressed", "false");
      await save.click();
      await browserExpect(page.locator(".reader-strip .keep-ic")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(
        await prisma.collectionSave.count({ where: { collectionId: id, userId: readerId } }),
      ).toBe(1);
      // Opening the link never adds the reader to the collection (Shared with me).
      expect(
        await prisma.collectionShare.count({ where: { collectionId: id, userId: readerId } }),
      ).toBe(0);
    } finally {
      await close();
    }
  }
}, 45000);

it("preserves private sharing destinations, returns Manage access to its collection after session expiry, with and without JavaScript", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `resume-owner-${crypto.randomUUID()}@example.com`;
    const signed = await signInHubOwner(
      app.getHttpServer(),
      { email, name: "Resume owner" },
      { plan: "premium" },
    );
    const receiverEmail = `resume-receiver-${crypto.randomUUID()}@example.com`;
    const receiver = await signInWithCode(app.getHttpServer(), { email: receiverEmail });
    const id = (
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(signed.headers["set-auth-token"], { type: "bearer" })
        .send({ visibility: "private", title: "Resume sharing" })
        .expect(201)
    ).body.data.id as string;
    const path = `/c/${id}`;
    const { page, close } = await freshPage(js);
    const verify = async () => {
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByRole("button", { name: "Continue with email", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
      await page.getByLabel("Six-digit code").fill(await capturedCode(email));
      await page.getByRole("button", { name: verifyCode }).click();
    };
    const expire = async () => {
      await prisma.requestBudget.deleteMany();
      await prisma.session.updateMany({
        where: { user: { email } },
        data: { expiresAt: new Date(0) },
      });
    };
    const visibility = async () =>
      (await prisma.collection.findUniqueOrThrow({ where: { id } })).visibility;
    // The link's key as Share shows it.
    const sharedKey = async () => {
      await ready(page, path);
      const popup = await openShare(page, page.locator(".bar-page"));
      const field = popup.getByRole("textbox");
      await browserExpect(field).toHaveValue(new RegExp(`^${origin}/c/${id}\\?k=`));
      const key = new URL(await field.inputValue()).searchParams.get("k");
      await page.keyboard.press("Escape");
      return key;
    };
    try {
      await ready(page, path);
      const signIn = page.locator('main a[href^="/sign-in?"]');
      const destination = new URL(
        (await signIn.getAttribute("href")) ?? "",
        origin,
      ).searchParams.get("returnTo");
      expect(destination).toBe(path);
      await signIn.click();
      await verify();
      await browserExpect(page.locator("h1")).toHaveText("Resume sharing");
      await browserExpect(page).toHaveURL(`${origin}${path}`);

      // The receiver has an account, so adding them as a contributor shares it at once.
      let access = await openAccess(page, js);
      await access.getByLabel("Add people", { exact: true }).fill(receiverEmail);
      if (js) await access.locator(".suggest").click();
      await access.getByLabel("Access", { exact: true }).selectOption("contributor");
      await access.getByRole("button", { name: "Send invitation", exact: true }).click();
      await browserExpect
        .poll(async () =>
          prisma.collectionShare.findFirst({
            where: { collectionId: id, userId: receiver.body.user.id },
          }),
        )
        .toMatchObject({ role: "contributor" });
      expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(0);

      // Link-only, then Reset link, then back to only people with access.
      await ready(page, path);
      await chooseReadSetting(await openAccess(page, js), js, "link");
      await browserExpect.poll(visibility).toBe("link");
      const first = await sharedKey();
      expect(first).toBeTruthy();
      await request(app.getHttpServer())
        .get(`/api/v1/collections/${id}`)
        .set("x-link-key", first ?? "")
        .expect(200);
      await ready(page, path);
      const shared = await openShare(page, page.locator(".bar-page"));
      await shared.getByRole("button", { name: "Reset link", exact: true }).click();
      if (js)
        await browserExpect(shared.getByRole("textbox")).not.toHaveValue(
          `${origin}${path}?k=${first}`,
        );
      else await browserExpect(page).toHaveURL(`${origin}${path}?notice=link-reset`);
      const reset = await sharedKey();
      expect(reset).toBeTruthy();
      expect(reset).not.toBe(first);
      await request(app.getHttpServer())
        .get(`/api/v1/collections/${id}`)
        .set("x-link-key", reset ?? "")
        .expect(200);
      await request(app.getHttpServer())
        .get(`/api/v1/collections/${id}`)
        .set("x-link-key", first ?? "")
        .expect(404);
      await ready(page, path);
      await chooseReadSetting(await openAccess(page, js), js, "private");
      await browserExpect.poll(visibility).toBe("private");
      await request(app.getHttpServer())
        .get(`/api/v1/collections/${id}`)
        .set("x-link-key", reset ?? "")
        .expect(404);

      // After the session expires, an action leads to sign-in and back to the collection. It is
      // not resumed: the owner chooses again.
      await ready(page, path);
      access = await openAccess(page, js);
      await expire();
      await chooseReadSetting(access, js, "public");
      await browserExpect(page.locator("h1")).toHaveText("Sign in to Ntumie");
      expect(new URL(page.url()).searchParams.get("returnTo")).toBe(path);
      await verify();
      await browserExpect(page).toHaveURL(`${origin}${path}`);
      await browserExpect(page.locator("h1")).toHaveText("Resume sharing");
      expect(await visibility()).toBe("private");
      expect(
        (await page.context().cookies()).some((cookie) => cookie.name === "pending_action"),
      ).toBe(false);
    } finally {
      await close();
    }
  }
}, 120000);

it("offers checked shorter usernames without replacing a draft until chosen", async () => {
  const { page, close } = await freshPage();
  let release = () => {};
  try {
    const email = `short-name-${crypto.randomUUID()}@example.com`;
    await browserSignIn(page, email, "/settings");
    await browserExpect(page.locator("h1")).toHaveText("Settings");
    const before = await prisma.user.findUniqueOrThrow({ where: { email } });
    const input = page.getByLabel("Username", { exact: true });
    await browserExpect(input).toHaveAttribute("maxlength", "255");
    const long = "somethingverylongwhatwillyoudoaboutthat";
    await input.fill(long);
    const choice = page.getByRole("button", { name: /^Use / });
    await browserExpect(choice).toHaveText(/^Use somethingverylo-[a-z0-9]{4}$/);
    const first = (await choice.innerText()).slice(4);
    await browserExpect(input).toHaveValue(long);
    await browserExpect(page.locator("#username-status")).toContainText("3–20");
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).username).toBe(
      before.username,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: "/tmp/username-suggestion-mobile.png",
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({
      path: "/tmp/username-suggestion-desktop.png",
      fullPage: true,
      animations: "disabled",
    });

    // Checking is not reserving: a competing claim must still block acceptance.
    await prisma.user.create({
      data: {
        name: "Competing claim",
        email: `claim-${crypto.randomUUID()}@example.com`,
        username: first.replaceAll("-", ""),
      },
    });
    await choice.click();
    await browserExpect(page.locator("#username-status")).toContainText("already in use");
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).username).toBe(
      before.username,
    );
    await input.fill(long);
    await browserExpect(choice).toHaveText(/^Use somethingverylo-[a-z0-9]{4}$/);
    await browserExpect(choice).not.toHaveText(`Use ${first}`);
    const suggested = (await choice.innerText()).slice(4);
    expect(suggested.length).toBeLessThanOrEqual(20);
    await choice.click();
    await browserExpect(input).toBeFocused();
    await browserExpect(page.locator(".profile-save-status.success")).toContainText("Saved");
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).username).toBe(suggested);

    let started = () => {};
    const checking = new Promise<void>((resolve) => {
      started = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stale = "anotherverylongusernametocheck";
    const route = `**/api/v1/profile/username-availability?username=${stale}`;
    await page.route(route, async (request) => {
      started();
      await held;
      await request.fulfill({
        headers: apiResponseHeaders(),
        json: { data: { username: stale, status: "invalid", suggestion: "stale-name-a7k2" } },
      });
    });
    await input.fill(stale);
    await checking;
    await input.fill("share");
    await browserExpect(page.locator("#username-status")).toContainText("reserved");
    release();
    await browserExpect(choice).toHaveCount(0);
    await browserExpect(input).toHaveValue("share");
    await page.unroute(route);
    await page.route("**/api/v1/profile/username-availability?*", (request) => request.abort());
    await input.fill(long);
    await browserExpect(page.locator("#username-status")).toContainText("couldn't");
    await browserExpect(input).toHaveValue(long);
    await browserExpect(choice).toHaveCount(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).username).toBe(suggested);
  } finally {
    release();
    await close();
  }
}, 30000);

it("tracks copies and opens of a new link-only collection link and its reset links", async () => {
  await prisma.requestBudget.deleteMany();
  const email = `issued-copy-${crypto.randomUUID()}@example.com`;
  const signed = await signInWithCode(
    app.getHttpServer(),
    { email, name: "Link owner" },
    { plan: "premium" },
  );
  const created = await request(app.getHttpServer())
    .post("/api/v1/collections")
    .auth(signed.headers["set-auth-token"], { type: "bearer" })
    .send({ visibility: "private", title: "Issued link guide" })
    .expect(201);
  const id = created.body.data.id as string;
  const { page, close } = await freshPage();
  const recipient = await freshPage();
  try {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const path = `/c/${id}`;
    await browserSignIn(page, email, path);
    let previousToken: string | null = null;
    let previousIssued = "";
    for (let i = 0; i < 3; i++) {
      await ready(page, path);
      // First the collection turns link-only in Manage access; then Share's Reset link issues a
      // new link twice.
      if (i === 0) {
        await chooseReadSetting(await openAccess(page), true, "link");
        await browserExpect
          .poll(
            async () => (await prisma.collection.findUniqueOrThrow({ where: { id } })).visibility,
          )
          .toBe("link");
      } else {
        const sharing = await openShare(page, page.locator(".bar-page"));
        await sharing.getByRole("button", { name: "Reset link", exact: true }).click();
        await browserExpect(sharing.getByRole("textbox")).not.toHaveValue(previousIssued);
      }
      // Sharing the new link from the collection's bar: the popup's Copy hands out its tracked form.
      await ready(page, path);
      const popup = await openShare(page, page.locator(".bar-page"));
      const field = popup.getByRole("textbox");
      await browserExpect(field).toHaveValue(new RegExp(`^${origin}/c/${id}\\?k=`));
      await browserExpect(field).not.toHaveValue(previousIssued);
      const issued = new URL(await field.inputValue());
      expect(issued.searchParams.get("k")).toBeTruthy();
      expect(issued.searchParams.get("k")).not.toBe(previousToken);
      expect(issued.searchParams.has("via")).toBe(false);
      const copy = popup.getByRole("button", { name: /^Cop/ });
      await copy.click();
      await browserExpect(popup.getByRole("textbox")).toHaveValue(/via=/);
      const tracked = await popup.getByRole("textbox").inputValue();
      await browserExpect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(tracked);
      const url = new URL(tracked);
      expect(url.searchParams.get("k")).toBe(issued.searchParams.get("k"));
      const shareId = url.searchParams.get("via") as string;
      const entry = await prisma.shareEntry.findUniqueOrThrow({ where: { id: shareId } });
      expect(entry.resourceId).toBe(id);
      expect(entry.createdByUserId).toBe(signed.body.user.id);
      expect(entry.context).toEqual({ destination: "copy_link" });
      await copy.click();
      expect(await prisma.shareEntry.count({ where: { resourceId: id } })).toBe(i + 1);
      await recipient.page.goto(tracked);
      await browserExpect(recipient.page.locator("h1")).toHaveText("Issued link guide");
      await browserExpect
        .poll(
          async () =>
            (await prisma.shareEntry.findUniqueOrThrow({ where: { id: shareId } })).openCount,
        )
        .toBe(1);
      previousToken = issued.searchParams.get("k");
      previousIssued = issued.href;
      await page.keyboard.press("Escape");
    }
  } finally {
    await close();
    await recipient.close();
  }
}, 60000);

it("invites, changes and removes people and sets general access in Manage access, with and without JavaScript", async () => {
  const recipient = (address: string) =>
    emailKey(emailConfig().suppressionSecret, "recipient", address);
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `access-owner-${crypto.randomUUID()}@example.com`;
    // Premium: its private collection takes any number of people.
    const signed = await signInHubOwner(
      app.getHttpServer(),
      { email, name: "Access owner" },
      { plan: "premium" },
    );
    const token = signed.headers["set-auth-token"] as string;
    const title = `Access popup ${js}`;
    const id = (
      await request(app.getHttpServer())
        .post("/api/v1/collections")
        .auth(token, { type: "bearer" })
        .send({ visibility: "private", title })
        .expect(201)
    ).body.data.id as string;
    const path = `/c/${id}`;
    const invitee = `access-invitee-${crypto.randomUUID()}@example.com`;
    const invitation = () =>
      prisma.collectionInvitation.findFirst({ where: { collectionId: id, email: invitee } });
    const { page, close } = await freshPage(js);
    try {
      await browserSignIn(page, email, path);
      await browserExpect(page.locator("h1")).toHaveText(title);
      let access = await openAccess(page, js);
      await browserExpect(access.locator(".share-row").first()).toContainText("Access owner (you)");
      await browserExpect(access.locator(".share-row").first()).toContainText("Owner");

      // A no-account address gets an invitation, as a reader, with a message.
      await access.getByLabel("Add people", { exact: true }).fill(invitee);
      if (js) {
        await access.locator(".suggest").click();
        await browserExpect(access.locator(".chip")).toHaveText(invitee);
      }
      await browserExpect(access.getByLabel("Access", { exact: true })).toHaveValue("viewer");
      await access.getByLabel("Message", { exact: true }).fill("A few links for the trip.");
      await access.getByRole("button", { name: "Send invitation", exact: true }).click();
      if (js)
        await browserExpect(access.locator(".toast")).toContainText(
          `Invited ${invitee} as a reader`,
        );
      else {
        await browserExpect(page).toHaveURL(`${origin}${path}?notice=access-invited`);
        await browserExpect(page.locator(".form-notice")).toHaveText("Invitation sent.");
        access = await openAccess(page, js);
      }
      await browserExpect.poll(invitation).toMatchObject({
        email: invitee,
        role: "viewer",
        message: "A few links for the trip.",
      });
      expect(await prisma.collectionShare.count({ where: { collectionId: id } })).toBe(0);
      expect(await prisma.emailOutbox.count({ where: { recipientKey: recipient(invitee) } })).toBe(
        1,
      );
      const row = access.locator(".share-row").filter({ hasText: invitee });
      await browserExpect(row).toContainText("Invitation sent");

      // Its role changes in place.
      await access.getByLabel(`Access for ${invitee}`, { exact: true }).selectOption("contributor");
      if (!js) await row.getByRole("button", { name: "Save", exact: true }).click();
      await browserExpect.poll(async () => (await invitation())?.role).toBe("contributor");
      if (js)
        await browserExpect(access.locator(".toast")).toContainText(`${invitee}: Contributor`);
      else {
        await browserExpect(page).toHaveURL(`${origin}${path}?notice=access-changed`);
        access = await openAccess(page, js);
      }
      // The select shows the saved role in place, with or without a script.
      await browserExpect(access.getByLabel(`Access for ${invitee}`, { exact: true })).toHaveValue(
        "contributor",
      );

      // Remove asks first, in the same card (with a script; without one, Save removes).
      await access.getByLabel(`Access for ${invitee}`, { exact: true }).selectOption("remove");
      if (js) {
        await browserExpect(
          access.getByRole("heading", { name: "Remove access", exact: true }),
        ).toBeVisible();
        await browserExpect(
          access.getByRole("heading", { name: `Remove ${invitee}?` }),
        ).toBeVisible();
        await access.getByRole("button", { name: "Cancel", exact: true }).click();
        await browserExpect(row).toBeVisible();
        expect(await invitation()).not.toBeNull();
        await access.getByLabel(`Access for ${invitee}`, { exact: true }).selectOption("remove");
        await access.getByRole("button", { name: "Remove", exact: true }).click();
        await browserExpect(access.locator(".toast")).toContainText(`${invitee} removed`);
      } else {
        await row.getByRole("button", { name: "Save", exact: true }).click();
        await browserExpect(page).toHaveURL(`${origin}${path}?notice=access-removed`);
        access = await openAccess(page, js);
      }
      await browserExpect.poll(invitation).toBeNull();
      await browserExpect(access.locator(".share-row").filter({ hasText: invitee })).toHaveCount(0);

      // A premium private collection has no people limit: with two people added, more can come.
      const friendEmail = `access-friend-${crypto.randomUUID()}@example.com`;
      await signInWithCode(app.getHttpServer(), { email: friendEmail, name: "Friend reader" });
      await request(app.getHttpServer())
        .post(`/api/v1/collections/${id}/shares`)
        .auth(token, { type: "bearer" })
        .send({
          emails: [friendEmail, `access-second-${crypto.randomUUID()}@example.com`],
          role: "viewer",
        })
        .expect((response) => expect(response.status).toBeLessThan(300));
      await ready(page, path);
      access = await openAccess(page, js);
      await browserExpect(access.locator(".share-row")).toHaveCount(3);
      await browserExpect(access.getByLabel("Add people", { exact: true })).toBeVisible();
      await browserExpect(access.getByRole("button", { name: "Upgrade", exact: true })).toHaveCount(
        0,
      );

      if (js) {
        // Signed in, the appearance cookie picks the theme (light-first).
        for (const scheme of ["light", "dark"] as const)
          for (const width of [1280, 390]) {
            await page.context().addCookies([{ name: "appearance", value: scheme, url: origin }]);
            await page.setViewportSize({ width, height: 900 });
            await ready(page, path);
            await browserExpect(page.locator("html")).toHaveAttribute("data-theme", scheme);
            access = await openAccess(page, js);
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            expect(await access.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
            await page.screenshot({
              path: `/tmp/manage-access-${width}-${scheme}.png`,
              animations: "disabled",
            });
          }
        await page.context().addCookies([{ name: "appearance", value: "light", url: origin }]);
        await page.setViewportSize({ width: 1280, height: 900 });
        await ready(page, path);
        access = await openAccess(page, js);

        // General access saves at once; Undo puts it back.
        const setting = access.getByLabel("Who can read it", { exact: true });
        await setting.selectOption("link");
        await browserExpect(access.locator(".toast")).toContainText(
          "Anyone with the link can now read it.",
        );
        await browserExpect(setting).toHaveValue("link");
        expect((await prisma.collection.findUniqueOrThrow({ where: { id } })).visibility).toBe(
          "link",
        );
        await access.locator(".toast").getByRole("button", { name: "Undo", exact: true }).click();
        await browserExpect(access.locator(".toast")).toContainText("Undone");
        await browserExpect
          .poll(
            async () => (await prisma.collection.findUniqueOrThrow({ where: { id } })).visibility,
          )
          .toBe("private");
        await browserExpect(setting).toHaveValue("private");
      }
    } finally {
      await close();
    }
  }
}, 90000);

it("meets a free account choosing private with the Upgrade fake door, and keeps a read-only collection's note", async () => {
  const plansLine = "Plans are coming. We noted that you asked.";
  const readOnlyLine =
    "This private collection is read-only on the free plan. Make it public or link-only to change it, or upgrade.";
  const interest = () =>
    prisma.featureInterest.count({ where: { feature: "private_collections" } });
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `free-owner-${js}-${crypto.randomUUID()}@example.com`;
    const signed = await signInHubOwner(
      app.getHttpServer(),
      { email, name: "Free owner" },
      { plan: "premium" },
    );
    const token = signed.headers["set-auth-token"] as string;
    const make = async (title: string, visibility: Visibility) =>
      (
        await request(app.getHttpServer())
          .post("/api/v1/collections")
          .auth(token, { type: "bearer" })
          .send({ title, visibility })
          .expect(201)
      ).body.data.id as string;
    const open = await make(`Open garden ${js}`, "public");
    const locked = await make(`Kept private ${js}`, "private");
    // Private was made on premium; on the free plan it stays private and read-only.
    await prisma.user.update({ where: { id: signed.body.user.id }, data: { plan: "free" } });
    const visibility = async (id: string) =>
      (await prisma.collection.findUniqueOrThrow({ where: { id } })).visibility;
    const { page, close } = await freshPage(js);
    try {
      await browserSignIn(page, email, `/c/${open}`);
      await browserExpect(page.locator("h1")).toHaveText(`Open garden ${js}`);

      // Manage access: Only people with access is marked premium; choosing it is the fake door.
      let access = await openAccess(page, js);
      const setting = access.getByLabel("Who can read it", { exact: true });
      await browserExpect(setting.locator('option[value="private"]')).toHaveText(
        "Only people with access (Premium)",
      );
      const before = await interest();
      await setting.selectOption("private");
      if (js) {
        await browserExpect(access.locator(".toast")).toContainText(plansLine);
        await browserExpect(setting).toHaveValue("public");
      } else {
        await access.locator(".share-general").getByRole("button", { name: "Save" }).click();
        await browserExpect(page).toHaveURL(`${origin}/c/${open}?notice=soon-private_collections`);
        await browserExpect(page.locator(".toast")).toContainText(plansLine);
      }
      await browserExpect.poll(interest).toBe(before + 1);
      expect(await visibility(open)).toBe("public");

      // The read-only collection: a note with Upgrade, no Editing, and no one new in Manage access.
      await ready(page, `/c/${locked}`);
      const note = page.locator(".read-only-note");
      await browserExpect(note).toContainText(readOnlyLine);
      await browserExpect(note.getByRole("button", { name: "Upgrade", exact: true })).toBeVisible();
      if (js) {
        await page.locator(".reader-strip .mode-btn").click();
        await browserExpect(page.locator("#reader-mode .mode-item")).not.toContainText(["Editing"]);
        await page.keyboard.press("Escape");
      }
      await ready(page, `/c/${locked}?mode=editing`);
      await browserExpect(page.locator(".sheet.editing")).toHaveCount(0);
      access = await openAccess(page, js);
      await browserExpect(access.locator(".share-limit")).toContainText(readOnlyLine);
      await browserExpect(access.getByLabel("Add people", { exact: true })).toHaveCount(0);
      const upgradeBefore = await interest();
      await access.getByRole("button", { name: "Upgrade", exact: true }).click();
      if (js) await browserExpect(access.locator(".toast")).toContainText(plansLine);
      else await browserExpect(page.locator(".toast")).toContainText(plansLine);
      await browserExpect.poll(interest).toBe(upgradeBefore + 1);

      // Save a link: a new collection's Private is marked premium; choosing it keeps the setting.
      await ready(page, "/capture?new=1");
      if (js) {
        const pill = page.locator("#sv-aud");
        await browserExpect(pill).toHaveAttribute("aria-label", "Who can read it: Public");
        await pill.click();
        const privateRow = page
          .locator(".sv-audrow")
          .filter({ hasText: "Only people with access" });
        await browserExpect(privateRow.locator(".premium-tag")).toHaveText("Premium");
        const saveBefore = await interest();
        await page.getByRole("radio", { name: readChoice("private") }).click();
        await browserExpect(page.locator(".toast")).toContainText(plansLine);
        await browserExpect(page.getByRole("radio", { name: readChoice("public") })).toBeChecked();
        await browserExpect.poll(interest).toBe(saveBefore + 1);
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await browserExpect(pill).toHaveAttribute("aria-label", "Who can read it: Public");
        await page.screenshot({ path: "/tmp/save-link-premium.png" });
      } else {
        // Without a script the choice posts, and the API's refusal opens the same door.
        await page.getByLabel("Link", { exact: true }).fill("https://fixture-links.dev/premium");
        await page.getByLabel(readChoice("private")).check();
        const saveBefore = await interest();
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await browserExpect(page).toHaveURL(
          /\/capture\/[a-f0-9-]{36}\?notice=soon-private_collections$/,
        );
        await browserExpect(page.locator(".toast")).toContainText(plansLine);
        await browserExpect.poll(interest).toBe(saveBefore + 1);
        await browserExpect(page.getByLabel(readChoice("public"))).toBeChecked();
      }
      // Its owner opens it to the link: it unlocks, and the note goes.
      await ready(page, `/c/${locked}`);
      access = await openAccess(page, js);
      await chooseReadSetting(access, js, "link");
      await browserExpect.poll(() => visibility(locked)).toBe("link");
      await ready(page, `/c/${locked}`);
      await browserExpect(page.locator(".read-only-note")).toHaveCount(0);
    } finally {
      await close();
    }
  }
}, 90000);

it("lets a signed-out invitee open the invitation, make an account and land in the collection", async () => {
  await prisma.requestBudget.deleteMany();
  const owner = await signInHubOwner(
    app.getHttpServer(),
    {
      email: `invite-owner-${crypto.randomUUID()}@example.com`,
      name: "Invite owner",
    },
    { plan: "premium" },
  );
  const token = owner.headers["set-auth-token"] as string;
  const title = "Invited reading";
  const id = (
    await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(token, { type: "bearer" })
      .send({ visibility: "private", title })
      .expect(201)
  ).body.data.id as string;
  const invitee = `invite-new-${crypto.randomUUID()}@example.com`;
  await request(app.getHttpServer())
    .post(`/api/v1/collections/${id}/shares`)
    .auth(token, { type: "bearer" })
    .send({ emails: [invitee], role: "viewer" })
    .expect(201);
  const invitation = await prisma.collectionInvitation.findFirstOrThrow({
    where: { collectionId: id, email: invitee },
  });
  const mail = await prisma.emailOutbox.findFirstOrThrow({
    where: {
      challengeKey: emailKey(
        emailConfig().secret,
        "challenge",
        `collection-invitation:${invitation.id}`,
      ),
    },
  });
  const link = unseal(mail.payload ?? "", emailConfig().secret).text.match(
    /\/c\/invite#token=[A-Za-z0-9_-]{43}/,
  )?.[0];
  if (!link) throw new Error("Missing invitation link");
  const { page, close } = await freshPage();
  try {
    // Signed out, the link waits through sign-in.
    await page.goto(origin + link);
    await page.waitForURL(`${origin}/sign-in?returnTo=${encodeURIComponent("/c/invite/continue")}`);
    await browserSignIn(page, invitee, "/c/invite/continue");
    await page.waitForURL(`${origin}/c/invite/continue`);
    await page.getByRole("button", { name: "Open the collection", exact: true }).click();
    await page.waitForURL(`${origin}/c/${id}?notice=invite-accepted`);
    await browserExpect(page.locator("h1")).toHaveText(title);
    const person = await prisma.user.findUniqueOrThrow({ where: { email: invitee } });
    expect(
      await prisma.collectionShare.findUnique({
        where: { collectionId_userId: { collectionId: id, userId: person.id } },
      }),
    ).toMatchObject({ role: "viewer" });
    expect(await prisma.collectionInvitation.count({ where: { collectionId: id } })).toBe(0);
  } finally {
    await close();
  }
}, 60000);

// A hub's people: accounts by the API, an invitation's link from the outbox.
const hubPerson = async (name: string, hub = false, plan: "free" | "premium" = "premium") =>
  (hub ? signInHubOwner : signInWithCode)(
    app.getHttpServer(),
    {
      email: `${name.toLowerCase().replace(/\s+/g, "-")}-${crypto.randomUUID()}@example.com`,
      name,
    },
    { plan },
  );
const hubInviteLink = async (hubId: string, email: string) => {
  const invitation = await prisma.hubInvitation.findFirstOrThrow({ where: { hubId, email } });
  const mail = await prisma.emailOutbox.findFirstOrThrow({
    where: {
      challengeKey: emailKey(emailConfig().secret, "challenge", `hub-invitation:${invitation.id}`),
      state: "pending",
    },
  });
  const link = unseal(mail.payload ?? "", emailConfig().secret).text.match(
    /\/invitations\/accept#token=[A-Za-z0-9_-]{43}/,
  )?.[0];
  if (!link) throw new Error("Missing hub invitation link");
  return link;
};
const joinHub = async (
  owner: Awaited<ReturnType<typeof hubPerson>>,
  hubId: string,
  who: Awaited<ReturnType<typeof hubPerson>>,
  role: "manager" | "editor",
) => {
  const email = who.body.user.email as string;
  await request(app.getHttpServer())
    .post(`/api/v1/hubs/${hubId}/invitations`)
    .auth(owner.headers["set-auth-token"], { type: "bearer" })
    .send({ email, role })
    .expect(201);
  const token = (await hubInviteLink(hubId, email)).split("token=")[1];
  await request(app.getHttpServer())
    .post("/api/v1/hubs/invitations/accept")
    .auth(who.headers["set-auth-token"], { type: "bearer" })
    .send({ token })
    .expect(201);
};

it("runs Manage › People by role: the owner invites, re-roles and removes; a manager invites editors; an editor reads and leaves", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const owner = await hubPerson("Amina Hassan", true);
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
    const manager = await hubPerson("Wanjiru Kamau");
    const editor = await hubPerson("Peter Otieno");
    await joinHub(owner, hub.id, manager, "manager");
    await joinHub(owner, hub.id, editor, "editor");

    // The owner: everyone, with role menus and Remove; Invite people offers both roles.
    let { page, close } = await signedPage(js, owner);
    try {
      await ready(page, "/manage/people");
      await browserExpect(page.locator("h1")).toHaveText("People");
      await browserExpect(page.locator(".set-hint").first()).toContainText(
        `3 people work on ${hub.name}.`,
      );
      const rows = page.locator("section[aria-labelledby=hp-h] .mg-row");
      await browserExpect(rows).toHaveCount(3);
      await browserExpect(rows.nth(0)).toContainText("Amina Hassan (you)");
      await browserExpect(rows.nth(0)).toContainText("· Owner");
      await browserExpect(rows.nth(1)).toContainText("Manager since");
      await browserExpect(rows.nth(2)).toContainText("Editor since");
      // The Hub item holds People, open on its page.
      const nav = page.getByRole("navigation", { name: "Manage" });
      await browserExpect(nav.getByRole("link", { name: "People" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      if (js) await review(page, "manage-people-owner");
      await page.getByRole("button", { name: "Invite people" }).click();
      const invite = page.locator("#hp-invite");
      await browserExpect(invite.getByRole("heading", { name: "Invite people" })).toBeVisible();
      await browserExpect(invite.getByRole("radio", { name: /Editor/ })).toBeChecked();
      if (js) {
        // A refusal shows in place.
        await invite.getByLabel("Email").fill(editor.body.user.email);
        await invite.getByRole("button", { name: "Send invitation" }).click();
        await browserExpect(invite.getByRole("alert")).toHaveText("They're already in this hub.");
      }
      const invitee = `invitee-${crypto.randomUUID()}@example.com`;
      await invite.getByLabel("Email").fill(invitee);
      await invite.getByRole("radio", { name: /Manager/ }).check();
      await invite.getByRole("button", { name: "Send invitation" }).click();
      await browserExpect(page.getByText("Invitation sent.")).toBeVisible();
      const pending = page.locator("section[aria-labelledby=hi-h] .mg-row");
      await browserExpect(pending).toHaveCount(1);
      await browserExpect(pending).toContainText(invitee);
      await browserExpect(pending).toContainText("Manager · sent");
      if (js) await review(page, "manage-people-invited");
      // Resend asks first.
      await pending.getByRole("button", { name: "Resend" }).click();
      await browserExpect(
        page.getByRole("heading", { name: `Send ${invitee} a new invitation?` }),
      ).toBeVisible();
      await page
        .locator(".access-pop:popover-open")
        .getByRole("button", { name: "Resend" })
        .click();
      await browserExpect(page.getByText("Sent again.")).toBeVisible();
      await pending.getByRole("button", { name: "Revoke" }).click();
      await page
        .locator(".access-pop:popover-open")
        .getByRole("button", { name: "Revoke" })
        .click();
      await browserExpect(pending).toHaveCount(0);
      // The role menu changes a role at once.
      const editorRow = rows.filter({ hasText: "Peter Otieno" });
      await editorRow.getByLabel("Role for Peter Otieno").selectOption("manager");
      if (!js) await editorRow.getByRole("button", { name: "Save" }).click();
      await browserExpect(page.getByText("Role changed.")).toBeVisible();
      await browserExpect(rows.filter({ hasText: "Peter Otieno" })).toContainText("Manager since");
      await rows
        .filter({ hasText: "Peter Otieno" })
        .getByLabel("Role for Peter Otieno")
        .selectOption("editor");
      if (!js)
        await rows
          .filter({ hasText: "Peter Otieno" })
          .getByRole("button", { name: "Save" })
          .click();
      await browserExpect(rows.filter({ hasText: "Peter Otieno" })).toContainText("Editor since");
      await noOverflow(page);
    } finally {
      await close();
    }

    // A manager: invites editors only, removes editors, and leaves on their own row.
    ({ page, close } = await signedPage(js, manager));
    try {
      await ready(page, "/manage/people");
      const rows = page.locator("section[aria-labelledby=hp-h] .mg-row");
      await browserExpect(
        rows
          .filter({ hasText: "Wanjiru Kamau (you)" })
          .getByRole("button", { name: "Leave this hub" }),
      ).toBeVisible();
      await browserExpect(page.getByLabel("Role for Peter Otieno")).toHaveCount(0);
      await browserExpect(
        page.getByText(`Amina Hassan owns this hub. Only they can add managers or transfer it.`),
      ).toBeVisible();
      await page.getByRole("button", { name: "Invite people" }).click();
      const invite = page.locator("#hp-invite");
      await browserExpect(invite.getByRole("radio")).toHaveCount(0);
      await browserExpect(invite).toContainText("Only the owner adds managers.");
      await invite.getByRole("button", { name: "Close" }).click();
      if (js) await review(page, "manage-people-manager");
      await rows
        .filter({ hasText: "Peter Otieno" })
        .getByRole("button", { name: "Remove" })
        .click();
      const confirm = page.locator(".access-pop:popover-open");
      await browserExpect(
        confirm.getByRole("heading", { name: "Remove Peter Otieno?" }),
      ).toBeVisible();
      await browserExpect(confirm).toContainText(
        "They stop editing this hub's collections at once. What they made stays.",
      );
      await confirm.getByRole("button", { name: "Remove" }).click();
      await browserExpect(rows).toHaveCount(2);
    } finally {
      await close();
    }
    await joinHub(owner, hub.id, editor, "editor");

    // An editor: Collections, People and the Audit log; People is read only, with Leave.
    ({ page, close } = await signedPage(js, editor));
    try {
      await ready(page, "/manage");
      await browserExpect(page).toHaveURL(`${origin}/manage/content`);
      const nav = page.getByRole("navigation", { name: "Manage" });
      await browserExpect(nav.getByRole("link")).toHaveText(["Collections", "People", "Audit log"]);
      await nav.getByRole("link", { name: "People" }).click();
      await browserExpect(page.locator("h1")).toHaveText("People");
      await browserExpect(page.getByRole("button", { name: "Invite people" })).toHaveCount(0);
      await browserExpect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
      if (js) await review(page, "manage-people-editor");
      await page.getByRole("button", { name: "Leave this hub" }).click();
      const confirm = page.locator(".access-pop:popover-open");
      await browserExpect(
        confirm.getByRole("heading", { name: `Leave ${hub.name}?` }),
      ).toBeVisible();
      await browserExpect(confirm).toContainText(
        "You can't undo this yourself: you'd have to be invited again.",
      );
      await confirm.getByRole("button", { name: "Leave" }).click();
      await page.waitForURL(`${origin}/home?notice=hub-left`);
      expect(
        await prisma.hubMember.count({ where: { hubId: hub.id, userId: editor.body.user.id } }),
      ).toBe(0);
    } finally {
      await close();
    }
  }
}, 120000);

it("lets a signed-out invitee of a hub make an account with the invited address and land in the hub", async () => {
  await prisma.requestBudget.deleteMany();
  const owner = await hubPerson("Neema Joseph", true);
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
  const invitee = `hub-invitee-${crypto.randomUUID()}@example.com`;
  await request(app.getHttpServer())
    .post(`/api/v1/hubs/${hub.id}/invitations`)
    .auth(owner.headers["set-auth-token"], { type: "bearer" })
    .send({ email: invitee, role: "editor" })
    .expect(201);
  const link = await hubInviteLink(hub.id, invitee);
  const { page, close } = await freshPage();
  try {
    await page.goto(origin + link);
    await page.waitForURL(
      `${origin}/sign-in?returnTo=${encodeURIComponent("/invitations/accept/continue")}`,
    );
    await browserSignIn(page, invitee, "/invitations/accept/continue");
    await page.waitForURL(`${origin}/invitations/accept/continue`);
    await page.getByRole("button", { name: "Accept invitation", exact: true }).click();
    await page.waitForURL(`${origin}/home?notice=hub-joined`);
    await browserExpect(page.locator(".banner h1")).toHaveText(hub.name);
    const person = await prisma.user.findUniqueOrThrow({ where: { email: invitee } });
    expect(
      await prisma.hubMember.findUnique({
        where: { hubId_userId: { hubId: hub.id, userId: person.id } },
      }),
    ).toMatchObject({ role: "editor" });
    expect(person.currentHubId).toBe(hub.id);
    // The switcher shows the role.
    await page.getByRole("button", { name: /^Your account/ }).click();
    await browserExpect(
      page.getByRole("navigation", { name: "Account navigation" }).locator(".acct-hub"),
    ).toContainText(`${hub.name}Editor`);
    // Used once: the same link now says it's unavailable.
    await page.goto(origin + link);
    await browserExpect(page.locator("h1")).toHaveText("Invitation unavailable");
  } finally {
    await close();
  }
}, 60000);

it("shows hub roles in Manage access, the discussion, the people menu and the switcher", async () => {
  await prisma.requestBudget.deleteMany();
  const owner = await hubPerson("Halima Said", true);
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
  const manager = await hubPerson("Baraka Mushi");
  const editor = await hubPerson("Zawadi Ally");
  await joinHub(owner, hub.id, manager, "manager");
  await joinHub(owner, hub.id, editor, "editor");
  const id = (
    await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(owner.headers["set-auth-token"], { type: "bearer" })
      .send({ title: "Seed library", visibility: "private" })
      .expect(201)
  ).body.data.id as string;
  for (const who of [owner, manager, editor])
    await request(app.getHttpServer())
      .post(`/api/v1/collections/${id}/comments`)
      .auth(who.headers["set-auth-token"], { type: "bearer" })
      .send({ body: `From ${who.body.user.name}` })
      .expect(201);
  for (const js of [true, false]) {
    const { page, close } = await signedPage(js, manager);
    try {
      await ready(page, `/c/${id}`);
      // A manager runs the hub: Manage access, with the hub's people by role, fixed.
      const popup = await openAccess(page, js);
      const rows = popup.locator(".share-people .share-row");
      await browserExpect(rows.nth(0)).toContainText("Halima Said");
      await browserExpect(rows.nth(0).locator(".share-role")).toHaveText("Owner");
      await browserExpect(rows.nth(1)).toContainText("Baraka Mushi (you)");
      await browserExpect(rows.nth(1).locator(".share-role")).toHaveText("Manager");
      await browserExpect(rows.nth(2).locator(".share-role")).toHaveText("Editor");
      if (js)
        await review(page, "manage-access-hub-roles", async () => {
          await page.setViewportSize({ width: 1280, height: 900 });
          await openAccess(page, js);
        });
      await page.keyboard.press("Escape");
      // The people menu: everyone who can edit it, by role; the owner's name links to her hub.
      await page.locator("header .people").click();
      const menu = page.locator("#reader-people");
      await browserExpect(menu.locator("li")).toHaveText([
        /Halima Said|Owner/,
        /Manager/,
        /Editor/,
      ]);
      await browserExpect(menu.locator("li").first().locator("a")).toHaveAttribute(
        "href",
        `/h/${hub.id}`,
      );
      await browserExpect(menu.locator("li").nth(1)).toContainText("Manager");
      await browserExpect(menu.locator("li").nth(2)).toContainText("Editor");
      if (js)
        await review(page, "people-menu-roles", async () => {
          await page.setViewportSize({ width: 1280, height: 900 });
          await page.locator("header .people").click();
        });
      await page.keyboard.press("Escape");
      // The discussion's badges.
      const badges = page.locator("#discussion .who-role");
      await browserExpect(badges).toHaveText(["Editor", "Manager", "Owner"]);
      // The switcher's role.
      await page.getByRole("button", { name: /^Your account/ }).click();
      await browserExpect(
        page.getByRole("navigation", { name: "Account navigation" }).locator(".acct-hub"),
      ).toContainText(`${hub.name}Manager`);
    } finally {
      await close();
    }
  }
}, 90000);

it("runs Manage › Access, Comments and the Audit log across the hub, with and without JavaScript", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const owner = await hubPerson("Neema Juma", true);
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
    const manager = await hubPerson("Juma Otieno");
    const editor = await hubPerson("Achieng Odhiambo");
    const reader = await hubPerson("Peter Mwangi");
    await joinHub(owner, hub.id, manager, "manager");
    await joinHub(owner, hub.id, editor, "editor");
    const token = (who: typeof owner) => who.headers["set-auth-token"] as string;
    const username = async (who: typeof owner) =>
      (await prisma.user.findUniqueOrThrow({ where: { id: who.body.user.id } })).username;
    const create = async (title: string, visibility: string) =>
      (
        await request(app.getHttpServer())
          .post("/api/v1/collections")
          .auth(token(owner), { type: "bearer" })
          .send({ title, visibility })
          .expect(201)
      ).body.data.id as string;
    const seeds = await create("Seed library", "private");
    const compost = await create("Compost notes", "link");
    await request(app.getHttpServer())
      .post(`/api/v1/collections/${seeds}/shares`)
      .auth(token(owner), { type: "bearer" })
      .send({ emails: [reader.body.user.email], role: "viewer" })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/collections/${seeds}/comments`)
      .auth(token(reader), { type: "bearer" })
      .send({ body: "Which beans first?" })
      .expect(201);
    // The editor's change shows in the log of those who run the hub.
    await request(app.getHttpServer())
      .patch(`/api/v1/collections/${seeds}`)
      .auth(token(editor), { type: "bearer" })
      .send({ description: "What to sow first", version: 1 })
      .expect(200);

    let { page, close } = await signedPage(js, manager);
    try {
      // Overview's waiting question opens Comments on Waiting; All comments opens them all.
      await ready(page, "/manage");
      await browserExpect(page.getByRole("link", { name: "All comments" })).toHaveAttribute(
        "href",
        "/manage/comments",
      );
      await page.getByRole("link", { name: "1 question is waiting for an answer" }).click();
      await browserExpect(page).toHaveURL(`${origin}/manage/comments?state=waiting`);
      await browserExpect(page.locator("h1")).toHaveText("Comments");
      const segments = page.getByRole("navigation", { name: "Show" }).getByRole("link");
      await browserExpect(segments).toHaveText(["All 1", "Waiting 1", "Answered 0", "Hidden 0"]);
      await browserExpect(segments.nth(1)).toHaveAttribute("aria-current", "page");
      const row = page.locator("section[aria-label=Discussions] .mg-row");
      await browserExpect(row).toHaveCount(1);
      await browserExpect(row).toContainText("Which beans first?");
      await browserExpect(row).toContainText("Seed library");
      await browserExpect(row.locator(".mg-pill")).toHaveText("Waiting");
      await browserExpect(row.locator("a.mg-cm-t")).toHaveAttribute(
        "href",
        new RegExp(`^/c/${seeds}#comment-`),
      );
      if (js) await review(page, "manage-comments");
      await row.getByRole("button", { name: "Hide" }).click();
      await browserExpect(page.getByText("Hidden from readers")).toBeVisible();
      await browserExpect(segments).toHaveText(["All 1", "Waiting 0", "Answered 0", "Hidden 1"]);
      await segments.nth(3).click();
      await browserExpect(row.locator(".mg-pill")).toHaveText("Hidden");
      await row.getByRole("button", { name: "Show" }).click();
      await browserExpect(page.getByText("Shown to readers")).toBeVisible();
      await browserExpect(segments).toHaveText(["All 1", "Waiting 1", "Answered 0", "Hidden 0"]);
      await page.getByLabel("Collection", { exact: true }).selectOption(compost);
      if (!js) await page.getByRole("button", { name: "Show", exact: true }).click();
      await browserExpect(page).toHaveURL(new RegExp(`collection=${compost}`));
      await browserExpect(page.getByText("Nothing matches.")).toBeVisible();

      // Manage › Collections' Access opens Access filtered to the collection.
      await ready(page, "/manage/content");
      await page
        .locator(".mg-row")
        .filter({ hasText: "Seed library" })
        .getByRole("link", { name: "Access" })
        .click();
      await browserExpect(page).toHaveURL(`${origin}/manage/access/${seeds}`);
      await browserExpect(page.locator("h1")).toHaveText("Access: Seed library");
      const people = page.locator("section[aria-labelledby=pp-h] .mg-person");
      await browserExpect(people).toHaveCount(3);
      await browserExpect(people.nth(0)).toContainText("Peter Mwangi");
      await browserExpect(people.nth(1)).toContainText("Manager of this hub");
      await browserExpect(people.nth(1).locator(".share-role")).toHaveText("Manager");
      await browserExpect(people.nth(2).locator(".share-role")).toHaveText("Editor");
      await browserExpect(people.filter({ hasText: "Neema Juma" })).toHaveCount(0);
      await browserExpect(page.getByText("This collection isn't shared by link.")).toBeVisible();
      const grant = people.nth(0).getByLabel("Access to Seed library for Peter Mwangi");
      await grant.selectOption("contributor");
      if (!js) await people.nth(0).getByRole("button", { name: "Save" }).click();
      await browserExpect(
        page.getByText(js ? "Contributor on Seed library" : "Access changed."),
      ).toBeVisible();
      await browserExpect(grant).toHaveValue("contributor");
      if (js) {
        // Remove asks first.
        await grant.selectOption("remove");
        const confirm = page.locator(".access-pop:popover-open");
        await browserExpect(
          confirm.getByRole("heading", { name: "Remove Peter Mwangi from “Seed library”?" }),
        ).toBeVisible();
        await confirm.getByRole("button", { name: "Cancel" }).click();
        await browserExpect(grant).toHaveValue("contributor");
      }
      // Everyone across the hub: both collections, Shared by link with Compost notes.
      await page.getByRole("link", { name: "Everyone with access across your hub" }).click();
      await browserExpect(page).toHaveURL(`${origin}/manage/access`);
      await browserExpect(page.locator("h1")).toHaveText("Access");
      await browserExpect(people.nth(1).locator(".mg-grants li")).toHaveCount(2);
      const links = page.locator("section[aria-labelledby=ln-h] .mg-row");
      await browserExpect(links).toHaveCount(1);
      await browserExpect(links).toContainText("Compost notes");
      await browserExpect(links).toContainText(`/c/${compost}?k=`);
      if (js) {
        await page.getByLabel("Find a person").fill("achieng");
        await browserExpect(people).toHaveCount(1);
        await browserExpect(people).toContainText("Achieng Odhiambo");
        await review(page, "manage-access", async () => {
          await page.getByLabel("Find a person").fill("");
        });
        await page.getByLabel("Find a person").fill("");
      } else await browserExpect(page.getByLabel("Find a person")).toHaveCount(0);
      const before = await links.locator("small").textContent();
      await links.getByRole("button", { name: "Reset link" }).click();
      await browserExpect(
        page.getByText("New link made. The old link no longer works."),
      ).toBeVisible();
      await browserExpect(links.locator("small")).not.toHaveText(before ?? "");
      // The collection select moves between the whole hub and one collection.
      await page.getByLabel("Collection", { exact: true }).selectOption(compost);
      if (!js) await page.getByRole("button", { name: "Show", exact: true }).click();
      await browserExpect(page).toHaveURL(`${origin}/manage/access/${compost}`);
      await browserExpect(page.locator("h1")).toHaveText("Access: Compost notes");
      await links.getByRole("button", { name: "Turn off" }).click();
      await browserExpect(page.getByText("This collection isn't shared by link.")).toBeVisible();
      expect(
        (await prisma.collection.findUniqueOrThrow({ where: { id: compost } })).visibility,
      ).toBe("private");
      await noOverflow(page);

      // Manage access's popup links to the collection's Access.
      await ready(page, `/c/${seeds}`);
      const popup = await openAccess(page, js);
      await browserExpect(
        popup.getByRole("link", { name: "Everyone with access across your hub" }),
      ).toHaveAttribute("href", `/manage/access/${seeds}`);
      await page.keyboard.press("Escape");

      // The Audit log: the editor's change, opened in place.
      await ready(page, "/manage/audit");
      await browserExpect(page.locator("h1")).toHaveText("Audit log");
      const event = page
        .locator(".au-row")
        .filter({ hasText: "changed a collection's details" })
        .first();
      await browserExpect(event).toContainText(await username(editor));
      await browserExpect(event.getByRole("link", { name: "Seed library" })).toBeVisible();
      await event.locator("summary .au-ic").click();
      await browserExpect(event.locator(".au-exp")).toContainText("collection.updated");
      await browserExpect(event.locator(".au-exp")).toContainText("Editor");
      if (js)
        await review(page, "manage-audit", async () => {
          await page
            .locator(".au-row")
            .filter({ hasText: "changed a collection's details" })
            .first()
            .locator("summary .au-ic")
            .click();
        });
      await page.getByLabel("Kind", { exact: true }).selectOption("access");
      if (!js) await page.getByRole("button", { name: "Apply", exact: true }).click();
      await browserExpect(page).toHaveURL(/kind=access/);
      await browserExpect(page.locator(".au-row").first()).toContainText("access");
      await browserExpect(
        page.locator(".au-row").filter({ hasText: "changed a collection's details" }),
      ).toHaveCount(0);
      await page.getByLabel("When", { exact: true }).selectOption("7");
      if (!js) await page.getByRole("button", { name: "Apply", exact: true }).click();
      await browserExpect(page).toHaveURL(/range=7/);
      await browserExpect(page.locator(".au-day h2").first()).toHaveText("Today");
      await noOverflow(page);
    } finally {
      await close();
    }

    // An editor: neither Comments nor Access, and only their own events in the log.
    ({ page, close } = await signedPage(js, editor));
    try {
      for (const path of ["/manage/comments", "/manage/access", `/manage/access/${seeds}`]) {
        await ready(page, path);
        await browserExpect(
          page.getByText("This page isn't part of your role here."),
        ).toBeVisible();
      }
      await ready(page, "/manage/audit");
      await browserExpect(
        page.locator(".au-row").filter({ hasText: "changed a collection's details" }),
      ).toHaveCount(1);
      await browserExpect(
        page.locator(".au-row b").filter({ hasText: await username(owner) }),
      ).toHaveCount(0);
    } finally {
      await close();
    }
  }
}, 120000);

it("marks someone inactive in People for those who run the hub, and says why a role didn't change", async () => {
  await prisma.requestBudget.deleteMany();
  const owner = await hubPerson("Amina Hassan", true);
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
  const manager = await hubPerson("Wanjiru Kamau");
  const inactive = await hubPerson("Juma Mwangi");
  const editor = await hubPerson("Peter Otieno");
  await joinHub(owner, hub.id, manager, "manager");
  await joinHub(owner, hub.id, inactive, "manager");
  await joinHub(owner, hub.id, editor, "editor");
  await prisma.hubMember.updateMany({
    where: { hubId: hub.id },
    data: { since: new Date(Date.now() - 8 * 86_400_000) },
  });
  await prisma.user.update({
    where: { id: inactive.body.user.id },
    data: { accountState: "suspended" },
  });
  const rows = (page: Page) => page.locator("section[aria-labelledby=hp-h] .mg-row");
  for (const js of [true, false]) {
    const { page, close } = await signedPage(js, owner);
    try {
      await ready(page, "/manage/people");
      await browserExpect(page.locator(".set-hint").first()).toContainText(
        `3 people work on ${hub.name}.`,
      );
      await browserExpect(rows(page).filter({ hasText: "· Inactive" })).toHaveCount(1);
      const row = rows(page).filter({ hasText: "Juma Mwangi" });
      await browserExpect(row).toContainText("· Inactive");
      await browserExpect(page.locator("main")).not.toContainText(/suspended/i);
      await noOverflow(page);
      // They can't be handed the hub.
      await page
        .locator("section[aria-labelledby=ho-h]")
        .getByRole("button", { name: "Transfer" })
        .click();
      const popup = page.locator(".access-pop:popover-open");
      await browserExpect(popup.getByRole("radio")).toHaveCount(1);
      await browserExpect(popup).toContainText("Wanjiru Kamau");
      await popup.getByRole("button", { name: "Cancel" }).click();
      if (js) {
        // Removed in another tab meanwhile: the menu says so and goes back.
        const gone = await prisma.hubMember.delete({
          where: { hubId_userId: { hubId: hub.id, userId: editor.body.user.id } },
        });
        const peter = rows(page).filter({ hasText: "Peter Otieno" });
        await peter.getByRole("combobox").selectOption("manager");
        await browserExpect(peter.getByRole("alert")).toHaveText(
          "They're no longer in this hub. Reload the page.",
        );
        await browserExpect(peter.getByRole("combobox")).toHaveValue("editor");
        await noOverflow(page);
        await prisma.hubMember.create({ data: gone });
      } else {
        await row.getByRole("button", { name: "Remove" }).click();
        await page
          .locator(".access-pop:popover-open")
          .getByRole("button", { name: "Remove" })
          .click();
        await browserExpect(page.getByText("Removed. What they added stays.")).toBeVisible();
        await browserExpect(rows(page).filter({ hasText: "Juma Mwangi" })).toHaveCount(0);
      }
    } finally {
      await close();
    }
  }
}, 120000);

// Hide, delete and transfer: the owner's, from Manage › Hub › Profile and People,
// the hub's page and the last collection's Delete; Settings refuses to let a shared hub's owner go.
const newCollection = async (
  who: Awaited<ReturnType<typeof hubPerson>>,
  title: string,
  visibility = "public",
) =>
  (
    await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(who.headers["set-auth-token"], { type: "bearer" })
      .send({ title, visibility })
      .expect(201)
  ).body.data.id as string;

it("hides and shows a hub, deletes it and restores it, from Profile and its page, with and without JavaScript", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const owner = await hubPerson("Amina Hassan", true);
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
    await newCollection(owner, "Seed saving");
    await newCollection(owner, "Compost", "private");
    const manager = await hubPerson("Wanjiru Kamau");
    await joinHub(owner, hub.id, manager, "manager");
    const visitor = await freshPage(js);
    let { page, close } = await signedPage(js, owner);
    try {
      await ready(page, "/manage/hub");
      const hide = page.locator(".set-card").filter({ hasText: "Hide hub" });
      await browserExpect(hide).toContainText(
        `Takes ${hub.name} and its collections out of sight for everyone but its owner, managers and editors`,
      );
      if (js) await review(page, "hub-profile-owner");
      await hide.getByRole("button", { name: "Hide hub" }).click();
      const popup = page.locator(".access-pop:popover-open");
      await browserExpect(popup.getByRole("heading", { name: `Hide ${hub.name}?` })).toBeVisible();
      if (js) await browserExpect(popup.getByRole("button", { name: "Hide hub" })).toBeFocused();
      if (js) await review(page, "hub-hide-popup", () => hide.getByRole("button").click());
      await page
        .locator(".access-pop:popover-open")
        .getByRole("button", { name: "Hide hub" })
        .click();
      await browserExpect(page.getByText("Hidden. Only its people can open it")).toBeVisible();
      const hidden = page.locator(".set-card").filter({ hasText: "Show hub" });
      await browserExpect(hidden).toContainText(
        `Only its people can open ${hub.name} and its collections. Show it again whenever you like.`,
      );
      // Visitors find it Not available; its people see it with its state.
      await ready(visitor.page, `/h/${hub.id}`);
      await browserExpect(visitor.page.locator("h1")).toHaveText("Not available");
      await browserExpect(
        visitor.page.locator(".feedback").getByRole("link", { name: "Sign in" }),
      ).toBeVisible();
      await ready(page, `/h/${hub.id}`);
      const note = page.locator(".held-note");
      await browserExpect(note).toContainText(
        "Hidden. Only its people can open it and its collections.",
      );
      if (js) await review(page, "hub-page-hidden");
      await note.getByRole("button", { name: "Show it again" }).click();
      await browserExpect(page.getByText("Visible again.")).toBeVisible();
      await browserExpect(page.locator(".held-note")).toHaveCount(0);
      await ready(visitor.page, `/h/${hub.id}`);
      await browserExpect(visitor.page.locator("h1")).toHaveText(hub.name);

      // Delete hub: the handle typed exactly.
      await ready(page, "/manage/hub");
      const remove = page.locator(".set-card").filter({ hasText: "Delete hub" });
      await browserExpect(remove).toContainText(
        `Deletes ${hub.name} with its 2 collections, after 30 days; you can restore it until then.`,
      );
      await remove.getByRole("button", { name: "Delete hub" }).click();
      const confirm = page.locator(".access-pop:popover-open");
      await browserExpect(
        confirm.getByRole("heading", { name: `Delete ${hub.name}?` }),
      ).toBeVisible();
      const handle = confirm.getByLabel(`Type its handle, @${hub.handle}, to confirm`);
      if (js) await browserExpect(handle).toBeFocused();
      await handle.fill(`${hub.handle}-not`);
      await confirm.getByRole("button", { name: "Delete hub" }).click();
      const reopen = () =>
        page
          .locator(".set-card")
          .filter({ hasText: "Delete hub" })
          .getByRole("button", { name: "Delete hub" })
          .click();
      if (js) {
        await browserExpect(confirm.getByRole("alert")).toHaveText(`Type @${hub.handle} exactly.`);
        await review(page, "hub-delete-popup", reopen);
        await page.reload();
      } else {
        await browserExpect(page.getByText("Type the hub's handle exactly")).toBeVisible();
      }
      await reopen();
      await page
        .locator(".access-pop:popover-open")
        .getByLabel(/Type its handle/)
        .fill(`@${hub.handle}`);
      await page
        .locator(".access-pop:popover-open")
        .getByRole("button", { name: "Delete hub" })
        .click();
      // It answers on the hub's own page; Profile says the same.
      await page.waitForURL(`${origin}/h/${hub.id}?notice=hub-deleted`);
      await browserExpect(page.getByText("Deleted. It goes after 30 days")).toBeVisible();
      await browserExpect(page.locator(".held-note")).toContainText("Deleted on");
      await ready(page, "/manage/hub");
      const restore = page.locator(".set-card").filter({ hasText: "Restore hub" });
      await browserExpect(restore).toContainText("Deleted on");
      await browserExpect(restore).toContainText(
        `${hub.name} and its 2 collections are out of sight for everyone else until then.`,
      );
      if (js) await review(page, "hub-profile-deleted");
      expect(
        (await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).deletedAt,
      ).not.toBeNull();
      await noOverflow(page);
      // On its page, only the owner sees it, with Restore it.
      await ready(page, `/h/${hub.id}`);
      await browserExpect(page.locator(".held-note")).toContainText(
        "Nobody else can open it or its collections.",
      );
      if (js) await review(page, "hub-page-deleted");
      await page.locator(".held-note").getByRole("button", { name: "Restore it" }).click();
      await browserExpect(page.getByText("Restored. It's back as it was.")).toBeVisible();
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).deletedAt).toBeNull();
    } finally {
      await close();
      await visitor.close();
    }
    // A manager sees no Hide or Delete.
    ({ page, close } = await signedPage(js, manager));
    try {
      await ready(page, "/manage/hub");
      await browserExpect(page.getByRole("button", { name: "Hide hub" })).toHaveCount(0);
      await browserExpect(page.getByRole("button", { name: "Delete hub" })).toHaveCount(0);
    } finally {
      await close();
    }
  }
}, 120000);

it("moves on to another live hub once the current one is deleted, and comes back to restore it", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const owner = await hubPerson("Amina Hassan", true);
    const gone = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
    await newCollection(owner, "Seed saving");
    const live = await prisma.hub.create({
      data: {
        ownerUserId: owner.body.user.id,
        handle: `live-${crypto.randomUUID().slice(0, 8)}`,
        name: "Garden club",
      },
    });
    const { page, close } = await signedPage(js, owner);
    try {
      await ready(page, "/manage/hub");
      await page
        .locator(".set-card")
        .filter({ hasText: "Delete hub" })
        .getByRole("button", { name: "Delete hub" })
        .click();
      const confirm = page.locator(".access-pop:popover-open");
      await confirm.getByLabel(/Type its handle/).fill(`@${gone.handle}`);
      await confirm.getByRole("button", { name: "Delete hub" }).click();
      await page.waitForURL(`${origin}/h/${gone.id}?notice=hub-deleted`);
      await browserExpect(
        page.locator(".held-note").getByRole("button", { name: "Restore it" }),
      ).toBeVisible();
      // Your home is the live hub's, and a new collection goes there.
      await ready(page, "/home");
      await browserExpect(page.locator(".banner h1")).toHaveText("Garden club");
      const made = await newCollection(owner, "Made after");
      expect((await prisma.collection.findUniqueOrThrow({ where: { id: made } })).hubId).toBe(
        live.id,
      );
      // The switcher still lists the deleted one, which opens to be restored.
      await page.getByRole("button", { name: /^Your account/ }).click();
      await page
        .getByRole("navigation", { name: "Account navigation" })
        .locator(".acct-hub")
        .filter({ hasText: gone.name })
        .click();
      await page.waitForURL(`${origin}/home`);
      await browserExpect(page.locator(".held-note")).toContainText("Deleted on");
      await ready(page, "/manage/hub");
      await page.getByRole("button", { name: "Restore hub" }).click();
      await browserExpect(page.getByText("Restored. It's back as it was.")).toBeVisible();
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: gone.id } })).deletedAt).toBeNull();
    } finally {
      await close();
    }
  }
}, 120000);

it("says why Show hub and Restore hub didn't work", async () => {
  await prisma.requestBudget.deleteMany();
  const owner = await hubPerson("Amina Hassan", true);
  const other = await hubPerson("Neema Joseph");
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
  await newCollection(owner, "Seed saving");
  const ownedBy = (who: typeof owner) =>
    prisma.hub.update({ where: { id: hub.id }, data: { ownerUserId: who.body.user.id } });
  const { page, close } = await signedPage(true, owner);
  try {
    for (const [verb, state] of [
      ["Show hub", { hiddenAt: new Date() }],
      ["Restore hub", { deletedAt: new Date(), deleteAfter: new Date(Date.now() + 86_400_000) }],
    ] as const) {
      await prisma.hub.update({ where: { id: hub.id }, data: state });
      await ready(page, "/manage/hub");
      // Handed over in another tab meanwhile.
      await ownedBy(other);
      const card = page.locator(".set-card").filter({ hasText: verb });
      await card.getByRole("button", { name: verb }).click();
      await browserExpect(card.getByRole("alert")).toHaveText("Only the hub's owner can do that.");
      await ownedBy(owner);
    }
  } finally {
    await close();
  }
}, 60000);

it("deletes a hub's last collection only with the hub, by its owner (Delete both)", async () => {
  await prisma.requestBudget.deleteMany();
  const owner = await hubPerson("Neema Joseph", true);
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
  const editor = await hubPerson("Peter Otieno");
  await joinHub(owner, hub.id, editor, "editor");
  const id = await newCollection(editor, "The only one");
  const strip = (page: Page) =>
    page
      .locator(".reader-strip .tb-actions")
      .getByRole("button", { name: "Delete collection", exact: true });
  // The editor made it, but a hub can't be empty: only its owner deletes it, with the hub.
  let { page, close } = await signedPage(true, editor);
  try {
    await ready(page, `/c/${id}?mode=editing`);
    await strip(page).click();
    const told = page.getByRole("dialog", {
      name: `“The only one” is ${hub.name}'s last collection`,
    });
    await browserExpect(told.locator(".act-t")).toHaveText(
      "A hub can't be empty, so it goes only with the hub, and only its owner, Neema Joseph, deletes a hub.",
    );
    await told.getByRole("button", { name: "OK" }).click();
    await browserExpect(told).toBeHidden();
  } finally {
    await close();
  }
  ({ page, close } = await signedPage(true, owner));
  try {
    await ready(page, `/c/${id}?mode=editing`);
    await strip(page).click();
    const both = page.getByRole("dialog", { name: `Delete “The only one” and ${hub.name}?` });
    await browserExpect(both.locator(".act-t")).toContainText(
      "It's the hub's last collection, and a hub can't be empty, so the hub goes with it: its page and its handle.",
    );
    await browserExpect(both.getByRole("button", { name: "Delete both" })).toBeFocused();
    await review(page, "delete-both", () => strip(page).click());
    await page
      .getByRole("dialog", { name: /^Delete “The only one” and/ })
      .getByRole("button", { name: "Delete both" })
      .click();
    await page.waitForURL(`${origin}/h/${hub.id}?notice=hub-and-collection-deleted`);
    await browserExpect(page.locator(".held-note")).toContainText("Deleted on");
    expect(
      (await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).deletedAt,
    ).not.toBeNull();
    expect(await prisma.collection.findUnique({ where: { id } })).not.toBeNull();
    await page.locator(".held-note").getByRole("button", { name: "Restore it" }).click();
    await browserExpect(page.getByText("Restored. It's back as it was.")).toBeVisible();
  } finally {
    await close();
  }
}, 60000);

it("transfers a hub to a manager of 7 days, who accepts from the email, with and without JavaScript", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const owner = await hubPerson("Amina Hassan", true);
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
    await newCollection(owner, "Private notes", "private");
    const juma = await hubPerson("Juma Mwangi", false, "free");
    const newer = await hubPerson("Neema Otieno");
    await joinHub(owner, hub.id, juma, "manager");
    await joinHub(owner, hub.id, newer, "manager");
    await prisma.hubMember.update({
      where: { hubId_userId: { hubId: hub.id, userId: juma.body.user.id } },
      data: { since: new Date(Date.now() - 8 * 86_400_000) },
    });
    let { page, close } = await signedPage(js, owner);
    try {
      await ready(page, "/manage/people");
      const ownership = page.locator("section[aria-labelledby=ho-h]");
      await browserExpect(ownership).toContainText("Transfer this hub");
      await ownership.getByRole("button", { name: "Transfer" }).click();
      const popup = page.locator(".access-pop:popover-open");
      await browserExpect(
        popup.getByRole("heading", { name: `Who should own ${hub.name}?` }),
      ).toBeVisible();
      await browserExpect(popup).toContainText(
        "if the new owner is on the free plan, this hub's private collections become read-only",
      );
      // Only managers of at least 7 days can be chosen.
      await browserExpect(popup.getByRole("radio")).toHaveCount(1);
      if (js) {
        await popup.getByRole("button", { name: "Send transfer" }).click();
        await browserExpect(popup.getByRole("alert")).toHaveText("Choose who should own it.");
        await review(page, "hub-transfer-popup", () =>
          ownership.getByRole("button", { name: "Transfer" }).click(),
        );
      }
      await popup.getByRole("radio", { name: /Juma Mwangi/ }).check();
      await popup.getByRole("button", { name: "Send transfer" }).click();
      await browserExpect(page.getByText("Transfer sent.")).toBeVisible();
      await browserExpect(ownership).toContainText("Waiting for Juma Mwangi to accept");
      if (js) await review(page, "hub-transfer-waiting");
      await ready(page, "/manage");
      await browserExpect(
        page.getByRole("link", {
          name: "Your transfer to Juma Mwangi is waiting for them to accept",
        }),
      ).toBeVisible();
    } finally {
      await close();
    }
    // The manager accepts from the email's link, signed out at first.
    const mail = await prisma.emailOutbox.findFirstOrThrow({
      where: {
        challengeKey: emailKey(emailConfig().secret, "challenge", `hub-transfer:${hub.id}`),
        state: "pending",
      },
    });
    const link = unseal(mail.payload ?? "", emailConfig().secret).text.match(
      /\/invitations\/accept#token=[A-Za-z0-9_-]{43}/,
    )?.[0];
    if (!link) throw new Error("Missing transfer link");
    // With a script, signed out: the link waits through sign-in, then one button accepts it.
    // Without one, signed in: the link is pasted on the accept page and accepted at once.
    ({ page, close } = js ? await freshPage(true) : await signedPage(false, juma));
    try {
      if (js) {
        await page.goto(origin + link);
        await page.waitForURL(
          `${origin}/sign-in?returnTo=${encodeURIComponent("/invitations/accept/continue")}`,
        );
        await browserSignIn(page, juma.body.user.email, "/invitations/accept/continue");
        await page.waitForURL(`${origin}/invitations/accept/continue`);
        await browserExpect(page.locator("h1")).toHaveText("Own a hub");
        await page.getByRole("button", { name: "Accept ownership", exact: true }).click();
      } else {
        await ready(page, "/invitations/accept");
        await page.getByLabel("Invitation link").fill(origin + link);
        await page.getByRole("button", { name: "Review invitation" }).click();
      }
      await page.waitForURL(`${origin}/manage/people?notice=transfer-accepted`);
      await browserExpect(page.getByText("You own this hub now.")).toBeVisible();
      const rows = page.locator("section[aria-labelledby=hp-h] .mg-row");
      await browserExpect(rows.nth(0)).toContainText("Juma Mwangi (you)");
      await browserExpect(rows.filter({ hasText: "Amina Hassan" })).toContainText("Manager since");
    } finally {
      await close();
    }
    expect((await prisma.hub.findUniqueOrThrow({ where: { id: hub.id } })).ownerUserId).toBe(
      juma.body.user.id,
    );
  }
}, 120000);

it("asks a hub's owner to hand it over or delete it before leaving, in Settings", async () => {
  await prisma.requestBudget.deleteMany();
  const owner = await hubPerson("Amina Hassan", true);
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: owner.body.user.id } });
  await newCollection(owner, "Kept");
  const manager = await hubPerson("Wanjiru Kamau");
  await joinHub(owner, hub.id, manager, "manager");
  for (const js of [true, false]) {
    const { page, close } = await signedPage(js, owner);
    try {
      await ready(page, "/account");
      const hubs = page
        .locator(".account-field-group")
        .filter({ has: page.getByRole("heading", { name: "Hubs you own" }) });
      await browserExpect(hubs).toContainText(
        "Hand each to a manager, or delete it, before you leave.",
      );
      await browserExpect(hubs).toContainText(hub.name);
      await browserExpect(page.getByRole("button", { name: "Delete account" })).toBeDisabled();
      await browserExpect(page.getByRole("button", { name: "Deactivate account" })).toBeDisabled();
      await browserExpect(
        page.getByText("First hand over or delete the hubs you own.").first(),
      ).toBeVisible();
      if (js) await review(page, "settings-hand-over");
      // Asked anyway (an old link), the page says why and sends no code.
      await ready(page, "/account?action=delete");
      await browserExpect(page.getByRole("button", { name: "Send confirmation code" })).toHaveCount(
        0,
      );
      await hubs.getByRole("button", { name: "Hand over" }).click();
      await page.waitForURL(`${origin}/manage/people`);
      await browserExpect(page.locator("section[aria-labelledby=ho-h]")).toContainText(
        "Transfer this hub",
      );
    } finally {
      await close();
    }
  }
  expect(
    (await prisma.user.findUniqueOrThrow({ where: { id: owner.body.user.id } })).accountState,
  ).toBe("active");
}, 60000);

it("shows handle cooldown and retirement rules and recovers accounts through native forms", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `self-service-browser-${crypto.randomUUID()}@example.com`;
    const { page, close } = await freshPage(js);
    try {
      await browserOwnerSettings(page, email);
      const first = await prisma.hub.findFirstOrThrow({ where: { owner: { email } } });
      // The handle is the hub's, in Manage › Hub › Profile.
      await ready(page, "/manage/hub");
      const chosen = `evolving-${crypto.randomUUID().slice(0, 8)}`;
      const handleField = page.getByLabel("Handle", { exact: true });
      const handleHint = page.locator('[data-field="handle"] .set-hint');
      await handleField.fill(chosen);
      if (js)
        await browserExpect(handleHint).toHaveText(
          "Available. After you change it, the next change waits 30 days.",
        );
      if (js)
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: `/tmp/handle-edit-${width}.png`, fullPage: true });
        }
      await page.getByRole("button", { name: "Change handle", exact: true }).click();
      await browserExpect(handleField).toHaveAttribute("readonly", "");
      await browserExpect(handleField).toHaveValue(chosen);
      await browserExpect(
        page.getByRole("button", { name: "Change handle", exact: true }),
      ).toHaveCount(0);
      await browserExpect(handleHint).toContainText("You can change it again on");
      await prisma.hub.update({
        where: { id: first.id },
        data: { handleChangedAt: new Date(Date.now() - 31 * 86400000) },
      });
      await ready(page, "/manage/hub");
      await browserExpect(handleField).not.toHaveAttribute("readonly", "");
      // A handle the hub had before is retired, never reused.
      if (js) {
        await handleField.fill(first.handle);
        await browserExpect(page.locator('[data-field="handle"] .set-err')).toHaveText(
          "That handle was used before. Old handles are retired, never reused.",
        );
        await browserExpect(
          page.getByRole("button", { name: "Change handle", exact: true }),
        ).toBeDisabled();
      }
      const next = `${chosen}-new`;
      await handleField.fill(next);
      if (js) await browserExpect(handleHint).toContainText("Available.");
      await page.getByRole("button", { name: "Change handle", exact: true }).click();
      await browserExpect(handleField).toHaveAttribute("readonly", "");
      await ready(page, "/manage/hub");
      await browserExpect(handleField).toHaveValue(next);
      await browserExpect(handleField).toHaveAttribute("readonly", "");
      expect((await prisma.hub.findUniqueOrThrow({ where: { id: first.id } })).handle).toBe(next);
      const hubName = page.getByLabel("Name", { exact: true });
      await hubName.fill("A new purpose for this hub");
      if (js) {
        await hubName.blur();
        await browserExpect(page.locator(".set-saved")).toBeVisible();
      } else await page.getByRole("button", { name: "Save", exact: true }).click();
      await ready(page, "/manage/hub");
      await browserExpect(hubName).toHaveValue("A new purpose for this hub");
      await browserExpect(handleField).toHaveValue(next);
      if (js)
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          for (const colorScheme of ["light", "dark"] as const) {
            await page.emulateMedia({ colorScheme });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: `/tmp/handle-edited-${width}-${colorScheme}.png`,
              fullPage: true,
              animations: "disabled",
            });
          }
        }
      await ready(page, "/account?action=deactivate");
      if (js)
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: `/tmp/account-deactivate-${width}.png`, fullPage: true });
        }
      // Sign-in and account confirmation share the issuance gap. Advance only
      // this synthetic account, preserving the real application limiter.
      await prisma.$executeRaw`UPDATE request_budgets SET expires_at = clock_timestamp() WHERE key = ${emailKey(emailConfig().secret, "issue-gap", email)}`;
      await page.getByRole("button", { name: "Send confirmation code" }).click();
      await browserExpect(page.getByLabel("Verification code")).toBeVisible();
      expect(new URL(page.url()).searchParams.get("notice")).not.toBe("limited");
      await page.getByLabel("Verification code").fill("000000");
      await page.getByRole("button", { name: "Confirm: deactivate account" }).click();
      await browserExpect(page.locator("main").getByRole("alert")).toContainText("incorrect");
      await page.getByLabel("Verification code").fill(await capturedCode(email));
      await page.getByRole("button", { name: "Confirm: deactivate account" }).click();
      await browserExpect(page.getByRole("status")).toContainText("deactivated");
      const person = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(person.accountState).toBe("inactive");
      // Advance only this fixture's resend gap.
      await prisma.$executeRaw`UPDATE request_budgets SET expires_at = clock_timestamp() WHERE key = ${emailKey(emailConfig().secret, "issue-gap", email)}`;
      await browserSignIn(page, email, "/home");
      await browserExpect(page.locator("h1")).toHaveText("Reactivate account");
      await browserExpect(
        page.getByRole("button", { name: "Cancel deletion", exact: true }),
      ).toHaveCount(0);
      await page.getByRole("button", { name: "Reactivate account", exact: true }).click();
      await browserExpect(page.getByRole("status")).toContainText("active again");
      expect((await prisma.user.findUniqueOrThrow({ where: { email } })).accountState).toBe(
        "active",
      );
      expect(await prisma.session.count({ where: { userId: person.id } })).toBe(0);
    } finally {
      await close();
    }
  }
}, 60000);

it("rejects an account confirmation replaced by another tab", async () => {
  await prisma.requestBudget.deleteMany();
  const email = `account-tabs-${crypto.randomUUID()}@example.com`;
  const { page, close } = await freshPage();
  try {
    await browserOwnerSettings(page, email);
    await ready(page, "/account?action=deactivate");
    // This test replaces proofs across tabs; the preceding signup may still be
    // inside its issuance gap. Expire only this fixture's cooldown first.
    await prisma.$executeRaw`UPDATE request_budgets SET expires_at = clock_timestamp() WHERE key = ${emailKey(emailConfig().secret, "issue-gap", email)}`;
    await page.getByRole("button", { name: "Send confirmation code" }).click();
    await browserExpect(page.getByLabel("Verification code")).toBeVisible();
    await prisma.$executeRaw`UPDATE request_budgets SET expires_at = clock_timestamp() WHERE key = ${emailKey(emailConfig().secret, "issue-gap", email)}`;
    const otherTab = await page.context().newPage();
    await ready(otherTab, "/account?action=delete");
    await otherTab.getByRole("button", { name: "Send confirmation code" }).click();
    await browserExpect(otherTab.getByLabel("Verification code")).toBeVisible();
    // Even a valid code from the newest email must not change the older form's action.
    await page.getByLabel("Verification code").fill(await capturedCode(email));
    await page.getByRole("button", { name: "Confirm: deactivate account" }).click();
    await browserExpect(page.locator("main").getByRole("alert")).toContainText("expired");
    const account = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(account.accountState).toBe("active");
    expect(account.deletionScheduledFor).toBeNull();
  } finally {
    await close();
  }
}, 30000);

it("shows public Gravatar pictures and links Settings to Help with native fallback", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQS5n2HwAD1AIY4wETJQAAAABJRU5ErkJggg==",
    "base64",
  );
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `gravatar-browser-${crypto.randomUUID()}@example.com`;
    const name = "A reader with a deliberately long public display name";
    const signed = await signInWithCode(app.getHttpServer(), { email, name });
    const id = signed.body.user.id;
    const collection = await request(app.getHttpServer())
      .post("/api/v1/collections")
      .auth(signed.headers["set-auth-token"], { type: "bearer" })
      .send({
        title: "A picture beside a contribution",

        visibility: "public",
      })
      .expect(201);
    gravatarImages.set(email, { body: png, contentType: "image/png" });
    const { page, close } = await freshPage(js);
    const loaded = async (selector: string, width: number) => {
      const picture = page.locator(selector);
      await browserExpect(picture).toHaveAttribute(
        "src",
        `${publicApiOrigin}/api/v1/users/${id}/avatar`,
      );
      await browserExpect
        .poll(() => picture.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBe(width);
    };
    const externalImages: string[] = [];
    page.on("request", (request) => {
      if (
        request.resourceType() === "image" &&
        ![origin, publicApiOrigin].includes(new URL(request.url()).origin)
      )
        externalImages.push(request.url());
    });
    try {
      // The picture shows where the person appears: the collection's people in the bar.
      await ready(page, `/c/${collection.body.data.id}`);
      await loaded(".bar .people .avatar", 1);
      expect(await page.content()).not.toContain(email);
      expect(await page.content()).not.toContain("gravatar.com/avatar/");
      if (js)
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
        }
      await browserSignIn(page, email, "/settings");
      const help = page.getByRole("link", { name: "How do I update my profile picture?" });
      await browserExpect(help).toHaveAttribute("href", "/help/profile-picture");
      await browserExpect(page.locator("main .avatar")).toHaveCount(0);
      await loaded(".me-btn .avatar", 1);
      if (js)
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          for (const colorScheme of ["light", "dark"] as const) {
            await page.emulateMedia({ colorScheme });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.keyboard.press("Tab");
            await help.focus();
            await browserExpect(help).toBeFocused();
            expect(
              await help.evaluate((element) => getComputedStyle(element).outlineStyle),
            ).not.toBe("none");
            // Capture the page from its top after focus scrolls the help link into view.
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.screenshot({
              path: `/tmp/gravatar-settings-${width}-${colorScheme}.png`,
              fullPage: true,
              animations: "disabled",
            });
          }
        }
      await help.click();
      await browserExpect(page).toHaveURL(`${origin}/help/profile-picture`);
      await browserExpect(
        page.getByRole("heading", { name: "How do I change my picture?" }),
      ).toBeVisible();
      await browserExpect(page.locator("main")).toContainText("add and verify the same email");
      await browserExpect(page.locator("main")).toContainText("Without a Gravatar");
      await browserExpect(
        page.getByRole("link", { name: "Gravatar", exact: true }),
      ).toHaveAttribute("href", "https://gravatar.com/");
      if (js)
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          for (const colorScheme of ["light", "dark"] as const) {
            await page.emulateMedia({ colorScheme });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: `/tmp/gravatar-support-${width}-${colorScheme}.png`,
              fullPage: true,
              animations: "disabled",
            });
          }
        }
      gravatarImages.delete(email);
      await ready(page, "/settings");
      await loaded(".me-btn .avatar", 64);
      await browserExpect(page.locator("main .avatar")).toHaveCount(0);
      await browserExpect(help).toBeVisible();
      await page.setViewportSize({ width: 390, height: 900 });
      await page.screenshot({
        path: `/tmp/gravatar-fallback-settings-${js}.png`,
        fullPage: true,
        animations: "disabled",
      });
      // The fallback is a drawn portrait, in the collection's bar too.
      await ready(page, `/c/${collection.body.data.id}`);
      await loaded(".bar .people .avatar", 64);
      expect(externalImages).toEqual([]);
    } finally {
      gravatarImages.delete(email);
      await close();
    }
  }
}, 60000);

async function securityScreens(page: import("@playwright/test").Page, name: string) {
  for (const width of [390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: `/tmp/security-${name}-${width}-${colorScheme}.png`,
        fullPage: true,
      });
    }
  }
}

it("protects passwordless sign-in with passkeys and native authenticator recovery", async () => {
  const { page, close } = await freshPage();
  try {
    const email = `passkey-browser-${crypto.randomUUID()}@example.com`;
    await browserSignIn(page, email, "/settings/security");
    await browserExpect(
      page.getByRole("heading", { name: "Account security", exact: true }),
    ).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    const person = await prisma.user.findUniqueOrThrow({ where: { email } });
    await expectSignIns(prisma, person.id, ["email"]);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    // Force the browser to allow a non-UV response; the server must still reject it.
    await cdp.send("WebAuthn.setResponseOverrideBits", { authenticatorId, isBadUV: true });
    await page.route("**/api/v1/auth/security/passkey/options", async (route) => {
      const response = await fetch(route.request().url(), {
        method: route.request().method(),
        body: route.request().postData(),
        headers: await route.request().allHeaders(),
      });
      const options = await response.json();
      options.authenticatorSelection.userVerification = "discouraged";
      await route.fulfill({
        status: response.status,
        headers: {
          "content-type": "application/json",
          "set-cookie": response.headers.getSetCookie().join("\n"),
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
        },
        body: JSON.stringify(options),
      });
    });
    await page.getByLabel("Passkey name").fill("My test device");
    await page.getByRole("button", { name: "Add a passkey", exact: true }).click();
    await browserExpect(page.locator(".security-passkey [role=alert]")).toContainText(
      "couldn't verify",
    );
    expect(await prisma.passkey.count({ where: { user: { email } } })).toBe(0);
    await page.unroute("**/api/v1/auth/security/passkey/options");
    // The virtual device retained the credential from rejected enrollment.
    // Remove that unregistered credential before testing a successful login.
    await cdp.send("WebAuthn.clearCredentials", { authenticatorId });
    await cdp.send("WebAuthn.setResponseOverrideBits", { authenticatorId, isBadUV: false });
    await page.getByRole("button", { name: "Add a passkey", exact: true }).click();
    await browserExpect(
      page.getByRole("heading", { name: "Save your recovery codes", exact: true }),
    ).toBeVisible();
    const recovery = await page.locator(".security-recovery li code").first().innerText();
    await page.getByRole("link", { name: "I've saved my codes" }).click();
    await browserExpect(page.locator(".security-methods")).toContainText("My test device");
    for (const width of [390, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.waitForTimeout(150);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `/tmp/security-settings-${width}-${colorScheme}.png`,
          fullPage: true,
        });
      }
    }
    await page.evaluate(async () => {
      await fetch("/forms/sign-out", { method: "POST", body: new URLSearchParams() });
    });
    // The email field's autofill offers the saved passkey; choosing it (the
    // virtual authenticator answers like a person picking it) signs in from
    // the first screen, with no email typed and no code sent.
    const mailsBeforeAutofill = await prisma.emailOutbox.count();
    await ready(page, "/sign-in?returnTo=/settings/security");
    await browserExpect(
      page.getByRole("heading", { name: "Account security", exact: true }),
    ).toBeVisible();
    expect(await prisma.emailOutbox.count()).toBe(mailsBeforeAutofill);
    await page.evaluate(async () => {
      await fetch("/forms/sign-out", { method: "POST", body: new URLSearchParams() });
    });
    // The remaining checks use the "Sign in with a passkey" button, so the
    // autofill is switched off for them.
    await page.addInitScript(() => {
      Object.defineProperty(PublicKeyCredential, "isConditionalMediationAvailable", {
        value: async () => false,
      });
    });
    await ready(page, "/sign-in?returnTo=/settings/security");
    const abandonedEmail = `abandoned-google-${crypto.randomUUID()}@example.com`;
    await signInWithCode(app.getHttpServer(), { email: abandonedEmail });
    const abandonedToken = await stageGoogleConnection(
      prisma,
      process.env.BETTER_AUTH_SECRET ?? "",
      {
        email: abandonedEmail,
        subject: crypto.randomUUID(),
      },
    );
    await page.context().addCookies([
      {
        name: googleConnectionCookie(publicApiOrigin),
        value: abandonedToken ?? "",
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    // Passkeys are offered on the first screen: in the email field's autofill
    // and as their own button. The request names no account and lists no
    // credential IDs, so nothing about which emails have accounts is disclosed.
    await browserExpect(page.getByLabel("Email", { exact: true })).toHaveAttribute(
      "autocomplete",
      "username webauthn",
    );
    expect((await page.request.get(`${publicApiOrigin}/api/v1/profile`)).status()).toBe(401);
    const openOptions = page.waitForResponse((response) =>
      response.url().endsWith("/passkey/generate-authenticate-options"),
    );
    const mailsBeforePasskey = await prisma.emailOutbox.count();
    await cdp.send("WebAuthn.setResponseOverrideBits", { authenticatorId, isBadUV: true });
    await page.route("**/api/v1/auth/passkey/generate-authenticate-options", async (route) => {
      const response = await fetch(route.request().url(), {
        method: route.request().method(),
        body: route.request().postData(),
        headers: await route.request().allHeaders(),
      });
      await route.fulfill({
        status: response.status,
        headers: {
          "content-type": "application/json",
          "set-cookie": response.headers.getSetCookie().join("\n"),
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
        },
        body: JSON.stringify({ ...(await response.json()), userVerification: "discouraged" }),
      });
    });
    await page.getByRole("button", { name: usePasskey }).click();
    expect((await (await openOptions).json()).allowCredentials ?? []).toEqual([]);
    await browserExpect(page.locator(".security-passkey [role=alert]")).toContainText(
      "couldn't verify",
    );
    expect((await page.request.get(`${publicApiOrigin}/api/v1/profile`)).status()).toBe(401);
    await page.unroute("**/api/v1/auth/passkey/generate-authenticate-options");
    expect(
      (await page.context().cookies(origin)).some((cookie) =>
        cookie.name.includes("google_connection"),
      ),
    ).toBe(false);
    await cdp.send("WebAuthn.setResponseOverrideBits", { authenticatorId, isBadUV: false });
    await page.route("**/api/v1/auth/passkey/verify-authentication", async (route) => {
      const payload = route.request().postDataJSON();
      const clientData = JSON.parse(
        Buffer.from(payload.response.response.clientDataJSON, "base64url").toString(),
      );
      clientData.origin = "https://foreign.invalid";
      payload.response.response.clientDataJSON = Buffer.from(JSON.stringify(clientData)).toString(
        "base64url",
      );
      await route.continue({ postData: JSON.stringify(payload) });
    });
    await page.getByRole("button", { name: usePasskey }).click();
    await browserExpect(page.locator(".security-passkey [role=alert]")).toContainText(
      "couldn't verify",
    );
    expect((await page.request.get(`${publicApiOrigin}/api/v1/profile`)).status()).toBe(401);
    await page.unroute("**/api/v1/auth/passkey/verify-authentication");
    // Start the independent successful ceremony with a fresh source-budget window.
    await prisma.requestBudget.deleteMany();
    const assertionRequest = page.waitForRequest(
      (request) =>
        request.method() === "POST" && request.url().endsWith("/passkey/verify-authentication"),
    );
    await page.getByRole("button", { name: usePasskey }).click();
    const assertionCall = await assertionRequest;
    const assertion = assertionCall.postDataJSON();
    const assertionResponse = await assertionCall.response();
    expect(assertionResponse?.status()).toBe(200);
    await expectSignIns(prisma, person.id, ["email", "passkey", "passkey"]);
    await browserExpect(
      page.getByRole("heading", { name: "Account security", exact: true }),
    ).toBeVisible();
    expect(
      await prisma.session.count({ where: { user: { email }, authenticationMethod: "passkey" } }),
    ).toBeGreaterThan(0);
    expect(await prisma.emailOutbox.count()).toBe(mailsBeforePasskey);
    await page.evaluate(async () => {
      await fetch("/forms/sign-out", { method: "POST", body: new URLSearchParams() });
    });
    // An existing external-email Google identity can prove this same account
    // with its registered passkey, without an email code or TOTP first.
    const startStatus = await page.evaluate(async () => {
      const response = await fetch("/forms/auth-start", {
        method: "POST",
        body: new URLSearchParams({ returnTo: "/settings/security" }),
      });
      return response.status;
    });
    expect(startStatus).toBe(200);
    const inlineSubject = crypto.randomUUID();
    const inlineToken = await stageGoogleConnection(prisma, process.env.BETTER_AUTH_SECRET ?? "", {
      email,
      subject: inlineSubject,
    });
    await page.context().addCookies([
      {
        name: googleConnectionCookie(publicApiOrigin),
        value: inlineToken ?? "",
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    await ready(page, "/sign-in/google");
    await page.getByRole("button", { name: usePasskey }).click();
    await browserExpect(
      page.getByRole("heading", { name: "Account security", exact: true }),
    ).toBeVisible();
    expect(
      await prisma.account.count({
        where: { providerId: "google", accountId: inlineSubject, user: { email } },
      }),
    ).toBe(1);
    expect(await prisma.emailOutbox.count()).toBe(mailsBeforePasskey);
    await page.evaluate(async () => {
      await fetch("/forms/sign-out", { method: "POST", body: new URLSearchParams() });
    });
    await browserSignIn(page, email, "/settings/security");
    await browserExpect(
      page.getByRole("heading", { name: "Confirm it is you", exact: true }),
    ).toBeVisible();
    // A passkey and no authenticator: it asks for the passkey, never a code.
    await browserExpect(page.getByText("Use your passkey to finish signing in.")).toBeVisible();
    await browserExpect(page.getByRole("button", { name: "Use a passkey" })).toBeVisible();
    await browserExpect(page.locator(".code-boxes")).toHaveCount(0);
    await securityScreens(page, "factor");
    const guarded = await page.request.get(`${publicApiOrigin}/api/v1/profile`);
    expect(guarded.status()).toBe(401);
    await page.getByRole("link", { name: "Use a recovery code", exact: true }).click();
    await page.getByLabel("Recovery code", { exact: true }).fill(recovery);
    await page.getByRole("button", { name: verifyCode }).click();
    await browserExpect(
      page.getByRole("heading", { name: "Account security", exact: true }),
    ).toBeVisible();
    const replay = await page.request.post(
      `${publicApiOrigin}/api/v1/auth/passkey/verify-authentication`,
      {
        data: assertion,
        headers: { origin },
      },
    );
    expect(replay.ok()).toBe(false);
    await expectSignIns(prisma, person.id, ["email", "passkey", "passkey", "passkey", "recovery"]);
    await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  } finally {
    await close();
  }
}, 60000);

it("sets up an authenticator and uses recovery without JavaScript", async () => {
  const { page, close } = await freshPage(false);
  try {
    const email = `totp-browser-${crypto.randomUUID()}@example.com`;
    await browserSignIn(page, email, "/settings/security");
    await page.getByRole("button", { name: "Set up authenticator", exact: true }).click();
    await browserExpect(page.getByAltText("Authenticator setup QR code")).toBeVisible();
    expect(
      await page
        .getByAltText("Authenticator setup QR code")
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    ).toBe(200);
    await securityScreens(page, "setup");
    await page.getByText("Enter a setup key instead", { exact: true }).click();
    const key = (await page.locator(".security-secret").innerText()).trim();
    expect(key).toMatch(/^[A-Z2-7]+=*$/i);
    const recovery = await page.locator(".security-recovery li code").first().innerText();
    const { createHmac } = await import("node:crypto");
    let bits = "";
    for (const char of key.toUpperCase())
      bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0");
    const raw = Buffer.from(bits.match(/.{8}/g)?.map((v) => parseInt(v, 2)) ?? []);
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const mac = createHmac("sha1", raw).update(counter).digest();
    const code = ((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000)
      .toString()
      .padStart(6, "0");
    await page.getByLabel("Six-digit code", { exact: true }).fill(code);
    await page.getByRole("button", { name: "Enable authenticator", exact: true }).click();
    await browserExpect(
      page.getByText("Your authenticator is enabled.", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: /^Your account/ }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await browserSignIn(page, email, "/settings/security");
    await browserExpect(
      page.getByRole("heading", { name: "Confirm it is you", exact: true }),
    ).toBeVisible();
    // With an authenticator it asks for its code: without JavaScript, a plain field.
    await browserExpect(page.locator("#code")).toBeVisible();
    await browserExpect(page.locator(".code-boxes")).toHaveCount(0);
    await page.getByRole("link", { name: "Use a recovery code", exact: true }).click();
    await page.getByLabel("Recovery code", { exact: true }).fill(recovery);
    await page.getByRole("button", { name: verifyCode }).click();
    await browserExpect(
      page.getByText("Your authenticator is enabled.", { exact: false }),
    ).toBeVisible();
  } finally {
    await close();
  }
}, 30000);

it("starts Google sign-in through a native form", async () => {
  const { page, close } = await freshPage(false);
  try {
    let providerURL = "";
    await page.route("**/forms/google-start", async (route) => {
      const response = await fetch(route.request().url(), {
        method: route.request().method(),
        body: route.request().postData(),
        headers: await route.request().allHeaders(),
        redirect: "manual",
      });
      providerURL = response.headers.get("location") ?? "";
      expect(response.status).toBe(303);
      // Inspect the real redirect and deliver its cookies without contacting Google.
      await route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/html",
          "set-cookie": response.headers.getSetCookie().join("\n"),
        },
        body: "<h1>Google provider fixture</h1>",
      });
    });
    await ready(page, "/sign-in?returnTo=/settings/security");
    await browserExpect(
      page.getByRole("button", { name: "Continue with email", exact: true }),
    ).toBeVisible();
    await browserExpect(page.getByRole("button", { name: usePasskey })).toHaveCount(0);
    await securityScreens(page, "signin");
    await page.getByRole("button", { name: "Continue with Google", exact: true }).click();
    await browserExpect(
      page.getByRole("heading", { name: "Google provider fixture" }),
    ).toBeVisible();
    const target = new URL(providerURL);
    expect(target.origin).toBe("https://accounts.google.com");
    expect(target.searchParams.get("redirect_uri")).toBe(
      `${publicApiOrigin}/api/v1/auth/callback/google`,
    );
    expect(target.searchParams.get("code_challenge_method")).toBe("S256");
    expect(target.searchParams.get("state")).toBeTruthy();
    const cookies = await page.context().cookies(origin);
    expect(cookies.some((cookie) => /better-auth\.(?:oauth_state|state)/.test(cookie.name))).toBe(
      true,
    );
  } finally {
    await close();
  }
}, 30000);

for (const registration of [false, true]) {
  it(`completes ${registration ? "new-account" : "existing-account"} Google inline through native verification without Settings`, async () => {
    const { page, close } = await freshPage(false);
    const email = `inline-google-${crypto.randomUUID()}@example.com`;
    const subject = crypto.randomUUID();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url !== "https://oauth2.googleapis.com/token") return originalFetch(input, init);
        const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
        return Response.json({
          access_token: "synthetic-access",
          token_type: "Bearer",
          expires_in: 3600,
          id_token: `${part({ alg: "none" })}.${part({ sub: subject, email, email_verified: true, name: "Google fixture" })}.synthetic`,
        });
      },
      { preconnect: originalFetch.preconnect },
    ) as typeof fetch;
    try {
      if (!registration) {
        await browserSignIn(page, email, "/settings");
        await browserExpect(
          page.getByRole("heading", { name: "Settings", exact: true }),
        ).toBeVisible();
        await page.getByRole("button", { name: /^Your account/ }).click();
        await page.getByRole("button", { name: "Sign out", exact: true }).click();
      }
      const googleCount = () =>
        prisma.account.count({ where: { user: { email }, providerId: "google" } });
      await page.route("**/forms/google-start", async (route) => {
        const response = await fetch(route.request().url(), {
          method: "POST",
          body: route.request().postData(),
          headers: await route.request().allHeaders(),
          redirect: "manual",
        });
        expect(response.status).toBe(303);
        const provider = new URL(response.headers.get("location") ?? "");
        const callback = new URL(provider.searchParams.get("redirect_uri") ?? "");
        callback.searchParams.set("state", provider.searchParams.get("state") ?? "");
        callback.searchParams.set("code", "synthetic-code");
        // Substitute provider consent only; retain real state cookies and backend callback.
        await route.fulfill({
          status: 303,
          headers: {
            location: callback.href,
            "set-cookie": response.headers.getSetCookie().join("\n"),
          },
          body: "",
        });
      });
      await ready(page, "/sign-in?returnTo=/notifications");
      await page.getByRole("button", { name: "Continue with Google", exact: true }).click();
      await browserExpect(page).toHaveURL(
        `${origin}${registration ? "/sign-up/confirm?method=google" : "/sign-in/google"}`,
      );
      await browserExpect(
        page.getByRole("heading", {
          name: registration ? "Create an account with Google?" : "Verify your email",
        }),
      ).toBeVisible();
      await browserExpect(
        page.locator(registration ? ".identity-card" : ".verify-detail"),
      ).toContainText(email);
      expect(await googleCount()).toBe(0);
      if (registration) {
        expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
        await browserExpect(
          page.getByRole("button", { name: "Create account", exact: true }),
        ).toBeVisible();
        await browserExpect(
          page.getByText("There is no Ntumie account for this Google email yet.", {
            exact: false,
          }),
        ).toBeVisible();
      }
      await securityScreens(page, registration ? "google-create" : "google-connect");
      if (registration) {
        await browserExpect(page.locator(".auth-foot")).toContainText("Back to sign in");
        await browserExpect(page.locator("main button")).toHaveCount(2);
      }
      await page
        .getByRole("button", {
          name: registration ? "Back to sign in" : "Cancel",
          exact: true,
        })
        .click();
      await browserExpect(page).toHaveURL(`${origin}/sign-in?returnTo=%2Fnotifications`);
      expect(
        (await page.context().cookies(origin)).some((cookie) =>
          cookie.name.includes("google_connection"),
        ),
      ).toBe(false);
      await browserExpect(
        page.getByRole("button", { name: "Continue with email", exact: true }),
      ).toBeVisible();
      await browserExpect(
        page.getByRole("button", { name: "Continue with Google", exact: true }),
      ).toBeVisible();
      expect(await googleCount()).toBe(0);
      const switchEmail = `google-switch-${crypto.randomUUID()}@example.com`;
      await signInWithCode(app.getHttpServer(), { email: switchEmail });
      await page.getByRole("button", { name: "Continue with Google", exact: true }).click();
      await browserExpect(page).toHaveURL(
        `${origin}${registration ? "/sign-up/confirm?method=google" : "/sign-in/google"}`,
      );
      // Leave without Cancel and start ordinary email sign-in for another account.
      await ready(page, "/sign-in");
      await browserSignIn(page, switchEmail, "/settings");
      await browserExpect(
        page.getByRole("heading", { name: "Settings", exact: true }),
      ).toBeVisible();
      expect(await googleCount()).toBe(0);
      expect(
        (await page.context().cookies(origin)).some((cookie) =>
          cookie.name.includes("google_connection"),
        ),
      ).toBe(false);
      if (registration) expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
      await page.getByRole("button", { name: /^Your account/ }).click();
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await ready(page, "/sign-in?returnTo=/notifications");
      await page.getByRole("button", { name: "Continue with Google", exact: true }).click();
      await page
        .getByRole("button", {
          name: registration ? "Create account" : "Send code",
          exact: true,
        })
        .click();
      if (!registration) {
        await browserExpect(
          page.getByRole("heading", { name: "Verify your email", exact: true }),
        ).toBeVisible();
        await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
        await page.getByLabel("Six-digit code").fill(await capturedCode(email));
        await page.getByRole("button", { name: verifyCode }).click();
      }
      await browserExpect(page).toHaveURL(`${origin}/notifications`);
      expect(await googleCount()).toBe(1);
      if (registration) {
        const created = await prisma.user.findUniqueOrThrow({ where: { email } });
        expect(created.name).toBe("Google fixture");
        expect(created.emailVerified).toBe(true);
        expect(
          await prisma.emailOutbox.count({
            where: {
              recipientKey: emailKey(
                process.env.EMAIL_SUPPRESSION_SECRET ?? "",
                "recipient",
                email,
              ),
            },
          }),
        ).toBe(0);
      }
      expect(
        (await page.context().cookies(origin)).some((cookie) =>
          cookie.name.includes("google_connection"),
        ),
      ).toBe(false);
      await page.getByRole("button", { name: /^Your account/ }).click();
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await ready(page, "/sign-in?returnTo=/notifications");
      await page.getByRole("button", { name: "Continue with Google", exact: true }).click();
      await browserExpect(page).toHaveURL(`${origin}/notifications`);
      expect(await googleCount()).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
      await close();
    }
  }, 60000);
}

it("offers only cancel deletion after email proof while starting a collection", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `recover-capture-${crypto.randomUUID()}@example.com`;
    await signInWithCode(app.getHttpServer(), { email });
    const user = await prisma.user.update({
      where: { email },
      data: {
        accountState: "inactive",
        selfDeactivated: true,
        deletionScheduledFor: new Date(Date.now() + 86400000),
        operationsVersion: { increment: 1 },
      },
    });
    await prisma.session.deleteMany({ where: { userId: user.id } });
    await prisma.$executeRaw`UPDATE request_budgets SET expires_at = clock_timestamp() WHERE key = ${emailKey(emailConfig().secret, "issue-gap", email)}`;
    const { page, close } = await freshPage(js);
    try {
      await ready(page, "/sign-in");
      await browserExpect(
        page.getByRole("link", { name: "Reactivate an account or cancel deletion" }),
      ).toHaveCount(0);
      await ready(page, "/account");
      await browserExpect(
        page.getByRole("button", { name: /Reactivate account|Cancel deletion/ }),
      ).toHaveCount(0);
      await startDraft(page, "https://fixture-links.dev/recovery");
      const destination = new URL(page.url()).searchParams.get("returnTo");
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByRole("button", { name: sendCode }).click();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
      await page.getByLabel("Six-digit code").fill(await capturedCode(email));
      await page.getByRole("button", { name: "Create collection", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Cancel deletion");
      await browserExpect(page.locator("main")).toContainText("scheduled for deletion");
      await browserExpect(page.locator("main")).toContainText("creating your collection");
      await browserExpect(
        page.getByRole("button", { name: "Reactivate account", exact: true }),
      ).toHaveCount(0);
      await page.setViewportSize({ width: 390, height: 900 });
      await page.screenshot({ path: `/tmp/account-recovery-capture-${js}.png`, fullPage: true });
      await page.getByRole("button", { name: "Cancel deletion", exact: true }).click();
      await browserExpect(page.getByRole("status")).toContainText("Deletion is cancelled");
      const href = await page
        .getByRole("link", { name: "Continue to sign in", exact: true })
        .getAttribute("href");
      expect(new URL(href ?? "", origin).searchParams.get("returnTo")).toBe(destination);
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).deletionScheduledFor,
      ).toBeNull();
      expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    } finally {
      await close();
    }
  }
}, 60000);

it("prioritizes verified recovery over a different signed-in account", async () => {
  for (const js of [true, false]) {
    for (const deletion of [false, true]) {
      await prisma.requestBudget.deleteMany();
      const activeEmail = `active-recovery-${crypto.randomUUID()}@example.com`;
      const signed = await signInWithCode(app.getHttpServer(), { email: activeEmail });
      const email = `other-recovery-${crypto.randomUUID()}@example.com`;
      await signInWithCode(app.getHttpServer(), { email });
      const user = await prisma.user.update({
        where: { email },
        data: {
          accountState: "inactive",
          selfDeactivated: true,
          deletionScheduledFor: deletion ? new Date(Date.now() + 86400000) : null,
          operationsVersion: { increment: 1 },
        },
      });
      await prisma.session.deleteMany({ where: { userId: user.id } });
      await prisma.$executeRaw`UPDATE request_budgets SET expires_at = clock_timestamp() WHERE key = ${emailKey(emailConfig().secret, "issue-gap", email)}`;
      const { page, close } = await freshPage(js);
      try {
        for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
          const [name, ...value] = raw.split(";")[0].split("=");
          await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
        }
        await ready(page, "/account");
        await browserExpect(
          page.getByRole("link", { name: "Deactivate account", exact: true }),
        ).toBeVisible();
        await ready(page, "/sign-in?returnTo=/notifications");
        await page.getByLabel("Email", { exact: true }).fill(email);
        await page.getByRole("button", { name: "Continue with email", exact: true }).click();
        await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
        await page.getByLabel("Six-digit code").fill(await capturedCode(email));
        await page.getByRole("button", { name: verifyCode }).click();
        const label = deletion ? "Cancel deletion" : "Reactivate account";
        await browserExpect(page.locator("h1")).toHaveText(label);
        await browserExpect(page.locator("main")).toContainText(email);
        await browserExpect(
          page.getByRole("link", { name: /^(Deactivate|Delete) account$/ }),
        ).toHaveCount(0);
        await browserExpect(
          page.getByRole("button", {
            name: deletion ? "Reactivate account" : "Cancel deletion",
            exact: true,
          }),
        ).toHaveCount(0);
        await page.getByRole("button", { name: label, exact: true }).click();
        await browserExpect(page.getByRole("status")).toContainText(
          deletion ? "Deletion is cancelled" : "Your account is active again",
        );
        const href = await page
          .getByRole("link", { name: "Continue to sign in", exact: true })
          .getAttribute("href");
        expect(new URL(href ?? "", origin).searchParams.get("returnTo")).toBe("/notifications");
        const recovered = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
        expect(recovered.accountState).toBe(deletion ? "inactive" : "active");
        expect(recovered.deletionScheduledFor).toBeNull();
        expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
        await ready(page, "/settings");
        await browserExpect(page.locator("main")).toContainText(activeEmail);
      } finally {
        await close();
      }
    }
  }
}, 60000);

it("preserves the sign-in destination when choosing a different email", async () => {
  for (const js of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const { page, close } = await freshPage(js);
    try {
      // The reader's view comes back after sign-in.
      const destination = `/c/${sourceId}?view=compact&tag=reading`;
      for (const returnTo of ["/settings?section=device", destination]) {
        await ready(page, `/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
        await page
          .getByLabel("Email", { exact: true })
          .fill(`wrong-${crypto.randomUUID()}@example.com`);
        await page.getByRole("button", { name: "Continue with email", exact: true }).click();
        await page.getByRole("link", { name: "Use a different email", exact: true }).click();
        await browserExpect(page).toHaveURL((url) => url.searchParams.get("returnTo") === returnTo);
      }
      const email = `right-${crypto.randomUUID()}@example.com`;
      await signInWithCode(app.getHttpServer(), { email });
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByRole("button", { name: "Continue with email", exact: true }).click();
      await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
      await page.getByLabel("Six-digit code").fill(await capturedCode(email));
      await page.getByRole("button", { name: verifyCode }).click();
      await browserExpect(page).toHaveURL(`${origin}${destination}`);
    } finally {
      await close();
    }
  }
}, 30000);

it("offers deliberate account creation, an optional name and never a hub after email proof", async () => {
  for (const js of [true, false]) {
    // Signing up names the account; signing in to no account offers creation.
    for (const signup of [false, true]) {
      await prisma.requestBudget.deleteMany();
      const { page, close } = await freshPage(js);
      try {
        const email = `explicit-${crypto.randomUUID()}@example.com`;
        const destination = `/c/${sourceId}`;
        await ready(
          page,
          `/${signup ? "sign-up" : "sign-in"}?returnTo=${encodeURIComponent(destination)}`,
        );
        await browserExpect(
          page.getByRole("heading", {
            name: signup ? "Create your account" : "Sign in to Ntumie",
            exact: true,
          }),
        ).toBeVisible();
        await page.getByLabel("Email", { exact: true }).fill(email);
        await page.getByRole("button", { name: "Continue with email", exact: true }).click();
        await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
        await page.getByLabel("Six-digit code").fill(await capturedCode(email));
        await page.getByRole("button", { name: verifyCode }).click();
        await browserExpect(page).toHaveURL(`${origin}/sign-up/confirm?method=email`);
        await browserExpect(
          page.getByRole("heading", {
            name: signup ? "Create your account" : "No account for this email",
            exact: true,
          }),
        ).toBeVisible();
        await browserExpect(page.locator(signup ? ".identity-card" : ".auth-lead")).toContainText(
          email,
        );
        expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
        await browserExpect(page.getByLabel("Hub name", { exact: true })).toHaveCount(0);
        if (signup) {
          await browserExpect(page.locator(".auth-foot")).toContainText("Your hub comes with it");
          await page.getByLabel("Your name").fill("Amina Hassan");
        }
        await page.screenshot({
          path: `/tmp/explicit-auth-create-${js}-${signup}.png`,
          fullPage: true,
        });
        await page.getByRole("button", { name: "Create account", exact: true }).click();
        await browserExpect(page).toHaveURL(`${origin}${destination}`);
        const user = await prisma.user.findUniqueOrThrow({ where: { email } });
        if (signup) expect(user.name).toBe("Amina Hassan");
        expect(await prisma.hub.findFirst({ where: { ownerUserId: user.id } })).toBeNull();
      } finally {
        await close();
      }
    }
  }
}, 60000);

it("keeps centered authentication entries consistent across viewports and themes", async () => {
  const { page, close } = await freshPage();
  try {
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of [390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        for (const route of ["sign-in", "sign-up"]) {
          await ready(page, `/${route}`);
          const entry = page.locator(".auth-entry");
          const box = await entry.boundingBox();
          expect(box).not.toBeNull();
          expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - width / 2)).toBeLessThan(2);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          const input = await page.getByLabel("Email", { exact: true }).boundingBox();
          const email = await page
            .getByRole("button", { name: "Continue with email", exact: true })
            .boundingBox();
          const google = await page
            .getByRole("button", { name: "Continue with Google", exact: true })
            .boundingBox();
          expect(input?.width).toBe(email?.width);
          expect(email?.width).toBe(google?.width);
          expect((input?.y ?? 0) < (email?.y ?? 0) && (email?.y ?? 0) < (google?.y ?? 0)).toBe(
            true,
          );
          await page.screenshot({
            path: `/tmp/explicit-auth-${route}-${theme}-${width}.png`,
            fullPage: true,
          });
        }
      }
    }
    await ready(page, "/sign-in?notice=unavailable");
    await page.screenshot({ path: "/tmp/explicit-auth-error.png", fullPage: true });
  } finally {
    await close();
  }
}, 60000);

it("reviews bookmark collection drafts, edits in place and imports in the background with and without JavaScript", async () => {
  for (const javascript of [true, false]) {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `collection-review-${crypto.randomUUID()}@example.com`,
      name: "Importer",
    });
    const userId = signed.body.user.id;
    const { page, close } = await freshPage(javascript);
    try {
      for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
        const [name, ...value] = raw.split(";")[0].split("=");
        await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      }
      await ready(page, "/manage/import-export");
      const stem = `https://fixture-links.dev/collection-review-${crypto.randomUUID()}`;
      await page.getByLabel("Bookmarks, CSV or text file").setInputFiles({
        name: "bookmarks.html",
        mimeType: "text/html",
        buffer: Buffer.from(
          `<DL><DT><H3>Design library</H3><DL><DT><A HREF="${stem}/a">A</A><DT><A HREF="fix-me">Fix me</A></DL><DT><H3>Useful tools</H3><DL><DT><A HREF="${stem}/b">B</A></DL></DL>`,
        ),
      });
      await page.getByRole("button", { name: "Review file", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Review collections");
      await browserExpect(page.locator(".import-drafts li")).toHaveCount(2);
      await page
        .locator(".import-drafts")
        .getByRole("link", { name: "Design library", exact: true })
        .click();
      await browserExpect(page.locator("h1")).toHaveText("Design library");
      await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(2);
      await browserExpect(page.getByLabel("Who can read it when imported")).toHaveValue("public");
      await page.getByRole("link", { name: "Edit fix-me", exact: true }).click();
      await page.getByLabel("Address", { exact: true }).fill(`${stem}/fixed`);
      await page.getByLabel("Tags, one per line").fill("reference\ndesign");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await browserExpect(page.getByLabel("Address", { exact: true })).toHaveCount(0);
      await prisma.linkMetadata.updateMany({
        where: { url: { in: [`${stem}/a`, `${stem}/fixed`, `${stem}/b`] } },
        data: { state: "ready", fetchedAt: new Date(), title: "Useful reference" },
      });
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      for (const width of [390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `/tmp/collection-review-${javascript}-${width}.png`,
          fullPage: true,
        });
      }
      // An unsubmitted read setting is part of Import itself.
      await page.getByLabel("Who can read it when imported").selectOption("link");
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await browserExpect(
        page.locator(".notice").filter({ hasText: "Import queued" }).first(),
      ).toBeVisible();
      expect(await prisma.resource.count({ where: { addedByUserId: userId } })).toBe(0);
      await page.getByRole("link", { name: "All collections to review", exact: true }).click();
      await page
        .locator(".import-drafts")
        .getByRole("link", { name: "Useful tools", exact: true })
        .click();
      await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(1);
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await browserExpect(
        page.locator(".notice").filter({ hasText: "Import queued" }).first(),
      ).toBeVisible();
      const worker = importJobService(prisma);
      await worker.runJobBatch();
      await worker.runJobBatch();
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await browserExpect(
        page.getByRole("link", { name: "View collection", exact: true }),
      ).toBeVisible();
      const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: userId } });
      const collections = await prisma.collection.findMany({
        where: { hubId: hub.id },
        include: { resources: true },
      });
      expect(collections.find((c) => c.title === "Design library")?.visibility).toBe("link");
      expect(collections.find((c) => c.title === "Useful tools")?.visibility).toBe("public");
      expect(collections.flatMap((c) => c.resources)).toHaveLength(3);
    } finally {
      await close();
    }
  }
}, 90000);

it("starts a text import from Manage and protects native uploads from foreign origins", async () => {
  for (const javascript of [true, false]) {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `first-import-${crypto.randomUUID()}@example.com`,
      name: "New collector",
    });
    const { page, close } = await freshPage(javascript);
    try {
      for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
        const [name, ...value] = raw.split(";")[0].split("=");
        await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      }
      await ready(page, "/manage/import-export");
      await browserExpect(
        page.getByRole("heading", { name: "New import", exact: true, level: 1 }),
      ).toBeVisible();
      await browserExpect(page.getByText("Paste links instead", { exact: true })).toHaveCount(0);
      await page.getByLabel("File format").selectOption("text");
      await page.getByLabel("Bookmarks, CSV or text file").setInputFiles({
        name: "links.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("bad-address"),
      });
      await page.screenshot({ path: `/tmp/import-text-start-${javascript}.png`, fullPage: true });
      await page.getByRole("button", { name: "Review file", exact: true }).click();
      expect(await prisma.hub.count({ where: { ownerUserId: signed.body.user.id } })).toBe(1);
      await page
        .locator(".import-drafts")
        .getByRole("link", { name: "Unfiled links", exact: true })
        .click();
      await browserExpect(page.locator(".import-summary")).toContainText("Needs attention 1");
      await page.getByRole("link", { name: "Needs attention 1", exact: true }).click();
      await page.locator(".import-table tbody tr").first().getByRole("checkbox").check();
      await page.getByLabel("Collection for selected links").fill("My reading");
      await page
        .getByRole("button", { name: /^Set collection for (?:\d+|selected) links?$/ })
        .click();
      // Moving the last unfiled row removes that draft collection and returns
      // to the collection list. Open its new destination to keep reviewing it.
      await page
        .locator(".import-drafts")
        .getByRole("link", { name: "My reading", exact: true })
        .click();
      await page.getByRole("link", { name: "Needs attention 1", exact: true }).click();
      await browserExpect(page).toHaveURL((url) => url.searchParams.get("status") === "failed");
      await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(1);
      await browserExpect(page.locator(".import-table")).toContainText("bad-address");
      await browserExpect(
        page.getByRole("button", { name: "Discard draft", exact: true }),
      ).toHaveCount(0);

      const body = new FormData();
      body.set("sourceKind", "text");
      body.set("file", new File(["bad-address"], "links.txt", { type: "text/plain" }));
      expect(
        (
          await fetch(`${origin}/forms/import-start`, {
            method: "POST",
            headers: { Origin: "https://foreign.invalid" },
            body,
            redirect: "manual",
          })
        ).status,
      ).toBe(403);
      await page
        .getByRole("navigation", { name: "Manage", exact: true })
        .getByRole("link", { name: "Review", exact: true })
        .click();
      await page.locator(".import-discard summary").click();
      await page.getByRole("button", { name: "Confirm discard", exact: true }).click();
      await browserExpect(page.locator(".import-discard")).toHaveCount(0);
      const discarded = await prisma.importDraft.findFirstOrThrow({
        where: { userId: signed.body.user.id },
        include: { rows: true },
      });
      expect(discarded.closed).toBe(true);
      expect(discarded.rows).toHaveLength(1);
      expect(discarded.rows[0].dropped).toBe(true);
    } finally {
      await close();
    }
  }
}, 60000);

it("saves collection URLs through Add a link for owners and contributors with and without JavaScript", async () => {
  for (const javascript of [true, false]) {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `link-reference-${crypto.randomUUID()}@example.com`,
      name: "Library owner",
    });
    const contributor = await signInHubOwner(app.getHttpServer(), {
      email: `link-contributor-${crypto.randomUUID()}@example.com`,
      name: "Contributor",
    });
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: signed.body.user.id } });
    const otherHub = await prisma.hub.findFirstOrThrow({
      where: { ownerUserId: contributor.body.user.id },
    });
    const target = await prisma.collection.create({
      data: { hubId: hub.id, title: "C programming", visibility: "public" },
    });
    const foreign = await prisma.collection.create({
      data: {
        hubId: otherHub.id,
        title: "Another library",

        visibility: "public",
      },
    });
    for (const actor of [signed, contributor]) {
      const source = await prisma.collection.create({
        data: { hubId: hub.id, title: "Software Engineering" },
      });
      if (actor === contributor)
        await prisma.collectionShare.create({
          data: {
            collectionId: source.id,
            userId: contributor.body.user.id,
            role: "contributor",
          },
        });
      const { page, close } = await freshPage(javascript);
      try {
        for (const raw of actor.headers["set-cookie"] as unknown as string[]) {
          const [name, ...value] = raw.split(";")[0].split("=");
          await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
        }
        for (const [index, destination] of [target, foreign].entries()) {
          await ready(page, `/capture?collection=${source.id}`);
          if (javascript)
            await browserExpect(page.locator("#sv-dest")).toHaveText("Software Engineering");
          else
            await browserExpect(
              page.getByRole("radio", { name: /^Software Engineering/ }),
            ).toBeChecked();
          await page.getByLabel("Link", { exact: true }).fill(`${origin}/c/${destination.id}`);
          if (javascript)
            await browserExpect(page.locator(".sv-preview")).toContainText("Collection");
          await page.getByRole("button", { name: "Save", exact: true }).click();
          await page.waitForURL(new RegExp(`/c/${source.id}\\?saved=`), { waitUntil: "commit" });
          const rows = await prisma.resource.findMany({
            where: { collectionId: source.id },
            orderBy: { position: "asc" },
          });
          expect(rows).toHaveLength(index + 1);
          expect(rows[index].kind).toBe(index === 0 ? "collection_link" : "external_link");
          expect(rows[index].linkedCollectionId).toBe(index === 0 ? target.id : null);
          // The first is a reference to the collection; the second, its address saved as a link.
          await browserExpect(page.locator(".doc-reader .res")).toHaveCount(index + 1);
          await browserExpect(page.locator(".doc-reader .res-ref")).toHaveCount(1);
        }
      } finally {
        await close();
      }
    }
  }
}, 180_000);

it("bounds import review tables and loads links by status", async () => {
  for (const javascript of [true, false]) {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `review-table-${crypto.randomUUID()}@example.com`,
      name: "Importer",
    });
    const token = signed.headers["set-auth-token"] as string;
    const stem = `https://fixture-links.dev/review-${crypto.randomUUID()}`;
    const folders = Array.from(
      { length: 30 },
      (_, i) =>
        `<DT><H3>Software Engineering ${i + 1}</H3><DL>${Array.from({ length: 2 }, (_, j) => `<DT><A HREF="${stem}/${i * 2 + j}">Resource</A>`).join("")}</DL>`,
    ).join("");
    const html = `<DL><DT><H3>Engineering library</H3><DL><DT><A HREF="invalid-address">Invalid</A>${folders}</DL></DL>`;
    const draft = (
      await request(app.getHttpServer())
        .post("/api/v1/imports")
        .auth(token, { type: "bearer" })
        .field("sourceKind", "bookmarks")
        .attach("file", Buffer.from(html), "bookmarks.html")
        .expect(201)
    ).body.data;
    await prisma.linkMetadata.updateMany({
      where: { url: { in: Array.from({ length: 30 }, (_, i) => `${stem}/${i}`) } },
      data: {
        state: "ready",
        title:
          "Practical software engineering: resources, exercises and reference material for a growing personal library",
        fetchedAt: new Date(),
      },
    });
    const { page, close } = await freshPage(javascript);
    try {
      for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
        const [name, ...value] = raw.split(";")[0].split("=");
        await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      }
      const here = `/manage/import-export/${draft.id}?collection=${draft.collections.find((c) => c.title === "Engineering library").id}`;
      await ready(page, here);
      await browserExpect(page.locator(".import-table thead th")).toHaveText([
        "Select",
        "Link",
        "Tags",
        "Section",
        "Collection",
        "Status",
        "Edit",
      ]);
      await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(25);
      await browserExpect(page.getByRole("link", { name: /^Imported/ })).toHaveCount(0);
      await browserExpect(
        page.getByRole("link", { name: "Processing 30", exact: true }),
      ).toBeVisible();
      await browserExpect(
        page
          .getByRole("navigation", { name: "Manage", exact: true })
          .locator(".nav-sect > summary.here"),
      ).toHaveText("Import");
      const region = page.getByRole("region", { name: "Import links", exact: true });
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(
            1600,
          );
          if (width >= 1024) {
            const box = await region.boundingBox();
            expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThan(860);
            expect(await region.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
          }
          const manageNav = page.getByRole("navigation", { name: "Manage", exact: true });
          // A phone shows the side list as one row of tabs, the open group's pages in it.
          await browserExpect(
            manageNav.getByRole("link", { name: "Review", exact: true }),
          ).toHaveAttribute("aria-current", "page");
          if (width >= 768) {
            const navBox = await manageNav.boundingBox();
            const contentBox = await page.locator(".manage-content").boundingBox();
            expect((navBox?.x ?? 0) + (navBox?.width ?? 0)).toBeLessThan(contentBox?.x ?? 0);
          }
          await page.screenshot({
            path: `/tmp/import-review-${javascript}-${theme}-${width}.png`,
            fullPage: true,
          });
        }
      }
      await page.emulateMedia({ colorScheme: "light" });
      await browserExpect(page.getByRole("button", { name: /^Import$/ })).toBeVisible();
      await browserExpect(
        page.getByRole("button", { name: "Discard draft", exact: true }),
      ).toHaveCount(0);
      if (javascript) {
        let finishLoad: () => void = () => {};
        const waiting = new Promise<void>((resolve) => {
          finishLoad = resolve;
        });
        await page.route(`**/api/v1/imports/${draft.id}/rows?*`, async (route) => {
          await waiting;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "unavailable" } }),
          });
        });
        await page.getByRole("link", { name: "Load more", exact: true }).click();
        await browserExpect(
          page.getByRole("link", { name: "Loading…", exact: true }),
        ).toHaveAttribute("aria-disabled", "true");
        await page.screenshot({ path: "/tmp/import-review-loading.png", fullPage: true });
        finishLoad();
        await browserExpect(
          page.getByText("Couldn't load more links. Your current results are still here."),
        ).toBeVisible();
        await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(25);
        await page.getByRole("button", { name: "Try again", exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: "/tmp/import-review-load-error.png", fullPage: true });
        await page.unroute(`**/api/v1/imports/${draft.id}/rows?*`);
        await page.getByRole("button", { name: "Try again", exact: true }).click();
        await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(50);
        const last = page.locator(".import-table tbody tr").last();
        await last.locator('[data-label="Link"]').click();
        await browserExpect(last.getByRole("checkbox")).toBeChecked();
        await browserExpect(page.getByText("1 selected", { exact: true })).toHaveCount(0);
        await browserExpect(page.locator(".import-remove summary")).toHaveText("Remove 1 link");
        await page.locator(".import-table tbody tr").first().getByRole("checkbox").check();
        await browserExpect(page.locator(".import-remove summary")).toHaveText("Remove 2 links");
        await browserExpect(
          page
            .locator(".import-footer > form")
            .first()
            .getByRole("button", { name: "Refresh", exact: true }),
        ).toBeVisible();
        await browserExpect(
          page.locator(".import-footer").getByRole("button", { name: "Refresh", exact: true }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Clear selection", exact: true }).click();
        await browserExpect(last.getByRole("checkbox")).not.toBeChecked();
        await page
          .getByRole("checkbox", { name: "Select visible links (up to 50)", exact: true })
          .check();
        await browserExpect(page.getByText("50 selected", { exact: true })).toHaveCount(0);
        await browserExpect(
          page.getByRole("button", { name: /^Revalidate (?:\d+|selected) links?$/ }),
        ).toHaveCount(0);
        await page.screenshot({ path: "/tmp/import-review-selection.png", fullPage: true });
        await page.getByRole("button", { name: "Clear selection", exact: true }).click();
        await last.getByRole("link", { name: /^Edit/ }).click();
        await page.getByLabel("Tags, one per line").fill("reference\ntesting");
        await page.route("**/forms/import-row", (route) =>
          route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ ok: false, code: "unavailable" }),
          }),
        );
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await browserExpect(page.locator(".import-reason[role=alert]")).toContainText(
          "Could not save these changes",
        );
        await browserExpect(page.getByLabel("Tags, one per line")).toHaveValue(
          "reference\ntesting",
        );
        await page.screenshot({ path: "/tmp/import-inline-error.png", fullPage: true });
        await page.unroute("**/forms/import-row");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await browserExpect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
        await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(50);
        await browserExpect(last.locator('[data-label="Tags"]')).toContainText(
          "reference, testing",
        );
      } else {
        await page.getByRole("link", { name: "Load more", exact: true }).click();
        await browserExpect(
          page.getByRole("link", { name: "First links", exact: true }),
        ).toBeVisible();
        await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(25);
      }
      await page.getByRole("link", { name: "Ready 30", exact: true }).click();
      await browserExpect(
        page.getByRole("button", { name: "Drop failed links", exact: true }),
      ).toHaveCount(0);
      await browserExpect(
        page.getByRole("button", { name: "Revalidate failed", exact: true }),
      ).toHaveCount(0);
      await browserExpect(page.getByRole("button", { name: /^Import$/ })).toBeVisible();
      await page.locator(".import-table tbody tr").first().getByRole("checkbox").check();
      await browserExpect(page.getByRole("button", { name: /^Import$/ })).toBeVisible();
      await page.getByRole("button", { name: "Clear selection", exact: true }).click();
      await browserExpect(page.getByRole("button", { name: /^Import$/ })).toBeVisible();
      await browserExpect(page.locator(".import-status")).toHaveText(Array(25).fill("Ready"));
      await page.getByRole("link", { name: "Load more", exact: true }).click();
      await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(javascript ? 30 : 5);
      await page.getByRole("link", { name: "Needs attention 1", exact: true }).click();
      await browserExpect(page.getByRole("button", { name: /^Import .*ready/ })).toHaveCount(0);
      await browserExpect(
        page.getByRole("button", { name: "Discard draft", exact: true }),
      ).toHaveCount(0);
      await browserExpect(page.locator(".import-table tbody tr")).toHaveCount(1);
      await browserExpect(page.locator(".import-table")).toContainText("invalid-address");
      await page.getByRole("link", { name: "Edit invalid-address", exact: true }).click();
      await page.getByLabel("Address", { exact: true }).focus();
      await page.screenshot({ path: `/tmp/import-review-edit-${javascript}.png`, fullPage: true });
      await ready(page, `${here}&status=imported`);
      await browserExpect(
        page.getByText("No links match this status.", { exact: false }),
      ).toBeVisible();
      await page.screenshot({ path: `/tmp/import-review-empty-${javascript}.png`, fullPage: true });
      await browserExpect(page.getByLabel("Folder arrangement")).toHaveCount(0);
      await browserExpect(
        page.getByRole("button", { name: "Drop failed links", exact: true }),
      ).toHaveCount(0);
      await ready(page, `${here}&status=failed`);
      await page.getByRole("link", { name: "Edit invalid-address", exact: true }).click();
      await page.getByLabel("Collection", { exact: true }).fill("Engineering library");
      await page.getByLabel("Section (optional)").fill("Later");
      for (const width of [390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({
          path: `/tmp/import-editor-${javascript}-${width}.png`,
          fullPage: true,
        });
      }
      await page.getByRole("button", { name: "Save", exact: true }).click();
      const changed = page.locator(".import-table tr").filter({ hasText: "invalid-address" });
      await page.getByRole("link", { name: "Needs attention 1", exact: true }).click();
      await browserExpect(changed).toContainText("Engineering library");
      await browserExpect(changed).toContainText("Later");
      await changed.getByRole("checkbox").check();
      await page.locator(".import-remove summary").click();
      await page.getByRole("button", { name: "Confirm removal", exact: true }).click();
      await browserExpect(page.getByRole("link", { name: "Skipped 1", exact: true })).toBeVisible();
    } finally {
      await close();
    }
  }
}, 180_000);

it("creates CSV collections and sections without destination mapping with and without JavaScript", async () => {
  for (const javascript of [true, false]) {
    const signed = await signInHubOwner(app.getHttpServer(), {
      email: `csv-import-${crypto.randomUUID()}@example.com`,
      name: "CSV importer",
    });
    const userId = signed.body.user.id;
    const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: userId } });
    const existing = await prisma.collection.create({
      data: { hubId: hub.id, title: "CSV library" },
    });
    const { page, close } = await freshPage(javascript);
    const stem = `https://fixture-links.dev/csv-${crypto.randomUUID()}`;
    const addresses = [`${stem}/a`, `${stem}/b`, `${stem}/c`];
    try {
      for (const raw of signed.headers["set-cookie"] as unknown as string[]) {
        const [name, ...value] = raw.split(";")[0].split("=");
        await page.context().addCookies([{ name, value: value.join("="), url: origin }]);
      }
      await ready(page, "/manage/import-export");
      const template = await fetch(`${origin}/import-template.csv`);
      expect(template.status).toBe(200);
      expect((await template.text()).split("\n")[0]).toBe("collection,section,url,tags");
      await page.getByLabel("File format").selectOption("csv");
      await page.getByLabel("Bookmarks, CSV or text file").setInputFiles({
        name: "library.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          `collection,section,url,tags\nCSV library,References,${addresses[0]},css;tools\nCSV library,References,${addresses[1]},reference\nOther library,,${addresses[2]},\n`,
        ),
      });
      await page.getByRole("button", { name: "Review file", exact: true }).click();
      await browserExpect(page.locator(".import-drafts li")).toHaveCount(2);
      await page
        .locator(".import-drafts")
        .getByRole("link", { name: "CSV library", exact: true })
        .click();
      await browserExpect(
        page.locator('select[name="targetCollectionId"], select[name="structure"]'),
      ).toHaveCount(0);
      await browserExpect(page.locator(".import-table")).toContainText("References");
      await prisma.linkMetadata.updateMany({
        where: { url: { in: addresses } },
        data: { state: "ready", fetchedAt: new Date() },
      });
      await page.reload();
      await browserExpect(page.locator(".import-summary")).toContainText("Ready 2");
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({
          path: `/tmp/structured-csv-${javascript}-${width}.png`,
          fullPage: true,
        });
      }
      for (const row of await page.locator(".import-table tbody tr").all())
        await row.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await browserExpect(
        page.locator(".notice").filter({ hasText: "Import queued" }).first(),
      ).toBeVisible();
      await importJobService(prisma).runJobBatch();
      await page.getByRole("link", { name: "All collections to review", exact: true }).click();
      await page
        .locator(".import-drafts")
        .getByRole("link", { name: "Other library", exact: true })
        .click();
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await browserExpect(
        page.locator(".notice").filter({ hasText: "Import queued" }).first(),
      ).toBeVisible();
      await importJobService(prisma).runJobBatch();
      const collections = await prisma.collection.findMany({
        where: { hubId: hub.id, id: { not: existing.id } },
        include: { resources: { orderBy: { position: "asc" } } },
      });
      expect(collections).toHaveLength(2);
      const library = collections.find((c) => c.title === "CSV library");
      expect(library?.resources.map((r) => r.titleOverride ?? r.url)).toEqual([
        "References",
        addresses[0],
        addresses[1],
      ]);
      expect(library?.resources[0].sectionDescription).toBeNull();
      const flat = collections.find((c) => c.title === "Other library");
      expect(flat?.resources.map((r) => r.url)).toEqual([addresses[2]]);
      expect(collections.every((c) => c.visibility === "public")).toBe(true);
      expect(await prisma.resource.count({ where: { collectionId: existing.id } })).toBe(0);
    } finally {
      await close();
    }
  }
}, 60000);

it("resumes submitted import corrections after sign-in with and without JavaScript", async () => {
  for (const javascript of [true, false]) {
    await prisma.requestBudget.deleteMany();
    const email = `resume-import-${crypto.randomUUID()}@example.com`;
    const signed = await signInHubOwner(app.getHttpServer(), { email, name: "Importer" });
    const tags = Array.from({ length: 8 }, (_, i) =>
      i === 0 ? "research, notes" : i === 1 ? 'a "quoted" tag' : `${i}`.padEnd(80, "界"),
    );
    const csvTags = `"${tags.join(";").replaceAll('"', '""')}"`;
    const d = (
      await request(app.getHttpServer())
        .post("/api/v1/imports")
        .auth(signed.headers["set-auth-token"], { type: "bearer" })
        .field("sourceKind", "csv")
        .attach(
          "file",
          Buffer.from(
            `collection,section,url,tags\nSaved correction,References,invalid-address,${csvTags}\n`,
          ),
          "links.csv",
        )
        .expect(201)
    ).body.data;
    const row = await prisma.importRow.findFirstOrThrow({ where: { draftId: d.id } });
    const here = `/manage/import-export/${d.id}`;
    const { page, close } = await freshPage(javascript);
    const verify = async () => {
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByRole("button", { name: "Continue with email", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Check your email");
      await browserExpect(page.getByLabel("Six-digit code")).toBeVisible();
      await page.getByLabel("Six-digit code").fill(await capturedCode(email));
      await page.getByRole("button", { name: verifyCode }).click();
    };
    try {
      await ready(page, `${here}/rows/${row.id}?status=failed`);
      await verify();
      await browserExpect(page.locator("h1")).toHaveText("Saved correction");
      await browserExpect(page).toHaveURL((url) => url.searchParams.get("status") === "failed");
      const address = `https://fixture-links.dev/resumed-${crypto.randomUUID()}/${"a".repeat(1800)}`;
      await page.getByLabel("Address", { exact: true }).fill(address);
      await browserExpect(page.getByLabel("Tags, one per line")).toHaveValue(tags.join("\n"));
      if (javascript) {
        for (const width of [390, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: `/tmp/import-tag-editor-${width}.png`, fullPage: true });
        }
      }
      await page.waitForTimeout(2100);
      await prisma.session.updateMany({
        where: { user: { email } },
        data: { expiresAt: new Date(0) },
      });
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await browserExpect(page.locator("h1")).toHaveText("Sign in to Ntumie");
      const recovery = (await page.context().cookies()).find((c) => c.name === "pending_action");
      expect(recovery?.value).toMatch(/^ref\.[a-f0-9]{64}$/);
      await verify();
      await browserExpect(page.locator("h1")).toHaveText("Saved correction");
      await browserExpect(page).toHaveURL((url) => url.searchParams.get("status") === "failed");
      // This action's stored payload is gone once replayed (drafts share the store).
      const recoveryHash = createHash("sha256")
        .update(recovery?.value.slice(4) ?? "")
        .digest("hex");
      expect(await prisma.pendingActionPayload.count({ where: { tokenHash: recoveryHash } })).toBe(
        0,
      );
      const saved = await prisma.importRow.findUniqueOrThrow({
        where: { id: row.id },
        include: { folder: { include: { parent: true } } },
      });
      expect(saved.address).toBe(address);
      expect(saved.tags).toEqual(tags);
      expect(saved.folder.name).toBe("References");
      expect(saved.folder.parent?.newTitle).toBe("Saved correction");
    } finally {
      await close();
    }
  }
}, 90000);

it("keeps slow import uploads attributed to their visitors after proof expiry", async () => {
  const secret = process.env.BETTER_AUTH_SECRET ?? "dev-better-auth-secret";
  const signed = await signInHubOwner(app.getHttpServer(), {
    email: `slow-import-${crypto.randomUUID()}@example.com`,
    name: "Importer",
  });
  const session = (signed.headers["set-cookie"] as unknown as string[])
    .map((c) => c.split(";")[0])
    .join("; ");
  const key = (source: string) => requestBudgetKey("file", source, secret);
  // Neither the saturated visitor nor the shared web socket may lend capacity.
  for (const source of ["127.0.0.1", "127.0.0.2"])
    await prisma.requestBudget.upsert({
      where: { key: key(source) },
      create: { key: key(source), count: 10, expiresAt: new Date(Date.now() + 120000) },
      update: { count: 10, expiresAt: new Date(Date.now() + 120000) },
    });
  const results = await Promise.all(
    ["127.0.0.2", "127.0.0.3"].map(async (source) => {
      const boundary = `boundary-${crypto.randomUUID()}`;
      const body = `--${boundary}\r\nContent-Disposition: form-data; name="sourceKind"\r\n\r\ntext\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="links.txt"\r\nContent-Type: text/plain\r\n\r\nhttps://fixture-links.dev/slow-${crypto.randomUUID()}\r\n--${boundary}--\r\n`;
      const child = Bun.spawn(
        [
          "node",
          "-e",
          `
      const { request } = require('node:http');
      const { url, source, origin, session, boundary, body } = JSON.parse(process.argv[1]);
      const req = request(url, { method: 'POST', localAddress: source, headers: {
        Origin: origin, Cookie: session, 'Content-Type': 'multipart/form-data; boundary=' + boundary,
        'Content-Length': Buffer.byteLength(body), 'x-web-form-source': 'forged',
        'x-web-read-source': 'forged', 'x-forwarded-for': '127.0.0.99'
      }}, res => {
        res.resume(); res.on('end', () => process.stdout.write(JSON.stringify({ status: res.statusCode, location: res.headers.location })));
      });
      req.on('error', () => process.exit(1));
      req.setTimeout(45000, () => req.destroy());
      req.write(body.slice(0, -1));
      setTimeout(() => req.end(body.slice(-1)), 31000);
    `,
          JSON.stringify({
            url: `${webOrigin}/forms/import-start`,
            source,
            origin,
            session,
            boundary,
            body,
          }),
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      const result = await new Response(child.stdout).text();
      expect(await child.exited).toBe(0);
      return JSON.parse(result);
    }),
  );
  expect(results[0]).toMatchObject({
    status: 303,
    location: "/manage/import-export?notice=import-limited",
  });
  expect(results[1]).toMatchObject({ status: 303, location: "/manage/import-export?tab=review" });
  expect(
    (await prisma.requestBudget.findUniqueOrThrow({ where: { key: key("127.0.0.3") } })).count,
  ).toBe(1);
  expect(
    (await prisma.requestBudget.findUniqueOrThrow({ where: { key: key("127.0.0.1") } })).count,
  ).toBe(10);
  expect(await prisma.importDraft.count({ where: { userId: signed.body.user.id } })).toBe(1);
}, 60000);

it("preserves capture input typed before hydration through preview and native save", async () => {
  const actor = await signInHubOwner(app.getHttpServer(), {
    email: `early-input-${crypto.randomUUID()}@example.com`,
    name: "Early input reader",
  });
  const hub = await prisma.hub.findFirstOrThrow({ where: { ownerUserId: actor.body.user.id } });
  const destination = await prisma.collection.create({
    data: { hubId: hub.id, title: "Early reference" },
  });
  const session =
    (actor.headers["set-cookie"] as unknown as string[])
      .map((raw) => raw.split(";")[0])
      .find((raw) => raw.startsWith("better-auth.session_token=")) ?? "";
  for (const hydrate of [true, false]) {
    const collection = await prisma.collection.create({
      data: { hubId: hub.id, title: `Early input ${hydrate}` },
    });
    const collectionId = collection.id;
    const { page, close } = await freshPage();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let blocked = 0;
    await page.context().addCookies([
      {
        name: "better-auth.session_token",
        value: session.split("=").slice(1).join("="),
        url: origin,
      },
    ]);
    await page.route("**/_next/**/*.js*", async (route) => {
      blocked++;
      await held;
      await route.continue();
    });
    try {
      await page.goto(`${origin}/capture?collection=${collectionId}`, { waitUntil: "commit" });
      const url = `${origin}/c/${destination.id}`;
      const field = page.getByLabel("Link", { exact: true });
      await field.fill(url);
      const tags = page.getByLabel("Tags (at most 8)", { exact: true });
      await tags.fill(hydrate ? "first, par" : "early, preserved");
      await tags.evaluate((el) => (el as HTMLInputElement).setSelectionRange(2, 5));
      expect(blocked).toBeGreaterThan(0);
      // Held scripts prove these are native fields, before any React handlers.
      expect(
        await field.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))),
      ).toBe(false);
      if (hydrate) {
        release();
        await browserExpect(page.locator(".sv-preview")).toContainText("Collection");
        await browserExpect(field).toHaveValue(url);
        // Hydrated, the tags typed before the script ran stay, revealed, focused and selected.
        const kept = page.getByLabel("Tags", { exact: true });
        await browserExpect(kept).toHaveValue("first, par");
        await browserExpect(kept).toBeFocused();
        expect(
          await kept.evaluate((el) => [
            (el as HTMLInputElement).selectionStart,
            (el as HTMLInputElement).selectionEnd,
          ]),
        ).toEqual([2, 5]);
        await kept.press("End");
        await kept.pressSequentially("tial");
        await browserExpect(kept).toHaveValue("first, partial");
      }
      await page.getByRole("button", { name: "Save", exact: true }).click({ noWaitAfter: true });
      await page.waitForURL(new RegExp(`/c/${collectionId}`), { waitUntil: "commit" });
      const resources = await prisma.resource.findMany({
        where: { collectionId },
        include: { tags: { include: { tag: true } } },
      });
      expect(resources).toHaveLength(1);
      expect(resources[0].linkedCollectionId).toBe(destination.id);
      expect(resources[0].tags.map((entry) => entry.tag.name).sort()).toEqual(
        hydrate ? ["first", "partial"] : ["early", "preserved"],
      );
    } finally {
      release();
      await close();
    }
  }
}, 60000);

(process.env.BROWSER_PERFORMANCE === "1" ? it : it.skip)(
  "measures production journeys",
  async () => {
    await measureProduction({
      browser,
      origin,
      cookie,
      hubId,
      sourceId,
      apiTimings,
      output: process.env.BROWSER_ARTIFACT_DIR ?? directory,
      resetBudget: () => prisma.requestBudget.deleteMany(),
      fixture: {
        collections: await prisma.collection.count({ where: { hubId } }),
        resources: await prisma.resource.count({ where: { collectionId: sourceId } }),
      },
    });
  },
  600000,
);

it("caches only immutable build assets and keeps profile reads request-scoped", async () => {
  recordApiTimings = true;
  const { page, close } = await freshPage();
  try {
    const assets = new Map<string, string>();
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith("/_next/static/"))
        assets.set(path, response.headers()["cache-control"] ?? "");
    });
    for (const index of [0, 1]) {
      const email = `profile-cache-${index}-${crypto.randomUUID()}@example.com`;
      const actor = await signInWithCode(app.getHttpServer(), {
        email,
        name: `Cache reader ${index}`,
      });
      const session =
        (actor.headers["set-cookie"] as unknown as string[])
          .map((raw) => raw.split(";")[0])
          .find((raw) => raw.startsWith("better-auth.session_token=")) ?? "";
      await page.context().clearCookies();
      await page.context().addCookies([
        {
          name: "better-auth.session_token",
          value: session.split("=").slice(1).join("="),
          url: origin,
        },
      ]);
      for (const path of ["/settings", "/capture"]) {
        apiTimings.length = 0;
        await ready(page, path);
        await page.waitForLoadState("load");
        expect(apiTimings.filter((entry) => entry.path === "/api/v1/profile")).toHaveLength(1);
        if (path === "/settings") await browserExpect(page.locator("main")).toContainText(email);
      }
    }
    expect([...assets.keys()].some((path) => path.endsWith(".js"))).toBe(true);
    expect([...assets.keys()].some((path) => path.endsWith(".css"))).toBe(true);
    for (const value of assets.values()) {
      expect(value).toContain("immutable");
      expect(value).not.toContain("no-store");
    }
    await page.context().clearCookies();
    await ready(page, "/settings");
    expect(new URL(page.url()).pathname).toBe("/sign-in");
    await page
      .context()
      .addCookies([{ name: "better-auth.session_token", value: "invalid-session", url: origin }]);
    await ready(page, "/settings");
    expect(new URL(page.url()).pathname).toBe("/sign-in");
  } finally {
    recordApiTimings = false;
    await close();
  }
}, 30000);

(process.env.BROWSER_NAVIGATION_BENCHMARK === "1" ? it : it.skip)(
  "benchmarks navigation latency",
  async () => {
    recordApiTimings = true;
    try {
      await benchmarkNavigation({
        browser,
        origin,
        cookie,
        hubId,
        sourceId,
        apiTimings,
        output: process.env.BROWSER_ARTIFACT_DIR ?? directory,
        resetBudget: () => prisma.requestBudget.deleteMany(),
        fixture: {
          collections: await prisma.collection.count({ where: { hubId } }),
          resources: await prisma.resource.count({ where: { collectionId: sourceId } }),
        },
      });
    } finally {
      recordApiTimings = false;
    }
  },
  900000,
);

it("streams usable collection links while discussion is pending or fails", async () => {
  const { page, close } = await freshPage();
  let release = () => {};
  try {
    await page.context().addCookies([
      {
        name: "better-auth.session_token",
        value: cookie.split("=").slice(1).join("="),
        url: origin,
      },
    ]);
    for (const fail of [false, true]) {
      await ready(page, `/h/${hubId}`);
      await page.waitForFunction(
        () => performance.getEntriesByName("app:document-ready").length > 0,
      );
      const before = await page.evaluate(() => performance.timeOrigin);
      let discussionStarted = false;
      const released = Promise.withResolvers<void>();
      release = released.resolve;
      delayedDiscussion = {
        path: `/api/v1/collections/${sourceId}/comments`,
        started: () => {
          discussionStarted = true;
        },
        released: released.promise,
        fail,
      };
      await page.locator(`main a[href="/c/${sourceId}"]`).first().click();
      await browserExpect.poll(() => discussionStarted).toBe(true);
      await browserExpect(page.locator(".doc-reader .res-list").first()).toBeVisible({
        timeout: 2500,
      });
      await browserExpect(page.getByText("Loading discussion…", { exact: true })).toBeVisible();
      // A real control proves the reader is usable, not a skeleton: the mode menu opens.
      await page.getByRole("button", { name: /^View: / }).click();
      await browserExpect(page.locator("#reader-mode")).toBeVisible();
      await page.keyboard.press("Escape");
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(before);
      release();
      await browserExpect(page.locator("#comments .pane-head")).toBeVisible();
      await browserExpect(page.getByText("Loading discussion…", { exact: true })).toHaveCount(0);
      if (fail)
        await browserExpect(page.locator("#comments")).toContainText(
          "The discussion couldn't load",
        );
      await browserExpect(page.locator(".doc-reader .res-list").first()).toBeVisible();
      delayedDiscussion = undefined;
    }
  } finally {
    release();
    delayedDiscussion = undefined;
    await close();
  }
}, 30000);

it("loads Settings sections on demand and preserves failed drafts", async () => {
  const { page, close } = await freshPage();
  try {
    const email = `section-drafts-${crypto.randomUUID()}@example.com`;
    await browserSignIn(page, email, "/settings");
    const person = await prisma.user.findUniqueOrThrow({ where: { email } });
    await ready(page, "/settings");
    const before = await page.evaluate(() => performance.timeOrigin);
    await browserExpect(page.getByLabel("Username", { exact: true })).toBeVisible();
    await browserExpect(page.locator('form[action="/forms/theme"]')).toHaveCount(0);
    await browserExpect(page.locator("#time-zone option")).toHaveCount(1);
    await page.getByLabel("Full name", { exact: true }).fill("A new display name");
    await browserExpect
      .poll(async () => (await prisma.user.findUniqueOrThrow({ where: { id: person.id } })).name)
      .toBe("A new display name");
    await page.route("**/forms/profile-save", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, code: "unavailable" }),
      }),
    );
    await page.getByLabel("Full name", { exact: true }).fill("Keep this failed draft");
    await browserExpect(page.locator(".form-notice.error")).toContainText("couldn't confirm");
    await settingsSection(page, "On this device");
    await browserExpect(page.locator('form[action="/forms/theme"]')).toBeVisible();
    await browserExpect(page.locator("#display-name")).toHaveValue("Keep this failed draft");
    await page.goBack();
    await browserExpect(page.locator("#display-name")).toHaveValue("Keep this failed draft");
    await settingsSection(page, "Profile");
    await browserExpect(page.getByLabel("Full name", { exact: true })).toHaveValue(
      "Keep this failed draft",
    );
    await browserExpect(page.locator(".form-notice.error")).toContainText("couldn't confirm");
    await page.unroute("**/forms/profile-save");
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await browserExpect
      .poll(async () => (await prisma.user.findUniqueOrThrow({ where: { id: person.id } })).name)
      .toBe("Keep this failed draft");
    await page.getByLabel("Timezone", { exact: true }).focus();
    await page.getByLabel("Timezone", { exact: true }).selectOption("Africa/Dar_es_Salaam");
    await browserExpect
      .poll(
        async () => (await prisma.user.findUniqueOrThrow({ where: { id: person.id } })).timeZone,
      )
      .toBe("Africa/Dar_es_Salaam");
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(before);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: join(process.env.BROWSER_ARTIFACT_DIR ?? directory, `settings-sections-${width}.png`),
        fullPage: true,
      });
    }
  } finally {
    await close();
  }
}, 60000);

it("preloads only the next route's code on link intent and reuses it on navigation", async () => {
  const { page, close } = await freshPage();
  try {
    const all: string[] = [];
    page.on("request", (request) => all.push(new URL(request.url()).pathname));
    await ready(page, `/h/${hubId}`);
    await page.waitForFunction(() => performance.getEntriesByName("app:document-ready").length > 0);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const fromCache = new Set<string>();
    const urls = new Map<string, string>();
    cdp.on("Network.requestWillBeSent", (event) => urls.set(event.requestId, event.request.url));
    cdp.on("Network.requestServedFromCache", (event) => {
      const url = urls.get(event.requestId);
      if (url) fromCache.add(new URL(url).pathname);
    });
    cdp.on("Network.responseReceived", (event) => {
      if (event.response.fromDiskCache) fromCache.add(new URL(event.response.url).pathname);
    });
    const intent: { path: string; rsc: boolean; type: string }[] = [];
    const record = (request: import("@playwright/test").Request) =>
      intent.push({
        path: new URL(request.url()).pathname,
        rsc: request.headers().rsc === "1",
        type: request.resourceType(),
      });
    page.on("request", record);
    const link = page.locator(`main a[href="/c/${sourceId}"]`).first();
    await link.hover();
    await browserExpect
      .poll(() => intent.some(({ path }) => /\/app\/c\/%5Bid%5D\/page-[\w-]+\.js$/.test(path)))
      .toBe(true);
    // Intent loads build assets only: no document, RSC payload, page or API read.
    expect(intent.every(({ path, rsc }) => path.startsWith("/_next/static/") && !rsc)).toBe(true);
    // Fetched once at idle or on the first intent, whichever comes first.
    const manifestPath = all.find((path) => path.includes("/route-chunks/"));
    expect(manifestPath).toBeDefined();
    const manifest = (await (await page.request.get(origin + manifestPath)).json()) as {
      routes: [string, string[]][];
    };
    const order = manifest.routes.map(([pattern]) => pattern);
    expect(order.indexOf("/about")).toBeLessThan(order.indexOf("/[handle]"));
    const chunk = intent.find(({ path }) => /\/app\/c\/%5Bid%5D\/page-/.test(path))?.path as string;
    page.off("request", record);
    const before = await page.evaluate(() => performance.timeOrigin);
    await link.click();
    await page.waitForURL(`${origin}/c/${sourceId}`);
    await browserExpect(page.locator(".doc-reader h1")).toBeVisible();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(before);
    // The navigation's script request for the page chunk is an HTTP cache hit.
    await browserExpect.poll(() => fromCache.has(chunk)).toBe(true);
  } finally {
    await close();
  }
});

it("marks only signed-out, fully rendered public pages for the edge cache", async () => {
  const edge = "public, max-age=0, s-maxage=60, stale-while-revalidate=60";
  const { page, close } = await freshPage();
  try {
    const policy = async (path: string) =>
      (await page.goto(origin + path, { waitUntil: "domcontentloaded" }))?.headers()[
        "cache-control"
      ];
    for (const path of [
      "/",
      "/about",
      "/discover",
      `/h/${hubId}`,
      `/h/${hubId}?sort=name`,
      `/c/${sourceId}`,
    ])
      expect(await policy(path)).toBe(edge);
    for (const path of [
      `/c/${sourceId}?k=not-a-token`,
      `/h/${hubId}?view=public`,
      "/capture",
      "/start",
      "/discover?q=compost",
    ])
      expect(await policy(path)).toContain("no-store");
    // A render whose primary read failed shows a 200 error notice: never shared.
    delayedDiscussion = {
      path: `/api/v1/collections/${sourceId}`,
      started: () => {},
      released: Promise.resolve(),
      fail: true,
    };
    try {
      expect(await policy(`/c/${sourceId}`)).toContain("no-store");
    } finally {
      delayedDiscussion = undefined;
    }
    expect(await policy(`/c/${sourceId}`)).toBe(edge);
    // Client-router payloads stay private even for public pages.
    const rsc: string[] = [];
    page.on("response", (response) => {
      if (response.request().headers().rsc === "1") rsc.push(response.headers()["cache-control"]);
    });
    await ready(page, "/about");
    await page.waitForFunction(() => performance.getEntriesByName("app:document-ready").length > 0);
    await page.locator('a[href="/discover"]').first().click();
    await page.waitForURL(`${origin}/discover`);
    await browserExpect.poll(() => rsc.length).toBeGreaterThan(0);
    expect(rsc.every((value) => value.includes("no-store"))).toBe(true);
    await page.context().addCookies([
      {
        name: "better-auth.session_token",
        value: cookie.split("=").slice(1).join("="),
        url: origin,
      },
    ]);
    for (const path of ["/", "/about", `/c/${sourceId}`])
      expect(await policy(path)).toContain("no-store");
  } finally {
    delayedDiscussion = undefined;
    await close();
  }
});
