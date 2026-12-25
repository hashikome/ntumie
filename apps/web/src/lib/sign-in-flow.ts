import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { safeReturn } from "./http";
import { isDraftPath } from "./validation";

/** Why someone is signing in: it decides the words, and what runs once they're in. */
const signInPurposes = ["sign-in", "first-link", "continue", "resume"] as const;
export type SignInPurpose = (typeof signInPurposes)[number];

/**
 * The web's side of a sign-in under way, sealed in its own cookie: the address, where it goes
 * after, and why. Auth's side (its flow, the PKCE verifier) is the API's `signin` cookie.
 */
export interface SignInFlow {
  intent: "sign-in" | "sign-up";
  email: string;
  returnTo: string;
  purpose: SignInPurpose;
  issued: number;
  /** When another code may be sent. */
  retryAt?: number;
  /** Names were given before the code (an invitation's card): set-up asks only how to sign in. */
  named?: boolean;
  /** An invitation's: the invited address is fixed, so no step offers to change it. */
  invited?: boolean;
  /** An account with a hub waits at the confirmed address: set-up says they'll find their hub. */
  waiting?: boolean;
}
const flowKey = (secret: string) => createHash("sha256").update(`web-sign-in:${secret}`).digest();
export function sealSignInFlow(flow: object, secret: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", flowKey(secret), iv);
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(flow)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
}

/** Opens any sealed value of this kind, or null; `lifetime` (ms) bounds its age. */
export function openSealed(
  raw: string | undefined,
  secret: string,
  lifetime: number,
  now = Date.now(),
): Record<string, unknown> | null {
  try {
    if (!raw || raw.length > 8192) return null;
    const bytes = Buffer.from(raw, "base64url"),
      decipher = createDecipheriv("aes-256-gcm", flowKey(secret), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(-16));
    const value = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString(),
    );
    if (
      typeof value !== "object" ||
      value === null ||
      !Number.isFinite(value.issued) ||
      value.issued > now ||
      now - value.issued > lifetime
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

/** A sign-in lasts as long as auth's flow (15 minutes), or 30 when it keeps a first link waiting. */
export function signInLifetime(returnTo: string) {
  return isDraftPath(returnTo) ? 1_800_000 : 900_000;
}

export function openSignInFlow(
  raw: string | undefined,
  secret: string,
  now = Date.now(),
): SignInFlow | null {
  const flow = openSealed(raw, secret, 1_800_000, now);
  if (
    !flow ||
    typeof flow.email !== "string" ||
    !["sign-in", "sign-up"].includes(flow.intent as string) ||
    typeof flow.returnTo !== "string" ||
    !signInPurposes.includes(flow.purpose as SignInPurpose) ||
    (flow.retryAt !== undefined && !Number.isFinite(flow.retryAt)) ||
    now - (flow.issued as number) > signInLifetime(flow.returnTo)
  )
    return null;
  return { ...(flow as unknown as SignInFlow), returnTo: safeReturn(flow.returnTo) };
}
