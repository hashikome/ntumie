import { describe, expect, it } from "bun:test";
import { webServerConfig } from "@ntumie/config/web-server";
import {
  authCookies,
  permalink,
  postJson,
  readJson,
  routeHandle,
  routeSegment,
  safePath,
  safeReturn,
  sessionCookie,
  submitForm,
} from "../src/lib/http";

describe("web HTTP boundary", () => {
  it("keeps the reader's view through sign-in and drops what it doesn't know", () => {
    const id = "019a0000-0000-7000-8000-000000000001";
    const base = `/c/${id}`;
    const destination = `${base}?k=token&view=compact&q=soil&focus=1&tag=planning&tag=soil`;
    expect(safeReturn(destination)).toBe(destination);
    expect(safeReturn(`${base}?item=${id}&unexpected=value`)).toBe(base);
    expect(safeReturn(`${base}?q=${"x".repeat(201)}`)).toBe(base);
  });
  it("keeps a waiting collection invitation through sign-in", () => {
    expect(safeReturn("/c/invite/continue")).toBe("/c/invite/continue");
    // A hub's public page, by handle or ID: a reader who reported it comes back to it.
    expect(safeReturn("/@seed-swap")).toBe("/@seed-swap");
    expect(safeReturn("/h/01a286b0-0bf9-7618-a19c-4d5fd1c8e6dd")).toBe(
      "/h/01a286b0-0bf9-7618-a19c-4d5fd1c8e6dd",
    );
    expect(safeReturn("/@x")).toBe("/");
    expect(safeReturn("/c/invite/continue?token=x")).toBe("/c/invite/continue");
    expect(safeReturn("/invitations/accept/continue?token=x")).toBe("/invitations/accept/continue");
    expect(safeReturn("/c/invite/elsewhere")).toBe("/");
  });
  it("returns to Your home's sections and Start a hub after sign-in", () => {
    for (const path of ["/home", "/home/recent", "/home/shared", "/home/saved", "/hubs/new"])
      expect(safeReturn(path)).toBe(path);
    expect(safeReturn("/home/elsewhere")).toBe("/");
    expect(safeReturn("/hub")).toBe("/");
  });
  it("returns to Manage › Access and Manage › Comments with their filters", () => {
    const id = "019a0000-0000-7000-8000-000000000001";
    for (const path of ["/manage/access", `/manage/access/${id}`, "/manage/comments"])
      expect(safeReturn(path)).toBe(path);
    expect(safeReturn(`/manage/comments?collection=${id}&state=hidden&cursor=x`)).toBe(
      `/manage/comments?collection=${id}&state=hidden`,
    );
    expect(safeReturn("/manage/comments?state=deleted")).toBe("/manage/comments");
    expect(safeReturn("/manage/access/elsewhere")).toBe("/");
  });
  it("submits native form enhancements with bounded same-origin requests and safe errors", async () => {
    const body = new URLSearchParams({ displayName: "Draft" });
    const success = await submitForm("/forms/profile-save", body, (async (
      url: string | URL | Request,
      options?: RequestInit,
    ) => {
      expect(url).toBe("/forms/profile-save");
      expect(options?.credentials).toBe("same-origin");
      expect(options?.redirect).toBe("error");
      expect(options?.cache).toBe("no-store");
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      expect(options?.body).toBe(body);
      return Response.json({ ok: true, data: { displayName: "Draft" } });
    }) as unknown as typeof fetch);
    expect(success).toEqual({ ok: true, data: { displayName: "Draft" } });
    const failed = await submitForm("/forms/profile-save", body, (async () =>
      Response.json(
        { ok: false, code: "handle_unavailable" },
        { status: 400 },
      )) as unknown as typeof fetch);
    expect(failed).toMatchObject({ ok: false, code: "handle_unavailable", status: 400 });
    const malformed = await submitForm(
      "/forms/profile-save",
      body,
      (async () => new Response("sign-in HTML")) as unknown as typeof fetch,
    );
    expect(malformed.ok).toBe(false);
    await expect(submitForm("/forms/../../external", body)).rejects.toThrow("Invalid form path");
  });
  it("decodes literal hub prefixes once without accepting encoded separators or unrelated routes", () => {
    expect(routeHandle(routeSegment("%40reader"))).toBe("reader");
    expect(routeHandle(routeSegment("@reader"))).toBe("reader");
    for (const segment of [
      "reader",
      "%2540reader",
      "%40reader%2Fother",
      "%40reader%5Cother",
      "%40ab",
      "%",
    ]) {
      expect(routeHandle(routeSegment(segment))).toBeUndefined();
    }
  });
  it("only forwards session cookies and keeps shared links explicit", () => {
    expect(sessionCookie("other=secret; session=proof; signin=flow; tracking=secret")).toBe(
      "session=proof",
    );
    expect(sessionCookie("__Host-session=proof; session=")).toBe("__Host-session=proof");
    expect(authCookies("a=1; __Host-signin=flow; session=proof; sessions=x")).toBe(
      "__Host-signin=flow; session=proof",
    );
    expect(permalink("id")).toBe("/c/id");
    expect(permalink("id", "a&b")).toBe("/c/id?k=a%26b");
  });
  it("refuses upstream URL injection and invalid production origins", () => {
    for (const path of ["//evil.test/api/v1/a", "/api/v1/../../evil", "/api/v1/a\\b"])
      expect(() => safePath(path as `/api/v1/${string}`)).toThrow();
    for (const origin of [
      "https://secret@example.com",
      "https://fixture-links.dev/path",
      "file:///etc/passwd",
    ])
      expect(() => webServerConfig({ API_INTERNAL_ORIGIN: origin })).toThrow();
    expect(() => webServerConfig({ NODE_ENV: "production" })).toThrow();
  });
  it("bounds body reads, refuses redirects and never reflects remote errors", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const path = new URL(req.url).pathname;
        if (path === "/redirect") return Response.redirect("https://fixture-links.dev");
        if (path === "/slow")
          return new Response(
            new ReadableStream({
              start(c) {
                c.enqueue(new TextEncoder().encode('{"data":'));
              },
              cancel() {},
            }),
            { headers: { "content-type": "application/json" } },
          );
        return Response.json(
          { error: { code: "made_up", message: "SECRET" } },
          { status: 429, headers: { "Retry-After": "2" } },
        );
      },
    });
    try {
      expect(await readJson(`${server.url}slow`, { timeout: 50 })).toMatchObject({
        ok: false,
        code: "request_timeout",
      });
      expect(await readJson(`${server.url}redirect`, { timeout: 500 })).toMatchObject({
        ok: false,
      });
      const failure = await readJson(`${server.url}error`, { timeout: 500 });
      expect(failure).toMatchObject({ ok: false, code: "unavailable", retryAfter: 2 });
      expect(JSON.stringify(failure)).not.toContain("SECRET");
    } finally {
      await server.stop(true);
    }
  });
});

