import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readSecret } from "../../config/secret";

// A link-only collection's key (`?k=`): derived from its id and nonce with the server secret, never
// stored, so anyone who may read the collection can be shown the same link again and a database
// copy alone yields no keys. Reset link makes a new nonce; changing the setting keeps it, so Undo
// restores the same link. Rotating the server secret retires every link (ADR-0075).
const secret = () => readSecret("BETTER_AUTH_SECRET") ?? "dev-better-auth-secret";

export const newLinkNonce = () => randomBytes(16).toString("hex");

export function linkKey(collectionId: string, nonce: string): string {
  return createHmac("sha256", secret())
    .update(`collection-link-key:v1\0${collectionId}\0${nonce}`)
    .digest("base64url")
    .slice(0, 22);
}

/** The key works only while the collection is link-only. */
export function acceptsLinkKey(
  collection: { id: string; visibility: string; linkNonce: string | null },
  key: string | undefined,
): boolean {
  if (!key || collection.visibility !== "link" || !collection.linkNonce) return false;
  const want = Buffer.from(linkKey(collection.id, collection.linkNonce));
  const got = Buffer.from(key);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** What a reader sees: the key only while it opens the collection. */
export const visibleLinkKey = (collection: {
  id: string;
  visibility: string;
  linkNonce: string | null;
}) =>
  collection.visibility === "link" && collection.linkNonce
    ? linkKey(collection.id, collection.linkNonce)
    : null;
