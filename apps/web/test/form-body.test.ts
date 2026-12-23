import { expect, it } from "bun:test";
import { readFormData } from "../src/lib/form-body";

const origin = "https://example.com";
function request(body: string, headers: Record<string, string> = {}) {
  return new Request(`${origin}/forms/import-rows`, {
    method: "POST",
    headers: { origin, "content-type": "application/x-www-form-urlencoded", ...headers },
    body,
  });
}
it("takes an import's selection of 5,000 links, which other forms refuse", async () => {
  const fields = new URLSearchParams({
    id: crypto.randomUUID(),
    version: "1",
    rowAction: "leave_out",
  });
  for (let i = 0; i < 5000; i++) fields.append("rowIds", crypto.randomUUID());
  expect(Buffer.byteLength(fields.toString())).toBeGreaterThan(200_000);
  const read = await readFormData(request(fields.toString()), origin, "import-rows");
  expect(read.toString()).toBe(fields.toString());
  await expect(readFormData(request(fields.toString()), origin, "profile")).rejects.toThrow("size");
});
it("keeps both form allowances bounded even when Content-Length understates the body", async () => {
  for (const [action, limit] of [
    ["import-rows", 262144],
    ["profile", 16384],
  ] as const) {
    expect(
      (await readFormData(request(`a=${"x".repeat(limit - 2)}`), origin, action)).get("a")?.length,
    ).toBe(limit - 2);
    await expect(
      readFormData(request(`a=${"x".repeat(limit)}`, { "content-length": "1" }), origin, action),
    ).rejects.toThrow("size");
  }
});
it("retains origin and encoding checks for import edits", async () => {
  for (const headers of [
    { origin: "https://elsewhere.example" },
    { "sec-fetch-site": "cross-site" },
    { "content-type": "application/json" },
  ])
    await expect(
      readFormData(
        request("a=b", Object.fromEntries(Object.entries(headers))),
        origin,
        "import-rows",
      ),
    ).rejects.toThrow();
});