it("restricts post-login returns to local documents without authentication loops", async () => {
  const { safeReturn, safeDocumentReturn } = await import("../src/lib/http");
  for (const input of [
    "https://evil.test/",
    "//evil.test/",
    "/\\evil.test/",
    "/%2f%2fevil.test/",
    "/sign-in?returnTo=/manage",
    "/forms/operation",
    "/\n/evil.test/",
    "/@reader//evil.test",
    "/@reader/%2fexample",
  ])
    expect(safeReturn(input)).toBe("/");
  expect(safeDocumentReturn("/sign-in/code?notice=sent")).toBe("/sign-in/code?notice=sent");
  expect(safeDocumentReturn("//evil.test")).toBe("/");
  expect(safeDocumentReturn("/forms/theme")).toBe("/");
  expect(safeReturn("/manage/accounts/019f0000-0000-7000-8000-000000000001")).toBe(
    "/manage/accounts/019f0000-0000-7000-8000-000000000001",
  );
  expect(safeReturn("/c/019f0000-0000-7000-8000-000000000001")).toBe(
    "/c/019f0000-0000-7000-8000-000000000001",
  );
  expect(
    safeReturn("/c/01990000-0000-7000-8000-000000000001?k=abc_123&returnTo=https://evil.test"),
  ).toBe("/c/01990000-0000-7000-8000-000000000001?k=abc_123");
  expect(safeReturn("/c/01990000-0000-7000-8000-000000000001?k=bad%26token")).toBe(
    "/c/01990000-0000-7000-8000-000000000001",
  );
  const tracked =
    "/c/019f0000-0000-7000-8000-000000000001?via=019f0000-0000-7000-8000-000000000002";
  expect(safeReturn(`${tracked}&next=https://evil.test`)).toBe(tracked);
  expect(safeReturn(safeReturn(tracked))).toBe(tracked);
  expect(safeReturn("/c/01990000-0000-7000-8000-000000000001?via=invalid")).toBe(
    "/c/01990000-0000-7000-8000-000000000001",
  );
  expect(
    safeReturn(
      "/c/01990000-0000-7000-8000-000000000001?k=abc_123&compose=comment&next=https://evil.test",
    ),
  ).toBe("/c/01990000-0000-7000-8000-000000000001?k=abc_123&compose=comment#comment-composer");
  expect(safeReturn("/c/01990000-0000-7000-8000-000000000001?compose=anything#other")).toBe(
    "/c/01990000-0000-7000-8000-000000000001",
  );
  expect(safeReturn(safeReturn("/c/01990000-0000-7000-8000-000000000001?compose=comment"))).toBe(
    "/c/01990000-0000-7000-8000-000000000001?compose=comment#comment-composer",
  );
  for (const origin of [
    "https://secret@example.test",
    "https://example.test/path",
    "file:///tmp/test",
  ])
    expect(() =>
      webServerConfig({ WEB_SOURCE_SECRET: "s".repeat(32), API_PUBLIC_ORIGIN: origin }),
    ).toThrow();
});

