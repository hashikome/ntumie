import { afterAll, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { type Browser, chromium } from "@playwright/test";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/app.setup";
import { PrismaService } from "../../src/database/prisma.service";
import { GravatarService } from "../../src/modules/avatars/gravatar.service";
import { compare, type Landmarks, type Mapped, mapRoute, measure } from "./prototype-compare";
import { loadPrototypeData, seedPrototype } from "./prototype-seed";
import { startIngress, startWeb } from "./web-stack";

// Run by tooling/compare-prototype.ts (under `bun test`, which the sign-in fixture needs) on a test database:
// the app as the browser suite starts it, the prototype's data, then each screen side by side.

const options = JSON.parse(process.env.COMPARE_OPTIONS ?? "{}") as {
  base: string;
  only: string[];
  widths: number[];
  themes: ("light" | "dark")[];
  out: string;
  /** Only print where each screen maps, without opening any. */
  list: boolean;
};

let app: INestApplication | undefined;
let ingress: ReturnType<typeof startIngress> | undefined;
let web: Awaited<ReturnType<typeof startWeb>> | undefined;
let browser: Browser | undefined;
afterAll(async () => {
  await browser?.close();
  await web?.stop();
  await ingress?.stop(true);
  app?.getHttpServer().closeAllConnections();
  await app?.close();
});

/** Prototype routes in the order each person first sees them (its `nav`), from the page itself. */
async function prototypeRoutes(): Promise<string[]> {
  const page = await (browser as Browser).newPage();
  await page.addInitScript(() => {
    let real: (config: unknown) => unknown;
    Object.defineProperty(window, "proto", {
      configurable: true,
      get: () => (config: unknown) => {
        (window as unknown as { protoConfig: unknown }).protoConfig = config;
        return real(config);
      },
      set: (value) => {
        real = value;
      },
    });
  });
  await page.goto(`${options.base}index.html?embed=1`, { waitUntil: "load" });
  const routes = await page.evaluate(() => {
    const config = (
      window as unknown as {
        protoConfig: { personas: unknown[]; nav: (p: unknown) => [string, string][] };
      }
    ).protoConfig;
    return config.personas.flatMap((p) => config.nav(p).map(([, route]) => route));
  });
  await page.close();
  return routes;
}

const quiet =
  "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";

async function open(
  url: string,
  width: number,
  settle: (page: import("@playwright/test").Page) => Promise<void>,
  cookies: { name: string; value: string; url: string }[] = [],
) {
  const context = await (browser as Browser).newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 1,
  });
  if (cookies.length) await context.addCookies(cookies);
  const page = await context.newPage();
  page.setDefaultNavigationTimeout(30000);
  const response = await page.goto(url, { waitUntil: "load" });
  await page.addStyleTag({ content: quiet });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return { page, status: response?.status() ?? 0, close: () => context.close() };
}

test(
  "the app against the approved prototype",
  async () => {
    const origin = process.env.WEB_ORIGIN as string;
    const data = await loadPrototypeData(options.base);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GravatarService)
      .useValue({ resolve: async () => null })
      .compile();
    app = module.createNestApplication({ bodyParser: false, logger: false });
    configureApp(app);
    await app.listen(0, "127.0.0.1");
    const apiOrigin = await app.getUrl();
    await mkdir(options.out, { recursive: true });
    web = await startWeb(apiOrigin, options.out);
    const webOrigin = web.origin;
    ingress = startIngress(Number(new URL(origin).port), () => ({
      api: apiOrigin,
      web: webOrigin,
    }));
    const prisma = app.get(PrismaService);
    const seeded = await seedPrototype(app.getHttpServer(), prisma, data, origin);

    browser = await chromium.launch({ channel: "chromium", args: ["--no-sandbox"] });
    const all = (await prototypeRoutes()).map((route) => mapRoute(route, seeded));
    const chosen = all.filter(
      (m) => !options.only.length || options.only.some((p) => m.route.startsWith(p)),
    );
    const unmapped = chosen.filter((m): m is Extract<Mapped, { reason: string }> => "reason" in m);
    const report: unknown[] = [];
    if (options.list)
      for (const m of chosen)
        console.log(`  ${m.route} → ${"reason" in m ? `(${m.reason})` : m.path}`);
    for (const mapped of options.list ? [] : chosen) {
      if ("reason" in mapped) continue;
      for (const theme of options.themes)
        for (const width of options.widths) {
          // Every screen loads from one address: start each with a fresh request budget, as the suite does.
          await prisma.requestBudget.deleteMany();
          const name = `${mapped.route.replaceAll("/", "_")}-${width}-${theme}`;
          const proto = await open(
            `${options.base}index.html?embed=1&theme=${theme}#${mapped.route}`,
            width,
            (page) => page.waitForTimeout(1500),
          );
          const session = seeded.sessions[mapped.persona];
          const cookies = [
            ...(session ? [{ name: "session", value: session, url: origin }] : []),
            { name: "appearance", value: theme, url: origin },
          ];
          const ours = await open(
            origin + mapped.path,
            width,
            (page) => page.waitForTimeout(500),
            cookies,
          );
          const protoMarks: Landmarks = await measure(proto.page);
          const appMarks: Landmarks = await measure(ours.page);
          await proto.page.screenshot({
            path: join(options.out, `${name}-prototype.png`),
            fullPage: true,
          });
          await ours.page.screenshot({
            path: join(options.out, `${name}-app.png`),
            fullPage: true,
          });
          await proto.close();
          await ours.close();
          const result = compare(protoMarks, appMarks);
          // A failed or redirected page is compared against the wrong screen: say so first.
          if (ours.status >= 400 || appMarks.url !== mapped.path)
            result.differences.unshift({
              what: "app page",
              prototype: mapped.path,
              app: `${appMarks.url} (${ours.status})`,
            });
          report.push({
            route: mapped.route,
            path: mapped.path,
            landed: appMarks.url,
            width,
            theme,
            ...result,
            prototype: protoMarks,
            app: appMarks,
          });
          console.log(`\n${mapped.route} → ${appMarks.url} (${width}px, ${theme})`);
          for (const d of result.differences)
            console.log(
              `  ${d.what}: prototype ${JSON.stringify(d.prototype)}, app ${JSON.stringify(d.app)}`,
            );
          for (const run of result.text.changed)
            console.log(
              `  words: prototype ${JSON.stringify(run.prototype)}, app ${JSON.stringify(run.app)}`,
            );
          if (result.text.numbersOnly.length)
            console.log(
              `  ${result.text.numbersOnly.length} differences only in numbers (the data's)`,
            );
        }
    }
    if (unmapped.length) {
      console.log("\nNot compared:");
      for (const m of unmapped) console.log(`  ${m.route}: ${m.reason}`);
    }
    await writeFile(
      join(options.out, "report.json"),
      JSON.stringify({ unmapped, screens: report }, null, 2),
    );
    console.log(`\nScreenshots and report.json: ${options.out}`);
  },
  30 * 60 * 1000,
);
