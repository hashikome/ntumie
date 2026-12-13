// The one link-key transport contract: the x-link-key header, with the browser-friendly ?k= query
// as fallback (a link-only collection's address). Every controller resolves it here.
export function linkKeyFrom(
  headerKey: string | undefined,
  req?: { query: Record<string, unknown> },
): string | undefined {
  const key = headerKey ?? req?.query.k;
  return typeof key === "string" ? key : undefined;
}