it("drops retired Manage scopes from sign-in returns", async () => {
  const { safeReturn } = await import("../src/lib/http");
  expect(safeReturn("/manage/holds?scope=hub&hubId=someone-else")).toBe("/manage/holds");
  expect(safeReturn("/manage/collections")).toBe("/");
  expect(safeReturn("/manage/reports")).toBe("/manage/reports");
  expect(safeReturn("/manage/reports/hub/019f0000-0000-7000-8000-000000000001")).toBe(
    "/manage/reports/hub/019f0000-0000-7000-8000-000000000001",
  );
  expect(safeReturn("/manage/reports/user/019f0000-0000-7000-8000-000000000001")).toBe("/");
  expect(safeReturn("/manage/audit?scope=hub")).toBe("/manage/audit");
  expect(safeReturn("/manage/team?scope=hub")).toBe("/manage/team");
});

it("keeps only Settings' own pages in sign-in return paths, with no query", async () => {
  const { safeReturn } = await import("../src/lib/http");
  for (const path of ["/manage/content", "/manage/hub", "/manage/accounts"])
    expect(safeReturn(path)).toBe(path);
  for (const path of ["/settings/account", "/settings/security", "/settings/leave"])
    expect(safeReturn(path)).toBe(path);
  expect(safeReturn("/settings/security?change=email&next=https://evil.test")).toBe(
    "/settings/security",
  );
  expect(safeReturn("/settings/unknown")).not.toBe("/settings/unknown");
  expect(safeReturn("/manage/analytics?scope=service")).toBe("/manage/analytics");
});

it("returns Manage access to its collection through sign-in, carrying nothing foreign", async () => {
  const { safeReturn } = await import("../src/lib/http");
  const id = "019f0000-0000-7000-8000-000000000001";
  const collection = `/c/${id}`;
  expect(safeReturn(collection)).toBe(collection);
  expect(safeReturn(`${collection}?notice=access-changed&next=https://evil.test`)).toBe(collection);
  // The owner's access page is gone (Manage access is a popup); its address returns home.
  expect(safeReturn(`${collection}/access`)).toBe("/");
  // The share page is gone; its old addresses return home.
  expect(safeReturn(`/share?kind=collection&id=${id}`)).toBe("/");
});

it("separates public backend callbacks from web destinations and private transport", () => {
  const config = webServerConfig({
    API_PUBLIC_ORIGIN: "http://localhost:4004",
    WEB_ORIGIN: "http://localhost:3004",
    API_INTERNAL_ORIGIN: "http://127.0.0.1:4004",
    WEB_SOURCE_SECRET: "s".repeat(32),
  });
  expect(config.authOrigin).toBe("http://localhost:4004");
  expect(config.publicOrigin).toBe("http://localhost:3004");
  expect(config.apiOrigin).toBe("http://127.0.0.1:4004");
  for (const web of [
    "http://foreign.test",
    "https://localhost:3004",
    "http://localhost:3004/path",
    "null",
  ])
    expect(() => webServerConfig({ WEB_ORIGIN: web, WEB_SOURCE_SECRET: "s".repeat(32) })).toThrow();
});

it("defaults local origins to allocated host ports and retains explicit container origins", () => {
  const local = webServerConfig({ WEB_SOURCE_SECRET: "s".repeat(32) });
  expect(local.authOrigin).toBe("http://ntumie.localhost:4004");
  expect(local.publicOrigin).toBe("http://ntumie.localhost:3004");
  expect(local.apiOrigin).toBe("http://127.0.0.1:4004");
  const production = webServerConfig({
    NODE_ENV: "production",
    API_PUBLIC_ORIGIN: "https://app.example.org",
    API_INTERNAL_ORIGIN: "http://api:4000",
    WEB_SOURCE_SECRET: "s".repeat(32),
  });
  expect(production.authOrigin).toBe("https://app.example.org");
  expect(production.publicOrigin).toBe("https://app.example.org");
  expect(production.apiOrigin).toBe("http://api:4000");
});

