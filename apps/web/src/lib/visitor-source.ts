import { refreshSourceAttribution } from "../../server/source";

// Input must be server request headers stamped by apps/web/server.ts, never
// browser form fields. The API independently verifies the signatures.
/** A country as Cloudflare names it (two letters), or null for none, unknown (XX) or Tor (T1). */
export function visitorCountry(value: string | string[] | undefined | null): string | null {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : null;
}

export function visitorHeaders(incoming: Headers, outgoing: HeadersInit, secret: string): Headers {
  const headers = new Headers(outgoing);
  const country = visitorCountry(incoming.get("x-visitor-country"));
  if (country) headers.set("x-visitor-country", country);
  for (const purpose of ["read", "form"] as const) {
    const name = `x-web-${purpose}-source`;
    const proof = incoming.get(name);
    if (!proof) throw new Error("Web server source attribution is missing");
    headers.set(name, refreshSourceAttribution(proof, secret, purpose));
  }
  return headers;
}
