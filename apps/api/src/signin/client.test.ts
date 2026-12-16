import { describe, expect, it } from "bun:test";
import { SignInClient, SignInRefused, SignInUnavailable } from "./client";

const visitor = { ip: "203.0.113.9", agent: "test" };

/** A client whose service answers `status` with `body` (or fails to answer). */
function answering(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return {
    client: new SignInClient({ serviceUrl: "http://s", key: "k".repeat(32) }, fetchFn),
    calls,
  };
}

describe("SignInClient", () => {
  it("sends the key, the visitor and the body", async () => {
    const { client, calls } = answering(200, { flow: "f", next: "choose" });
    await client.identify(visitor, "f", "a@example.com");
    expect(calls[0].url).toBe("http://s/v1/identify");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${"k".repeat(32)}`);
    expect(headers["X-Visitor-IP"]).toBe("203.0.113.9");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ flow: "f", email: "a@example.com" });
  });

  it("reads a refusal of the closed set as the person's, with its wait", async () => {
    const { client } = answering(429, { error: "too-many", retryAfter: 30 });
    const refused = await client.password(visitor, "f", "x").catch((e) => e);
    expect(refused).toBeInstanceOf(SignInRefused);
    expect(refused.reason).toBe("too-many");
    expect(refused.retryAfter).toBe(30);
  });

  it("reads the product's own key refused as unavailable, never the person's", async () => {
    const { client } = answering(401, { error: "not-allowed" });
    await expect(client.identify(visitor, "f", "a@example.com")).rejects.toBeInstanceOf(
      SignInUnavailable,
    );
  });

  it("refuses a step or a refusal outside the closed sets", async () => {
    await expect(
      answering(200, { flow: "f", next: "somewhere" }).client.identify(visitor, "f", "a@b.c"),
    ).rejects.toBeInstanceOf(SignInUnavailable);
    await expect(
      answering(400, { error: "something-new" }).client.identify(visitor, "f", "a@b.c"),
    ).rejects.toBeInstanceOf(SignInUnavailable);
  });

  it("reads a server failure, or no answer, as unavailable", async () => {
    await expect(
      answering(503, { error: "unavailable" }).client.identify(visitor, "f", "a@b.c"),
    ).rejects.toBeInstanceOf(SignInUnavailable);
    const down = new SignInClient({ serviceUrl: "http://s", key: "k".repeat(32) }, (async () => {
      throw new Error("refused");
    }) as unknown as typeof fetch);
    await expect(down.identify(visitor, "f", "a@b.c")).rejects.toBeInstanceOf(SignInUnavailable);
  });

  it("tells a set-up's step from a Settings change's empty answer", async () => {
    expect(await answering(200, {}).client.setupPassword(visitor, "f", "p", null)).toBeNull();
    const step = await answering(200, {
      flow: "f",
      next: "done",
      callbackUrl: "https://x",
    }).client.setupPassword(visitor, "f", "p", { givenName: "A", familyName: "B" });
    expect(step?.next).toBe("done");
  });
});