it("forwards only a sign-in's end on a failed step, never a session", async () => {
  const original = globalThis.fetch;
  const ended = "signin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
  globalThis.fetch = (async () =>
    Response.json(
      { error: { code: "sign_in_too_many" } },
      {
        status: 429,
        headers: [
          ["Retry-After", "30"],
          ["Set-Cookie", ended],
          ["Set-Cookie", "session=must-not-forward; Path=/"],
          ["Set-Cookie", "signin=must-not-forward; Path=/"],
        ],
      },
    )) as unknown as typeof fetch;
  try {
    const response = await postJson(
      "http://fixture.test/api/v1/auth/password",
      {},
      { headers: new Headers(), raw: true },
    );
    expect(response).toMatchObject({
      ok: false,
      status: 429,
      retryAfter: 30,
      setCookies: [ended],
    });
  } finally {
    globalThis.fetch = original;
  }
});

it("preserves import return paths and explicitly transmits revision-bearing deletes and multipart uploads", async () => {
  const path = "/manage/import-export/019f0000-0000-7000-8000-000000000001";
  expect(safeReturn(`${path}?unexpected=value`)).toBe(path);
  expect(safeReturn("/manage/import-export")).toBe("/manage/import-export");
  expect(safeReturn("/manage/import-export?tab=review&next=https://evil.test")).toBe(
    "/manage/import-export?tab=review",
  );
  const original = globalThis.fetch;
  const sent: RequestInit[] = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(init ?? {});
    return Response.json({ data: { success: true } });
  }) as unknown as typeof fetch;
  try {
    await postJson(
      "http://fixture.test/api/v1/imports/id",
      { version: 3 },
      { headers: new Headers(), method: "DELETE", deleteBody: true },
    );
    expect(sent[0].body).toBe('{"version":3}');
    await postJson(
      "http://fixture.test/api/v1/existing-delete",
      {},
      { headers: new Headers(), method: "DELETE" },
    );
    expect(sent[1].body).toBeUndefined();
    const file = new FormData();
    file.set("sourceKind", "csv");
    file.set("file", new Blob(["url\nhttps://example.com"]), "links.csv");
    await postJson("http://fixture.test/api/v1/imports", file, { headers: new Headers() });
    expect(sent[2].body).toBe(file);
    expect(sent.every((init) => init.cache === "no-store" && init.redirect === "error")).toBe(true);
  } finally {
    globalThis.fetch = original;
  }
});

it("preserves safe import row editor returns through sign-in", () => {
  const path =
    "/manage/import-export/019f0000-0000-7000-8000-000000000001/rows/019f0000-0000-7000-8000-000000000002";
  expect(safeReturn(path)).toBe(path);
  expect(safeReturn(`${path}?next=https://evil.test`)).toBe(path);
  expect(safeReturn(`${path}/unexpected`)).toBe("/");
});

it("preserves only valid inline import correction and status parameters", () => {
  const path = "/manage/import-export/019f0000-0000-7000-8000-000000000001";
  const id = "019f0000-0000-7000-8000-000000000002";
  expect(safeReturn(`${path}?edit=${id}&status=failed&next=https://evil.test`)).toBe(
    `${path}?status=failed&edit=${id}`,
  );
  expect(safeReturn(`${path}?edit=invalid&status=unknown`)).toBe(path);
  expect(safeReturn(`${path}?collection=${id}&status=failed&edit=${id}`)).toBe(
    `${path}?collection=${id}&status=failed&edit=${id}`,
  );
  expect(safeReturn(`${path}?collection=invalid`)).toBe(path);
});

it("a return to Start a hub keeps the name typed there, trimmed and bounded, and nothing else", () => {
  expect(safeReturn("/hubs/new?name=Garden%20notes&step=collection&notice=x")).toBe(
    "/hubs/new?name=Garden+notes",
  );
  expect(safeReturn("/hubs/new?name=%20%20")).toBe("/hubs/new");
  expect(safeReturn(`/hubs/new?name=${"a".repeat(80)}`)).toBe(`/hubs/new?name=${"a".repeat(60)}`);
  expect(safeReturn("/hubs/new")).toBe("/hubs/new");
});
