import { resolve } from "node:path";
import { requireFreePort } from "./dev-config";
import { withTestDatabase } from "./test-database";
import { maskVerificationOverrides } from "./verification-env";

const root = resolve(import.meta.dir, "..");
const allocated = process.argv.includes("--allocated");
const builtWeb = process.argv.includes("--built-web");
if (builtWeb) {
  const build = Bun.spawn(["bun", "run", "web:build"], {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (await build.exited) throw new Error("Production web build failed");
}
let child: ReturnType<typeof Bun.spawn> | undefined;
async function stop() {
  const current = child;
  if (!current) return;
  current.kill("SIGTERM");
  const timer = setTimeout(() => current.kill("SIGKILL"), 5000);
  await current.exited;
  clearTimeout(timer);
  child = undefined;
}
await withTestDatabase(async ({ url }) => {
  const api = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const web = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const apiPort = allocated ? 4004 : api.port,
    webPort = allocated ? 3004 : web.port;
  await api.stop(true);
  await web.stop(true);
  await Promise.all([requireFreePort(apiPort), requireFreePort(webPort)]);
  const env = maskVerificationOverrides({
    ...process.env,
    DATABASE_URL: url,
    PORT: String(apiPort),
    WEB_PORT: String(webPort),
    EMAIL_PROVIDER: "capture",
    SERVER_SECRET: "dev-loop-check-secret-synthetic-only",
    EMAIL_SUPPRESSION_SECRET: "dev-loop-check-suppression-independent",
    QUEUE_NAMESPACE: `dev-loop-${crypto.randomUUID()}`,
    REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6383",
  });
  // The allocated run tests actual defaults, rather than injecting target ports.
  if (allocated) {
    delete env.PORT;
    delete env.WEB_PORT;
  }
  const migration = Bun.spawn(["bunx", "prisma", "migrate", "deploy"], {
    cwd: `${root}/apps/api`,
    env,
    stdout: "ignore",
    stderr: "ignore",
  });
  if (await migration.exited) throw new Error("Dev fixture migration failed");
  await Bun.write("/tmp/w3-dev-loop.log", "");
  await Bun.write("/tmp/w3-dev-loop-errors.log", "");
  child = Bun.spawn(["bun", "tooling/dev.ts", ...(builtWeb ? ["--built-web"] : [])], {
    cwd: root,
    env,
    stdout: Bun.file("/tmp/w3-dev-loop.log"),
    stderr: Bun.file("/tmp/w3-dev-loop-errors.log"),
  });
  let ready = false;
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Dev orchestrator exited early");
    try {
      const response = await fetch(`http://ntumie.localhost:${webPort}/discover`, {
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok && (await response.text()).includes("No public collections yet.")) {
        ready = true;
        break;
      }
    } catch {}
    await Bun.sleep(250);
  }
  if (!ready) throw new Error("Dev web did not become ready");
  const landing = await fetch(`http://ntumie.localhost:${webPort}/`);
  const landingHtml = await landing.text();
  if (
    !landing.ok ||
    !landingHtml.includes("Good links belong together.") ||
    !landingHtml.includes('class="anatomy-figure"') ||
    !landingHtml.includes("Starting a kitchen garden")
  )
    throw new Error("Dev landing page must render its hero and the labelled sample collection");
  const signIn = await fetch(`http://127.0.0.1:${webPort}/sign-in`);
  if (!signIn.ok || !(await signIn.text()).includes('action="/forms/sign-in-email"'))
    throw new Error("Dev sign-in page did not render");
  const output = await Bun.file("/tmp/w3-dev-loop.log").text();
  if (!output.includes(`[web] Ready at http://ntumie.localhost:${webPort}`))
    throw new Error("Dev web did not announce its ready URL");
  const direct = await fetch(`http://ntumie.localhost:${apiPort}/api/v1/discover`, {
    headers: { Origin: `http://ntumie.localhost:${webPort}` },
  });
  if (
    !direct.ok ||
    (await direct.json()).data.length !== 0 ||
    direct.headers.get("access-control-allow-origin") !== `http://ntumie.localhost:${webPort}`
  )
    throw new Error("Direct API read or exact-origin CORS failed");
  const removed = await fetch(`http://ntumie.localhost:${webPort}/api/v1/discover`);
  if (removed.status !== 404) throw new Error("Web still handles API paths");
  // A native sign-in post is answered on the allocated web origin, whether the sign-in service is
  // there (the next card) or not (the same card, saying so).
  const startEmail = await fetch(`http://ntumie.localhost:${webPort}/forms/sign-in-email`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: `http://ntumie.localhost:${webPort}` },
    body: new URLSearchParams({ email: "local-ports@example.com", returnTo: "/settings" }),
  });
  const destination = new URL(
    startEmail.headers.get("location") ?? "",
    `http://ntumie.localhost:${webPort}`,
  );
  if (
    startEmail.status !== 303 ||
    destination.origin !== `http://ntumie.localhost:${webPort}` ||
    !destination.pathname.startsWith("/sign-in")
  )
    throw new Error("Native sign-in did not redirect on the allocated web origin");
  const card = await fetch(destination, {
    headers: {
      Cookie: startEmail.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; "),
    },
  });
  if (!card.ok || !(await card.text()).includes('action="/forms/'))
    throw new Error("Native sign-in's next card did not render after the redirect");

  await stop();
  for (const port of [apiPort, webPort]) {
    try {
      await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(500) });
      throw new Error(`Owned dev process still serves ${port}`);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Owned dev")) throw e;
    }
  }
  console.log(
    `Local ${builtWeb ? "production web" : "dev"} loop passed on ${webPort}/${apiPort}: API/worker/web scripts, ready URL, landing, native sign-in redirect, direct API, CORS, absent rewrite and shutdown.`,
  );
}, stop);
