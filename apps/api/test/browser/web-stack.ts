import { resolve } from "node:path";

// The production-shaped app the browser checks run against: one origin routing /api to Nest and the
// rest to the production web build.

const root = resolve(__dirname, "../../../..");

async function freePort(): Promise<number> {
  const reserved = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = reserved.port;
  await reserved.stop(true);
  return port as number;
}

/** Production-shaped path routing on one origin: /api reaches Nest, everything else Next. */
export function startIngress(port: number, upstreams: () => { api: string; web: string }) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(req, server) {
      const url = new URL(req.url);
      const { api, web } = upstreams();
      const upstream = url.pathname.startsWith("/api/") ? api : web;
      if (!upstream) return new Response("Starting", { status: 503 });
      const headers = new Headers(req.headers);
      headers.set("accept-encoding", "identity");
      headers.set("x-forwarded-for", server.requestIP(req)?.address ?? "127.0.0.1");
      headers.delete("x-web-read-source");
      try {
        return await fetch(upstream + url.pathname + url.search, {
          method: req.method,
          headers,
          redirect: "manual",
          body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.arrayBuffer(),
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        return new Response("Unavailable", { status: 503 });
      }
    },
  });
}

/** The production web build (`bun run web:build` first), served on a free port until stopped. */
export async function startWeb(apiOrigin: string, logs: string) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const web = Bun.spawn(["bun", "server.ts"], {
    cwd: resolve(root, "apps/web"),
    env: {
      ...process.env,
      NODE_ENV: "production",
      API_INTERNAL_ORIGIN: apiOrigin,
      WEB_PORT: String(port),
      WEB_TRUSTED_PROXY_CIDRS: "127.0.0.1",
    },
    stdout: Bun.file(resolve(logs, "web.log")),
    stderr: Bun.file(resolve(logs, "web-error.log")),
  });
  for (let attempt = 0; ; attempt++) {
    if (web.exitCode !== null) throw new Error("The web server exited before it was ready");
    try {
      if ((await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok) break;
    } catch {}
    if (attempt === 150) throw new Error("The web server did not become ready");
    await Bun.sleep(100);
  }
  return {
    origin,
    async stop() {
      web.kill();
      const timer = setTimeout(() => web.kill("SIGKILL"), 2000);
      await web.exited;
      clearTimeout(timer);
    },
  };
}
