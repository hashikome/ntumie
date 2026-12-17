import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookieName, cookieValue, SESSION_COOKIE, SIGN_IN_COOKIE } from "@ntumie/config/cookies";
import { publicOrigins } from "@ntumie/config/public-origins";
import { serverSecret } from "../config/secret";
import type { Prisma } from "../generated/prisma/client";

/**
 * Ntumie's own sessions, after a sign-in through auth's service (identity-sso.md, rule 3: sessions
 * stay local). The cookie carries a random token; the table keeps its hash. A session lasts 7 days
 * from its last renewal, and is renewed at most once a day while it is used. The row alone decides
 * that: the cookie keeps the browser's longest lifetime, because a renewal is mostly made by the
 * web server's reads, whose answers never reach the browser.
 */

const SESSION_MS = 7 * 86_400_000;
/** How long a proof lets the person change their sign-in: auth's own window for a flow. */
export const CHANGES_MS = 10 * 60_000;
/** The seal purpose of a session's change flow. */
export const CHANGE_FLOW = "session-change-flow";
const RENEW_AFTER_MS = 86_400_000;
/** The session cookie's lifetime: the most a browser keeps one (400 days); the row expires first. */
const SESSION_COOKIE_SECONDS = 400 * 86_400;

/** How the person proved themselves when the session began. */
export type SessionMethod = "passkey" | "password" | "authenticator" | "new-account";

type Db = Prisma.TransactionClient;

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Whether cookies take `Secure` and the `__Host-` prefix: the public origin is HTTPS. */
function secureCookies(env: Record<string, string | undefined> = process.env): boolean {
  return publicOrigins(env).authOrigin.startsWith("https://");
}

function cookie(name: string, value: string, maxAgeSeconds: number): string {
  const secure = secureCookies();
  return [
    `${cookieName(name, secure)}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function sessionCookie(token: string): string {
  return cookie(SESSION_COOKIE, token, SESSION_COOKIE_SECONDS);
}
export function clearSessionCookie(): string {
  return cookie(SESSION_COOKIE, "", 0);
}
export function signInCookie(value: string, maxAgeSeconds: number): string {
  return cookie(SIGN_IN_COOKIE, value, maxAgeSeconds);
}
/** The session token in a Cookie header, read only under the name this API sets. */
export function sessionToken(header: string | undefined | null): string | null {
  return cookieValue(header, SESSION_COOKIE, secureCookies());
}
/** The sealed sign-in flow in a Cookie header, read only under the name this API sets. */
export function signInFlow(header: string | undefined | null): string | null {
  return cookieValue(header, SIGN_IN_COOKIE, secureCookies());
}

/** The server's key, as the other sealed values use it (link keys, the outbox). */
function serverKey(purpose: string): Buffer {
  const secret = serverSecret();
  return createHash("sha256").update(`${purpose}:${secret}`).digest();
}

/** Seals a value with the server's key for one purpose (AES-256-GCM). */
export function seal(purpose: string, value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", serverKey(purpose), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** Opens a sealed value, or null when it isn't one of this purpose's. */
export function unseal(purpose: string, sealed: string): string | null {
  try {
    const bytes = Buffer.from(sealed, "base64url");
    if (bytes.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", serverKey(purpose), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** A new session for someone auth has just signed in; its token goes only into the cookie. */
export async function startSession(
  db: Db,
  input: {
    userId: string;
    method: SessionMethod;
    authSession: string;
    refreshToken: string;
    /** Auth's finished flow, kept for changes when the sign-in proved two things. */
    flow: string;
  },
  now = new Date(),
) {
  const proved = input.method !== "password";
  const token = randomBytes(32).toString("base64url");
  const session = await db.userSession.create({
    data: {
      userId: input.userId,
      tokenHash: tokenHash(token),
      method: input.method,
      authSession: input.authSession,
      refreshToken: seal("session-refresh", input.refreshToken),
      // A passkey or the authenticator proved the person just now; a password or a new account didn't.
      verifiedAt: input.method === "passkey" || input.method === "authenticator" ? now : null,
      // A passkey, the authenticator or a new account's set-up may change the sign-in for 10
      // minutes; a password alone never.
      ...(proved
        ? {
            changeFlow: seal(CHANGE_FLOW, input.flow),
            changesUntil: new Date(now.getTime() + CHANGES_MS),
          }
        : {}),
      expiresAt: new Date(now.getTime() + SESSION_MS),
    },
  });
  return { token, id: session.id };
}

/** Whose sessions count: an active account's, or one leaving Ntumie, which can only cancel or sign out. */
const sessionOwners = {
  active: { accountState: "active" },
  leaving: { accountState: "inactive", selfDeactivated: true },
} as const;

/**
 * The session a token names, renewed when a day has passed since it last was. Null for no session,
 * an ended or expired one, or a person whose account isn't `owner` (active, unless asked for the
 * session of someone leaving, which only cancelling the deletion and signing out read).
 */
export async function readSession(
  db: Db,
  token: string,
  now = new Date(),
  owner: keyof typeof sessionOwners = "active",
) {
  if (token.length > 128) return null;
  const session = await db.userSession.findFirst({
    where: {
      tokenHash: tokenHash(token),
      expiresAt: { gt: now },
      user: sessionOwners[owner],
    },
    select: { id: true, userId: true, expiresAt: true },
  });
  if (!session) return null;
  const renew = session.expiresAt.getTime() - now.getTime() < SESSION_MS - RENEW_AFTER_MS;
  if (renew)
    await db.userSession.updateMany({
      where: { id: session.id },
      data: { expiresAt: new Date(now.getTime() + SESSION_MS) },
    });
  return { userId: session.userId, sessionId: session.id };
}

/** Ends one session; auth's own is ended by the caller with what this returns. */
export async function endSession(db: Db, id: string) {
  const ended = await db.userSession.findUnique({ where: { id }, select: { authSession: true } });
  await db.userSession.deleteMany({ where: { id } });
  return ended?.authSession ?? null;
}
