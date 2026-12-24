import { afterAll, beforeAll } from "bun:test";
import { publicOrigins } from "@ntumie/config/public-origins";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import type { App } from "supertest/types";
import { PrismaClient } from "../../src/generated/prisma/client";
import { ensurePersonalHub } from "../../src/modules/hubs/hub-onboarding";
import { startSignInFake, totpCode } from "./signin-fake";

// Every suite signs in through the real routes against the stand-in for auth's sign-in service.
// It starts before any suite boots the app, unless a runner already gave one (SIGNIN_URL).
const settings = {
  key: "test-signin-key-at-least-32-characters",
  clientId: "test-client",
  clientSecret: "test-client-secret",
  redirectUri: `${publicOrigins(process.env).authOrigin}/api/v1/auth/callback`,
};
// Registered on import, so it runs before the importing suite's own beforeAll boots the app.
let fake: Awaited<ReturnType<typeof startSignInFake>> | undefined;
beforeAll(async () => {
  if (process.env.SIGNIN_URL) return;
  fake = await startSignInFake(settings);
  Object.assign(process.env, {
    SIGNIN_URL: fake.url,
    SIGNIN_ISSUER: fake.url,
    SIGNIN_KEY: settings.key,
    SIGNIN_CLIENT_ID: settings.clientId,
    SIGNIN_CLIENT_SECRET: settings.clientSecret,
  });
});
afterAll(() => fake?.stop());

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** The headers of a request from the web with this session: its cookie and the web's origin. */
export function withSession(token: string) {
  return { Cookie: `session=${token}`, Origin: publicOrigins(process.env).webOrigin };
}

/** The session cookie a response set, or null. */
export function sessionFrom(response: { headers: Record<string, unknown> }): string | null {
  const cookies = (response.headers["set-cookie"] ?? []) as string[];
  const found = cookies.find((c) => c.startsWith("session=") && !c.startsWith("session=;"));
  return found ? found.slice("session=".length).split(";")[0] : null;
}

export interface SignedIn {
  id: string;
  email: string;
  /** They had chosen to leave: the session reads only their scheduled deletion. */
  leaving: boolean;
  /** The session cookie's value; send it with `withSession`. */
  token: string;
}

type SignInOptions = { plan?: "free" | "premium"; authenticator?: boolean; proved?: boolean };

/**
 * The person's sessions last proved them at `at` (Confirm it's you): now, or a moment more than 10
 * minutes ago, when the actions that ask Confirm it's you are refused again.
 */
export async function provedAt(userId: string, at = new Date()) {
  await prisma.userSession.updateMany({ where: { userId }, data: { verifiedAt: at } });
}
export const lapsed = () => new Date(Date.now() - 11 * 60_000);

// Accounts start on the free plan; `plan: "premium"` is for suites whose owners make private
// collections (premium; set in the database, as no plans are sold yet).
export async function setPlan(userId: string, plan: "free" | "premium") {
  await prisma.user.update({ where: { id: userId }, data: { plan } });
}

/**
 * Signs a person in with a password through Ntumie's routes: their account at auth is made first
 * (both names from `name`), so the first sign-in makes the Ntumie person, as a new account would.
 * `authenticator` adds the authenticator as the second step, which proves the session as a passkey
 * would; `proved` stands for a Confirm it's you just now. Either lets the session take the actions
 * that ask Confirm it's you first (sessions/proof.ts) for 10 minutes.
 */
export async function signIn(
  server: App,
  input: { email: string; name?: string },
  options: SignInOptions = {},
): Promise<SignedIn> {
  const [givenName, ...rest] = (input.name ?? "").trim().split(/\s+/);
  const names = givenName && rest.length ? { givenName, familyName: rest.join(" ") } : {};
  const password = "a fixture password, long enough";
  const added = await fetch(`${process.env.SIGNIN_URL}/_fake/accounts`, {
    method: "POST",
    body: JSON.stringify({ email: input.email, password, totp: options.authenticator, ...names }),
  });
  if (!added.ok) throw new Error(`The stand-in refused the account: ${added.status}`);
  const { totpSecret } = (await added.json()) as { totpSecret: string | null };
  const started = await request(server)
    .post("/api/v1/auth/sign-in")
    .send({ email: input.email })
    .expect(200);
  const flow = ((started.headers["set-cookie"] ?? []) as unknown as string[])
    .find((c) => c.startsWith("signin="))
    ?.split(";")[0];
  if (!flow) throw new Error("Expected the sign-in flow cookie");
  let done = await request(server)
    .post("/api/v1/auth/password")
    .set("Cookie", flow)
    .send({ password })
    .expect(200);
  // With the authenticator as the second step, the session counts as recently proved.
  if (done.body.data.step === "totp" && totpSecret) {
    const next = ((done.headers["set-cookie"] ?? []) as unknown as string[])
      .find((c) => c.startsWith("signin="))
      ?.split(";")[0];
    done = await request(server)
      .post("/api/v1/auth/totp")
      .set("Cookie", next ?? flow)
      .send({ code: totpCode(totpSecret) })
      .expect(200);
  }
  const token = sessionFrom(done);
  const id = done.body.data.done?.userId as string | undefined;
  if (!token || !id) throw new Error("Expected a session");
  // A one-word name is set as the display name, as a person would choose it.
  if (givenName && !rest.length)
    await prisma.user.update({ where: { id }, data: { name: givenName } });
  if (options.plan) await setPlan(id, options.plan);
  if (options.proved) await provedAt(id);
  return {
    id,
    email: input.email.toLowerCase(),
    token,
    leaving: done.body.data.done?.leaving === true,
  };
}

// Explicit fixture for scenarios that start with an existing publishing hub.
// Ordinary sign-in stays hubless; identity/first-save suites use it directly.
export async function signInHubOwner(
  server: App,
  input: { email: string; name?: string },
  options: SignInOptions = {},
): Promise<SignedIn> {
  const signedIn = await signIn(server, input, options);
  await ensurePersonalHub(prisma, signedIn.id);
  return signedIn;
}
