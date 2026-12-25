import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";
import { GravatarService } from "../src/modules/avatars/gravatar.service";
import { signIn, signInHubOwner, withSession } from "./fixtures/sign-in";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQS5n2HwAD1AIY4wETJQAAAABJRU5ErkJggg==",
  "base64",
);
const resolveAvatar = mock(async (email: string) =>
  email.startsWith("avatar-hit-") ? { body: png, contentType: "image/png" } : null,
);
let app: INestApplication;
beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GravatarService)
    .useValue({ resolve: resolveAvatar })
    .compile();
  app = module.createNestApplication({ bodyParser: false });
  configureApp(app);
  await app.init();
});
afterAll(async () => {
  await app?.close();
});

describe("public generated portrait HTTP contract", () => {
  const path = "/api/v1/portraits/user-1.svg";
  it("serves safe immutable SVGs with validated dimensions", async () => {
    for (const size of [undefined, 16, 128, 512]) {
      const result = await request(app.getHttpServer())
        .get(path + (size === undefined ? "" : `?size=${size}`))
        .expect(200);
      expect(result.headers["content-type"]).toBe("image/svg+xml; charset=utf-8");
      expect(result.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
      expect(result.headers["x-content-type-options"]).toBe("nosniff");
      expect(result.headers["content-security-policy"]).toContain("sandbox");
      const svg = Buffer.isBuffer(result.body) ? result.body.toString() : result.text;
      expect(svg).toContain(`width="${size ?? 64}" height="${size ?? 64}"`);
      expect(svg).toContain("<dc:title>Notionists</dc:title>");
      expect(svg).not.toContain("user-1");
    }
  });

  it("rejects malformed seeds and query input without cacheable errors", async () => {
    for (const seed of ["bad%20seed", "bad%40seed", "%3Csvg%3E", "x".repeat(129)]) {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/portraits/${seed}.svg`)
        .expect(400);
      expect(response.headers["cache-control"]).toContain("no-store");
    }
    await request(app.getHttpServer()).get("/api/v1/portraits/.svg").expect(400);
    for (const query of [
      "size=",
      "size=15",
      "size=513",
      "size=1.5",
      "size=no",
      "size=1e2",
      "size=64&size=128",
      "unexpected=yes",
    ]) {
      await request(app.getHttpServer()).get(`${path}?${query}`).expect(400);
    }
  });

  it("supports conditional GET/HEAD without confusing seeds or sizes", async () => {
    const initial = await request(app.getHttpServer()).get(path).expect(200);
    const etag = initial.headers.etag;
    expect(etag).toMatch(/^"[a-f0-9]{64}"$/);
    for (const value of [etag, `W/${etag}`, `"different", ${etag}`, "*"]) {
      const response = await request(app.getHttpServer())
        .get(path)
        .set("If-None-Match", value)
        .expect(304);
      expect(response.headers.etag).toBe(etag);
      expect(response.headers["cache-control"]).toContain("immutable");
      expect(response.text ?? "").toBe("");
    }
    await request(app.getHttpServer()).head(path).set("If-None-Match", etag).expect(304);
    for (const other of [`${path}?size=128`, "/api/v1/portraits/user-2.svg"]) {
      const response = await request(app.getHttpServer())
        .get(other)
        .set("If-None-Match", etag)
        .expect(200);
      expect(response.headers.etag).not.toBe(etag);
    }
  });

  it("redirects UUIDs without requiring or revealing a user record", async () => {
    const id = "01923456-789a-7bcd-8ef0-123456789abc";
    const response = await request(app.getHttpServer())
      .get(`/api/v1/users/${id}/avatar`)
      .expect(302);
    expect(response.headers.location).toBe(`/api/v1/portraits/${id}.svg`);
    expect(response.headers["cache-control"]).toContain("no-store");
    await request(app.getHttpServer()).get("/api/v1/users/not-a-uuid/avatar").expect(400);
  });
});

describe("public account avatar HTTP resolution", () => {
  it("serves the same proxied Gravatar to every viewer and ignores chosen-image priority", async () => {
    const email = `avatar-hit-${crypto.randomUUID()}@example.com`;
    const login = await signIn(app.getHttpServer(), { email });
    const other = await signIn(app.getHttpServer(), {
      email: `avatar-viewer-${crypto.randomUUID()}@example.com`,
    });
    const prisma = app.get(PrismaService);
    const user = await prisma.user.update({
      where: { email },
      data: { image: "https://images.example.com/chosen.png" },
    });
    const path = `/api/v1/users/${user.id}/avatar`;
    for (const token of [null, login.token, other.token]) {
      const get = request(app.getHttpServer()).get(path);
      if (token) get.set(withSession(token));
      const image = await get.expect(200);
      expect(image.body).toEqual(png);
      expect(image.headers["content-type"]).toContain("image/png");
      expect(image.headers["cache-control"]).toBe("private, no-store");
      expect(image.headers.location).toBeUndefined();
      expect(JSON.stringify(image.headers)).not.toContain(email);
      expect(JSON.stringify(image.headers)).not.toContain("gravatar.com");
    }
    // A new verified email selects its own image/fallback, without a user-ID cache.
    const nextEmail = `avatar-missing-${crypto.randomUUID()}@example.com`;
    await prisma.user.update({ where: { id: user.id }, data: { email: nextEmail } });
    const missing = await request(app.getHttpServer()).get(path).expect(302);
    expect(missing.headers.location).toBe(`/api/v1/portraits/${user.id}.svg`);
    expect(resolveAvatar).toHaveBeenLastCalledWith(nextEmail);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).image).toBe(
      "https://images.example.com/chosen.png",
    );
  });

  it("shuffles a person's portrait in place of their Gravatar, and goes back to it", async () => {
    const email = `avatar-hit-${crypto.randomUUID()}@example.com`;
    const login = await signIn(app.getHttpServer(), { email });
    const path = `/api/v1/users/${login.id}/avatar`;
    const picture = (use: string) =>
      request(app.getHttpServer())
        .post("/api/v1/profile/picture")
        .set(withSession(login.token))
        .set("Origin", process.env.API_PUBLIC_ORIGIN ?? "http://localhost:4004")
        .send({ use });
    // Their Gravatar first; no Gravatar offer until they shuffle.
    expect((await request(app.getHttpServer()).get(path).expect(200)).body).toEqual(png);
    const first = (await picture("shuffle").expect(200)).body.data;
    expect(first).toMatchObject({ pictureSeed: 1, gravatar: true });
    expect((await request(app.getHttpServer()).get(path).expect(302)).headers.location).toBe(
      `/api/v1/portraits/${login.id}-1.svg`,
    );
    expect((await picture("shuffle").expect(200)).body.data.pictureSeed).toBe(2);
    expect((await request(app.getHttpServer()).get(path).expect(302)).headers.location).toBe(
      `/api/v1/portraits/${login.id}-2.svg`,
    );
    const back = (await picture("gravatar").expect(200)).body.data;
    expect(back).toMatchObject({ pictureSeed: 0, gravatar: false });
    expect((await request(app.getHttpServer()).get(path).expect(200)).body).toEqual(png);
    await picture("upload").expect(400);
    await request(app.getHttpServer())
      .post("/api/v1/profile/picture")
      .send({ use: "shuffle" })
      .expect(401);
  });

  it("withholds photos and provider lookups for unverified, inactive, suspended and deleted accounts", async () => {
    const email = `avatar-hit-${crypto.randomUUID()}@example.com`;
    const login = await signIn(app.getHttpServer(), { email });
    const id = login.id;
    const path = `/api/v1/users/${id}/avatar`;
    const prisma = app.get(PrismaService);
    await request(app.getHttpServer()).get(path).expect(200);
    for (const data of [
      { accountState: "active", emailVerified: false },
      { accountState: "inactive", emailVerified: true },
      { accountState: "suspended", emailVerified: true },
    ]) {
      await prisma.user.update({ where: { id }, data });
      resolveAvatar.mockClear();
      const hidden = await request(app.getHttpServer()).get(path).expect(302);
      expect(hidden.headers.location).toBe(`/api/v1/portraits/${id}.svg`);
      expect(hidden.headers["cache-control"]).toBe("private, no-store");
      expect(resolveAvatar).not.toHaveBeenCalled();
    }
    await prisma.user.update({
      where: { id },
      data: { accountState: "active" },
    });
    await request(app.getHttpServer()).get(path).expect(200);
    await prisma.user.delete({ where: { id } });
    resolveAvatar.mockClear();
    const deleted = await request(app.getHttpServer()).get(path).expect(302);
    expect(deleted.headers.location).toBe(`/api/v1/portraits/${id}.svg`);
    expect(resolveAvatar).not.toHaveBeenCalled();
  });

  it("discards in-flight photos after email changes or account deactivation", async () => {
    const prisma = app.get(PrismaService);
    for (const changeEmail of [true, false]) {
      const email = `avatar-hit-${crypto.randomUUID()}@example.com`;
      const login = await signIn(app.getHttpServer(), { email });
      const id = login.id;
      let started = () => {},
        release = () => {};
      const waiting = new Promise<void>((done) => {
        started = done;
      });
      const held = new Promise<void>((done) => {
        release = done;
      });
      resolveAvatar.mockImplementationOnce(async () => {
        started();
        await held;
        return { body: png, contentType: "image/png" };
      });
      const result = request(app.getHttpServer())
        .get(`/api/v1/users/${id}/avatar`)
        .then((response) => response);
      try {
        await waiting;
        await prisma.user.update({
          where: { id },
          data: changeEmail
            ? { email: `avatar-missing-${crypto.randomUUID()}@example.com` }
            : { accountState: "inactive" },
        });
      } finally {
        release();
      }
      const response = await result;
      expect(response.status).toBe(302);
      expect(response.headers.location).toBe(`/api/v1/portraits/${id}.svg`);
    }
  });
});

describe("hub picture HTTP contract", () => {
  it("serves a hub's generated picture as a safe SVG, a new one after Shuffle", async () => {
    const owner = await signInHubOwner(app.getHttpServer(), {
      email: `hub-picture-${crypto.randomUUID()}@example.com`,
    });
    const prisma = app.get(PrismaService);
    const { id } = await prisma.hub.findFirstOrThrow({
      where: { ownerUserId: owner.id },
    });
    const picture = (query = "") =>
      request(app.getHttpServer()).get(`/api/v1/hubs/${id}/avatar${query}`).expect(200);
    const first = await picture();
    expect(first.headers["content-type"]).toBe("image/svg+xml; charset=utf-8");
    expect(first.headers["cache-control"]).toBe("public, no-cache");
    expect(first.headers["content-security-policy"]).toContain("sandbox");
    const svg = (r: request.Response) => (Buffer.isBuffer(r.body) ? r.body.toString() : r.text);
    expect(svg(first)).toContain('viewBox="0 0 40 40"');
    expect(svg(first)).toContain('width="64" height="64"');
    expect(svg(first)).not.toContain("clipPath");
    expect(svg(first)).not.toContain(id);
    await request(app.getHttpServer())
      .get(`/api/v1/hubs/${id}/avatar`)
      .set("If-None-Match", first.headers.etag)
      .expect(304);
    // Shuffle draws the next picture: another image and ETag at the same address.
    await request(app.getHttpServer())
      .patch(`/api/v1/hubs/${id}`)
      .set(withSession(owner.token))
      .send({ shuffle: true })
      .expect(200);
    const shuffled = await request(app.getHttpServer())
      .get(`/api/v1/hubs/${id}/avatar`)
      .set("If-None-Match", first.headers.etag)
      .expect(200);
    expect(shuffled.headers.etag).not.toBe(first.headers.etag);
    expect(svg(shuffled)).not.toBe(svg(first));
    expect(svg(await picture("?v=1&size=128"))).toContain('width="128" height="128"');
    await request(app.getHttpServer()).get(`/api/v1/hubs/${id}/avatar?size=8`).expect(400);
    await request(app.getHttpServer()).get(`/api/v1/hubs/${id}/avatar?v=x`).expect(400);
    await request(app.getHttpServer()).get("/api/v1/hubs/not-a-uuid/avatar").expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/hubs/${crypto.randomUUID()}/avatar`)
      .expect(404);
  });
});
