import { maskVerificationOverrides } from "./verification-env";

/**
 * The environment the browser suite and the prototype comparison run the app in: test mode, captured
 * email, synthetic secrets and a queue namespace of its own.
 */
export function browserEnv(): Record<string, string | undefined> {
  return maskVerificationOverrides({
    ...process.env,
    NODE_ENV: "test",
    EMAIL_PROVIDER: "capture",
    SUPPORT_EMAIL: "support@example.com",
    WEB_SOURCE_SECRET: "browser-source-secret-synthetic-only-32-chars",
    SERVER_SECRET: "browser-test-secret-not-for-production",
    EMAIL_SUPPRESSION_SECRET: "browser-test-suppression-independent",
    QUEUE_NAMESPACE: `browser-${crypto.randomUUID()}`,
    REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6383",
    API_INTERNAL_ORIGIN: "http://server-origin-canary.invalid",
  });
}

/** A free loopback port, released for the caller to bind. */
export async function freePort(): Promise<number> {
  const reserved = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = reserved.port;
  await reserved.stop(true);
  return port as number;
}
