import { resolve } from "node:path";
import { browserEnv } from "./browser-env";
import { withTestDatabase } from "./test-database";

const root = resolve(import.meta.dir, "..");
let child: ReturnType<typeof Bun.spawn> | undefined;
const env = {
  ...browserEnv(),
  BUNDLE_SECRET_CANARY: "synthetic-server-secret-must-not-enter-client",
};
async function run(cmd: string[], cwd: string) {
  child = Bun.spawn(cmd, { cwd, env, stdout: "inherit", stderr: "inherit" });
  const code = await child.exited;
  child = undefined;
  if (code) throw new Error(`Browser verification command failed (${code})`);
}
await run(["bun", "run", "web:build"], root);
// Inspect emitted browser code, not server artifacts or source files.
const glob = new Bun.Glob("**/*.{js,html,json}");
let browserAssets = 0;
for await (const file of glob.scan(resolve(root, "apps/web/.next/static"))) {
  browserAssets += 1;
  const content = await Bun.file(resolve(root, "apps/web/.next/static", file)).text();
  if (
    [
      env.API_INTERNAL_ORIGIN,
      env.BUNDLE_SECRET_CANARY,
      env.SERVER_SECRET,
      env.WEB_SOURCE_SECRET,
    ].some((value) => content.includes(value))
  )
    throw new Error("Server canary leaked into browser bundle");
}
if (!browserAssets) throw new Error("Production browser assets are missing");
console.log("Production browser bundle excludes server canaries.");
await withTestDatabase(
  async ({ url }) => {
    Object.assign(env, { DATABASE_URL: url });
    await run(["bunx", "prisma", "migrate", "deploy"], resolve(root, "apps/api"));
    await run(
      [
        "bun",
        "test",
        "./test/browser/reading.browser.ts",
        "./test/browser/browser-diagnostics.browser.ts",
        ...process.argv.slice(2),
      ],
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
