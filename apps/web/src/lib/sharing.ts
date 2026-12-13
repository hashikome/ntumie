import { safeDocumentReturn } from "./http";

export function sourcePath(path: string, query: Record<string, string | string[] | undefined>) {
  const url = new URL(path, "http://local.invalid");
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") url.searchParams.set(key, value);
  }
  return safeDocumentReturn(url.pathname + url.search);
}
