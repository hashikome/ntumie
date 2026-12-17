import { isUUID } from "class-validator";

/** The collection a pasted link (…/c/<id>, any host) or a bare ID names; null for anything else. */
export function collectionIdIn(text: string): string | null {
  const q = text.trim();
  if (isUUID(q)) return q.toLowerCase();
  let path = q;
  try {
    path = new URL(q, "http://link.invalid").pathname;
  } catch {
    return null;
  }
  const id = /^\/c\/([0-9a-f-]{36})\/?$/i.exec(path)?.[1];
  return id && isUUID(id) ? id.toLowerCase() : null;
}
