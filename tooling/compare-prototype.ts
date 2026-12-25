import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { browserEnv, freePort } from "./browser-env";
import { withTestDatabase } from "./test-database";

// The app against the approved prototype, screen by screen: each prototype screen and its app page,
// with the prototype's own data, at each width and theme; screenshots, measured landmarks, each
// component's resolved styles (the same tag and classes on both sides: corner, colours, type, size,
// spacing) and the differences, in a report. Popups the prototype draws only when opened aren't on
// either page: compare their rules in the stylesheets. Run locally with the prototype served (the prototype skill's
// server); infra as for the browser suite (`bun run infra:up`).
//
//   bun run compare:prototype [--only <route prefix>]... [--widths 1440,768,390]
//     [--themes light,dark] [--out <dir>] [--prototype <url>] [--skip-build] [--list]
//
// --list prints where each prototype screen maps in the app (or why it isn't compared yet) and stops.

const root = resolve(import.meta.dir, "..");
const { values } = parseArgs({
  options: {
    only: { type: "string", multiple: true, default: [] },
    widths: { type: "string", default: "1440,768,390" },
    themes: { type: "string", default: "light,dark" },
    out: { type: "string" },
    prototype: { type: "string", default: "http://localhost:8700/h-document/" },
    "skip-build": { type: "boolean", default: false },
    list: { type: "boolean", default: false },
  },
});
const base = values.prototype.endsWith("/") ? values.prototype : `${values.prototype}/`;
try {
  if (!(await fetch(`${base}index.html`, { signal: AbortSignal.timeout(3000) })).ok)
    throw new Error();
} catch {
  throw new Error(`The prototype is not served at ${base}; start it first`);
}
const themes = values.themes.split(",").map((t) => t.trim());
if (themes.some((t) => t !== "light" && t !== "dark"))
  throw new Error("--themes takes light and dark");
const widths = values.widths.split(",").map(Number);
if (widths.some((w) => !Number.isInteger(w) || w < 320))
  throw new Error("--widths takes whole pixels");
const out = resolve(values.out ?? (await mkdtemp(join(tmpdir(), "compare-prototype-"))));

let child: ReturnType<typeof Bun.spawn> | undefined;
const origin = `http://localhost:${await freePort()}`;
const env = {
  ...browserEnv(),
  // The ingress's origin, known before the app starts so sign-in registers its callback there.
  API_PUBLIC_ORIGIN: origin,
  WEB_ORIGIN: origin,
  COMPARE_OPTIONS: JSON.stringify({
    base,
    only: values.only,
    widths,
    themes,
    out,
    list: values.list,
  }),
};
async function run(cmd: string[], cwd: string) {
  child = Bun.spawn(cmd, { cwd, env, stdout: "inherit", stderr: "inherit" });
  const code = await child.exited;
  child = undefined;
  if (code) throw new Error(`${cmd.join(" ")} failed (${code})`);
}
if (!values["skip-build"]) await run(["bun", "run", "web:build"], root);
await withTestDatabase(
  async ({ url }) => {
    Object.assign(env, { DATABASE_URL: url });
    await run(["bunx", "prisma", "migrate", "deploy"], resolve(root, "apps/api"));
    await run(
      ["bun", "test", "--timeout", "1800000", "./test/browser/prototype-comparison.browser.ts"],
      resolve(root, "apps/api"),
    );
  },
  async () => {
    if (!child) return;
    child.kill();
    const timer = setTimeout(() => child?.kill("SIGKILL"), 3000);
    await child.exited;
    clearTimeout(timer);
  },
);
