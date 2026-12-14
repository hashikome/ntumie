import { describe, expect, it } from "bun:test";
import { collectionEditRequest } from "../src/lib/collection-edit-request";
import { formReply } from "../src/lib/http";

const id = "019a0000-0000-7000-8000-000000000001";
const form = (fields: Record<string, string>) => new URLSearchParams({ id, ...fields });

describe("the editor's form route", () => {
  it("adds a link typed without its scheme, as Save a link does", () => {
    expect(
      collectionEditRequest(form({ op: "link", url: " garden.org/beds ", position: "2" })),
    ).toEqual({
      path: `/api/v1/collections/${id}/resources/external`,
      method: "POST",
      body: { url: "https://garden.org/beds", position: 2 },
    });
    expect(
      collectionEditRequest(form({ op: "link", url: "http://garden.org/", position: "0" }))?.body,
    ).toEqual({ url: "http://garden.org/", position: 0 });
    for (const url of ["", "javascript:alert(1)", "https://user:pw@garden.org/"])
      expect(collectionEditRequest(form({ op: "link", url, position: "0" }))).toBeNull();
  });

  it("refuses what the editor never sends", () => {
    expect(collectionEditRequest(new URLSearchParams({ id: "nope", op: "link" }))).toBeNull();
    expect(collectionEditRequest(form({ op: "collection", title: " ", version: "3" }))).toBeNull();
    expect(collectionEditRequest(form({ op: "delete", impactToken: "short" }))).toBeNull();
    expect(collectionEditRequest(form({ op: "unknown" }))).toBeNull();
  });

  it("answers the script with the result, never the API's cookies", async () => {
    const ok = formReply({
      ok: true,
      data: { id },
      status: 200,
      setCookies: ["better-auth.session_token=secret"],
    } as Parameters<typeof formReply>[0]);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(await ok.json()).toEqual({ ok: true, data: { id } });
    const failed = formReply({
      ok: false,
      code: "version_conflict",
      status: 409,
      setCookies: ["better-auth.email_registration=; Max-Age=0"],
    } as Parameters<typeof formReply>[0]);
    expect(failed.status).toBe(409);
    expect(await failed.json()).toEqual({ ok: false, code: "version_conflict", status: 409 });
  });
});
