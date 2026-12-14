import { collectionAddress, isPublicLinkHost, maxTagLength, maxTags } from "@ntumie/types";

// Browser-safe input checks shared by forms, form routes and client components.

const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && uuidPattern.test(value);

// A savable address on the public web (not localhost, a private or example
// name, or an IP number). Half-typed hosts like "https://exa" fail it too, so
// they are never sent for a title lookup.
export function publicHref(value: string, origin: string) {
  const href = captureUrl(value);
  return href !== null &&
    (collectionAddress(href, origin) || isPublicLinkHost(new URL(href).hostname))
    ? href
    : null;
}

// An address typed without its scheme gets https://, as Save a link accepts "garden.org/beds". A
// host's port ("garden.org:8080/beds", "localhost:3000") is not a scheme.
export function withScheme(value: string) {
  return value && !/^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(value)
    ? `https://${value}`
    : value;
}

// A tag as the editor makes it from what's typed: lowercase letters and digits of any script, each
// other run (spaces, punctuation, a leading #) one hyphen. The API keeps what it's sent, lowercased.
export function editorTag(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+/, "")
    .slice(0, maxTagLength)
    .replace(/-+$/, "");
}

// A savable link address: http(s), no credentials, no control characters,
// at most 2048 characters. Returns the parsed href or null.
export function captureUrl(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    [...value].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)
  )
    return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// "design, Reading list" → ["design", "Reading list"]. The API normalises and
// validates them; callers that must not send invalid tags use `parseTags`.
const splitTags = (value: string | null | undefined) =>
  (value ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
export const parseTags = (value: string | null | undefined) =>
  splitTags(value)
    .map((tag) => tag.slice(0, maxTagLength))
    .slice(0, maxTags);

// A waiting draft's address: Start a collection (/start/<id>) or a saved
// link (/capture/<id>). Signing in returns here and the draft is saved.
const draftAddress = /^\/(start|capture)\/([a-f0-9-]{36})$/;
export function draftId(path: string): string | undefined {
  return draftAddress.exec(path)?.[2];
}
export function isDraftPath(path: string): boolean {
  return draftAddress.test(path);
}
