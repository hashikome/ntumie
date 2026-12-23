/** A country as Cloudflare names it (two letters), or null for none, unknown (XX) or Tor (T1). */
export function visitorCountry(value: string | string[] | undefined | null): string | null {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : null;
}
