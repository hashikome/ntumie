import { afterAll, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { Controller, Get, HttpException, INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type {
  AuditLogEntry,
  Collection,
  CollectionInvitationView,
  CollectionShareView,
  CursorMeta,
  HubProfile,
  Profile,
  Readiness,
  Resource,
  SavedCollection,
  SharedCollection,
} from "@ntumie/types";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { HealthService } from "../src/modules/health/health.service";
import { signInHubOwner, withSession } from "./fixtures/sign-in";
import { setVisibility } from "./fixtures/visibility";

type Shape<T> = { [K in keyof Required<T>]: (value: unknown) => boolean };
const string = (v: unknown) => typeof v === "string";
const nullableString = (v: unknown) => v === null || string(v);
const bool = (v: unknown) => typeof v === "boolean";
const number = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const uuid = (v: unknown) =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const iso = (v: unknown) =>
  typeof v === "string" && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
const strings = (v: unknown) => Array.isArray(v) && v.every(string);
const role = (v: unknown) => v === "viewer" || v === "contributor";
const visibility = (v: unknown) => v === "public" || v === "link" || v === "private";
const collectionShape = {
  hub: (v: unknown) =>
    v === undefined ||
    (typeof v === "object" &&
      v !== null &&
      "id" in v &&
      uuid(v.id) &&
      "handle" in v &&
      string(v.handle)),
  capabilities: (v: unknown) =>
    v === undefined ||
    (typeof v === "object" &&
      v !== null &&
      "canManage" in v &&
      bool(v.canManage) &&
      "canDelete" in v &&
      bool(v.canDelete)),
  restriction: (v: unknown) =>
    v === undefined || (typeof v === "object" && v !== null && "reason" in v && "supportUrl" in v),
  creator: (v: unknown) =>
    v === undefined ||
    v === null ||
    (typeof v === "object" && "userId" in v && "username" in v && !("name" in v)),
  keepers: (v: unknown) =>
    v === undefined ||
    (Array.isArray(v) &&
      v.every(
        (keeper) =>
          typeof keeper === "object" &&
          keeper !== null &&
          uuid(keeper.userId) &&
          string(keeper.username) &&
          ["owner", "manager", "editor", "contributor"].includes(keeper.role) &&
          (keeper.hubId === null || uuid(keeper.hubId)),
      )),
  id: uuid,
  hubId: uuid,
  title: string,
  description: nullableString,
  tags: strings,
  visibility,
  linkKey: nullableString,
  version: number,
  createdAt: iso,
  updatedAt: iso,
  sectionCount: (v: unknown) => v === undefined || number(v),
  resourceCount: (v: unknown) => v === undefined || number(v),
  saveCount: (v: unknown) => v === undefined || number(v),
  viewer: (v: unknown) =>
    v === undefined ||
    (typeof v === "object" &&
      v !== null &&
      typeof (v as { saved?: unknown }).saved === "boolean" &&
      typeof (v as { yours?: unknown }).yours === "boolean"),
  reportable: (v: unknown) => v === undefined || typeof v === "boolean",
  reportedAt: (v: unknown) => v === undefined || v === null || iso(v),
} satisfies Shape<Collection>;
const profileShape = {
  id: uuid,
  username: string,
  displayName: string,
  timeZone: nullableString,
  email: string,
  image: nullableString,
  handOver: (v) => Array.isArray(v),
  pictureSeed: number,
  gravatar: bool,
  createdAt: iso,
  updatedAt: iso,
} satisfies Shape<Profile>;
const hubProfileShape = {
  id: uuid,
  handle: string,
  name: string,
  description: nullableString,
  pictureSeed: number,
  handleChangeAvailableAt: nullableString,
  role: (v) => v === "owner",
  ownerName: (v) => v === null,
  state: (v) =>
    typeof v === "object" && v !== null && "hidden" in v && typeof v.hidden === "boolean",
  collectionCount: number,
  subscriberCount: number,
} satisfies Shape<HubProfile>;
const resourceShape = {
  id: uuid,
  collectionId: uuid,
  kind: (v) => v === "external_link" || v === "collection_link" || v === "heading",
  url: string,
  collectionHint: (v) => v === undefined || typeof v === "boolean",
  linkedCollectionId: (v) => v === null || uuid(v),
  linkedCollection: (v) =>
    v === undefined ||
    v === null ||
    (typeof v === "object" && "id" in v && uuid(v.id) && "title" in v && string(v.title)),
  title: nullableString,
  description: nullableString,
  siteName: nullableString,
  addedBy: (v: unknown) =>
    v === null || (typeof v === "object" && v !== null && "userId" in v && "username" in v),
  note: nullableString,
  tags: strings,
  position: number,
  version: number,
  createdAt: iso,
  updatedAt: iso,
} satisfies Shape<Resource>;
const sharedShape = {
  ...collectionShape,
  shareRole: role,
} satisfies Shape<SharedCollection>;
const savedShape = {
  ...collectionShape,
  savedAt: iso,
  available: bool,
} satisfies Shape<Extract<SavedCollection, { available: true }>>;
// Once revoked, a save says only what the person saw.
const dormantShape = {
  id: uuid,
  title: string,
  savedAt: iso,
  available: bool,
} satisfies Shape<Extract<SavedCollection, { available: false }>>;
const shareShape = {
  userId: uuid,
  displayName: string,
  username: string,
  email: string,
  role,
} satisfies Shape<CollectionShareView>;
const invitationShape = {
  id: uuid,
  email: string,
  role,
  expiresAt: iso,
} satisfies Shape<CollectionInvitationView>;
const cursorShape = {
  section: (v: unknown) =>
    v === undefined ||
    (typeof v === "object" && v !== null && "id" in v && "kind" in v && v.kind === "heading"),
  total: (v: unknown) => v === undefined || number(v),
  matching: (v: unknown) => v === undefined || number(v),
  limit: number,
  nextCursor: nullableString,
  auditFilters: (v: unknown) => v === undefined || (typeof v === "object" && v !== null),
  auditKinds: (v: unknown) => v === undefined || (Array.isArray(v) && v.every(string)),
} satisfies Shape<CursorMeta>;
const auditShape = {
  id: uuid,
  hubId: nullableString,
  actorKind: string,
  actorUserId: nullableString,
  actorUsername: nullableString,
  targetUsername: nullableString,
  collectionId: nullableString,
  targetUserId: nullableString,
  resourceId: nullableString,
  invitationId: nullableString,
  authority: nullableString,
  byTeam: (v: unknown) => typeof v === "boolean",
  country: nullableString,
  reason: nullableString,
  beforeState: nullableString,
  afterState: nullableString,
  facts: (v) => v === null || (typeof v === "object" && !Array.isArray(v)),
  outcome: nullableString,
  action: string,
  role: nullableString,
  createdAt: iso,
  kind: nullableString,
  collectionTitle: nullableString,
  hubName: nullableString,
  actorRole: nullableString,
  actorTeamRole: nullableString,
} satisfies Shape<AuditLogEntry>;

function shape(
  actual: Record<string, unknown>,
  fields: Record<string, (v: unknown) => boolean>,
  optional: string[] = [
    "auditFilters",
    "auditKinds",
    "total",
    "matching",
    "section",
    "restriction",
    "hub",
    "capabilities",
    "linkedCollection",
    "collectionHint",
    "creator",
    "keepers",
    "contribution",
    "sectionCount",
    "resourceCount",
    "saveCount",
    "viewer",
    "reportable",
    "reportedAt",
  ],
) {
  expect(Object.keys(actual).sort()).toEqual(
    Object.keys(fields)
      .filter((key) => !optional.includes(key) || key in actual)
      .sort(),
  );
  for (const [key, validate] of Object.entries(fields)) {
    if (optional.includes(key) && !(key in actual)) continue;
    expect(validate(actual[key]), `Invalid wire field ${key}`).toBe(true);
  }
}
const secret = "never-export-email@example.com";
@Controller("contract-test")
class FailureController {
  @Get("framework") framework() {
    throw new HttpException({ code: secret, message: secret, details: { secret } }, 400);
  }
  @Get("unexpected") unexpected() {
    throw new Error(`SELECT password ${secret}`);
  }
}

describe("W3 serialized contracts and safe HTTP errors", () => {
  let app: INestApplication;
  let owner: string;
  let reader: string;
  let linkReader: string;
  let readerEmail: string;
  let cid: string;
  let ownerProfile: Profile;
  let ownerHub: HubProfile;
  const suffix = crypto.randomUUID();
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [FailureController],
    }).compile();
    app = module.createNestApplication({ bodyParser: false, logger: false });
    configureApp(app);
    await app.init();
    async function signup(label: string) {
      const email = `${label}-${suffix}@example.com`;
      const res = await signInHubOwner(
        app.getHttpServer(),
        { email, name: label },
        { plan: "premium" },
      );
      return { token: res.token as string, email };
    }
    owner = (await signup("contract-owner")).token;
    const second = await signup("contract-reader");
    reader = second.token;
    readerEmail = second.email;
    linkReader = (await signup("contract-link")).token;
    const profile = await request(app.getHttpServer())
      .get("/api/v1/profile")
      .set(withSession(owner))
      .expect(200);
    shape(profile.body.data, profileShape);
    ownerProfile = profile.body.data;
    const session = await request(app.getHttpServer())
      .get("/api/v1/session")
      .set(withSession(owner))
      .expect(200);
    const hub = await request(app.getHttpServer())
      .get(`/api/v1/hubs/${session.body.data.currentHubId}/profile`)
      .set(withSession(owner))
      .expect(200);
    shape(hub.body.data, hubProfileShape);
    ownerHub = hub.body.data;
    const created = await request(app.getHttpServer())
      .post("/api/v1/collections")
      .set(withSession(owner))
      .send({ title: "Contract", visibility: "public" })
      .expect(201);
    cid = created.body.data.id;
    shape(created.body.data, collectionShape);
  });
  afterAll(async () => {
    await app?.close();
  });

  it("serializes profile, collection, permalink, handle, explore and resource reads", async () => {
    const server = app.getHttpServer();
    expect(ownerHub.description).toBeNull();
    expect(ownerProfile.image).toBeNull();
    const byId = await request(server).get(`/api/v1/collections/${cid}`).expect(200);
    shape(byId.body.data, collectionShape);
    expect(byId.body.data.description).toBeNull();
    expect(Object.keys(byId.body.meta)).toEqual(["etag"]);
    for (const path of [`/hubs/${ownerHub.id}`, `/hubs/by-handle/${ownerHub.handle}`]) {
      const hub = await request(server).get(`/api/v1${path}`).expect(200);
      expect(Object.keys(hub.body.data).sort()).toEqual([
        "collections",
        "hub",
        "reportable",
        "reportedAt",
        "state",
        "subscribed",
      ]);
      // Only the hub's people see its state.
      expect(hub.body.data.state).toBeNull();
      expect(hub.body.data.hub).toEqual({
        id: ownerHub.id,
        handle: ownerHub.handle,
        name: ownerHub.name,
        description: null,
        pictureSeed: 0,
        publicCollectionCount: 1,
        collectionSaves: 0,
        subscriberCount: 0,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(iso(hub.body.data.hub.createdAt)).toBe(true);
      expect(iso(hub.body.data.hub.updatedAt)).toBe(true);
      shape(hub.body.data.collections[0], collectionShape);
      shape(hub.body.meta, cursorShape);
    }
    const discover = await request(server).get("/api/v1/discover?limit=100").expect(200);
    shape(discover.body.meta, cursorShape);
    shape(
      discover.body.data.find((c: Collection) => c.id === cid),
      collectionShape,
    );
    const resource = await request(server)
      .post(`/api/v1/collections/${cid}/resources/external`)
      .set(withSession(owner))
      .send({ url: "https://fixture-links.dev/contract", position: 0 })
      .expect(201);
    shape(resource.body.data, resourceShape);
    expect(resource.body.data.linkedCollectionId).toBeNull();
    expect(resource.body.data.title).toBeNull();
    const resources = await request(server).get(`/api/v1/collections/${cid}/resources`).expect(200);
    shape(resources.body.data[0], resourceShape);
    shape(resources.body.meta, cursorShape);
    const child = await request(server)
      .post("/api/v1/collections")
      .set(withSession(owner))
      .send({ visibility: "private", title: "Child" })
      .expect(201);
    await request(server)
      .post(`/api/v1/collections/${cid}/resources/collection`)
      .set(withSession(owner))
      .send({ linkedCollectionId: child.body.data.id, position: 1 })
      .expect(201);
    const withReference = await request(server)
      .get(`/api/v1/collections/${cid}/resources`)
      .expect(200);
    const reference = withReference.body.data.find((r: Resource) => r.kind === "collection_link");
    shape(reference, resourceShape, ["url", "collectionHint"]);
    expect(reference.url).toBeUndefined();
  });

  it("preserves sharing privacy, shared/saved lists and audit shapes", async () => {
    const server = app.getHttpServer();
    await request(server)
      .post(`/api/v1/collections/${cid}/shares`)
      .set(withSession(owner))
      .send({ emails: [readerEmail], role: "viewer" })
      .expect(201);
    const link = await setVisibility(server, owner, cid, "link");
    const key = link.body.data.linkKey as string;
    shape(link.body.data, collectionShape);
    await request(server)
      .get(`/api/v1/collections/${cid}?k=${key}`)
      .set(withSession(linkReader))
      .expect(200);
    // An address with no account is invited, not added.
    const inviteeEmail = `wire-invitee-${crypto.randomUUID()}@example.com`;
    const invited = await request(server)
      .post(`/api/v1/collections/${cid}/shares`)
      .set(withSession(owner))
      .send({ emails: [inviteeEmail] })
      .expect(201);
    expect(invited.body.data).toEqual({ collectionId: cid, added: [], invited: [inviteeEmail] });
    // Opening the link adds no one: only the person added is listed, with their email.
    const shares = await request(server)
      .get(`/api/v1/collections/${cid}/shares`)
      .set(withSession(owner))
      .expect(200);
    expect(Object.keys(shares.body.data).sort()).toEqual(["hubPeople", "invitations", "people"]);
    for (const share of shares.body.data.people) shape(share, shareShape);
    for (const invitation of shares.body.data.invitations) shape(invitation, invitationShape);
    expect(shares.body.data.people.map((s: CollectionShareView) => s.email)).toEqual([readerEmail]);
    expect(shares.body.data.invitations.map((i: CollectionInvitationView) => i.email)).toEqual([
      inviteeEmail,
    ]);
    const shared = await request(server)
      .get("/api/v1/me/shared")
      .set(withSession(reader))
      .expect(200);
    shape(shared.body.data[0], sharedShape);
    expect(
      (await request(server).get("/api/v1/me/shared").set(withSession(linkReader)).expect(200)).body
        .data,
    ).toEqual([]);
    await request(server)
      .post(`/api/v1/collections/${cid}/save`)
      .set(withSession(reader))
      .expect(201);
    await request(server)
      .post(`/api/v1/collections/${cid}/save`)
      .set(withSession(linkReader))
      .set("x-link-key", key)
      .expect(201);
    const savedBy = async (token: string) =>
      (await request(server).get("/api/v1/me/saved").set(withSession(token)).expect(200)).body
        .data as Array<Record<string, unknown>>;
    for (const token of [reader, linkReader]) {
      const [saved] = await savedBy(token);
      shape(saved, savedShape);
      expect(saved).toMatchObject({ available: true, visibility: "link", linkKey: key });
    }
    await setVisibility(server, owner, cid, "private");
    // The link reader's save goes dormant; the person added still reads it.
    const [dormant] = await savedBy(linkReader);
    shape(dormant, dormantShape);
    expect(dormant).toMatchObject({ available: false });
    expect((await savedBy(reader))[0].available).toBe(true);
    const audit = await request(server)
      .get("/api/v1/manage/audit")
      .set(withSession(owner))
      .expect(200);
    for (const entry of audit.body.data) shape(entry, auditShape);
    shape(audit.body.meta, cursorShape);
  });

  it("returns indistinguishable hidden/missing 404s and actionable conflicts", async () => {
    const server = app.getHttpServer();
    const hidden = await request(server).get(`/api/v1/collections/${cid}`).expect(404);
    const missing = await request(server)
      .get(`/api/v1/collections/${crypto.randomUUID()}`)
      .expect(404);
    for (const res of [hidden, missing]) {
      expect(res.body.error).toEqual({
        code: "not_found",
        message: "Not found",
        requestId: res.headers["x-request-id"],
        details: {},
      });
    }
    const stale = await request(server)
      .patch(`/api/v1/collections/${cid}`)
      .set(withSession(owner))
      .send({ version: 1, title: "stale" })
      .expect(409);
    expect(stale.body.error.code).toBe("version_conflict");
  });

  it("bounds validation and never echoes submitted values, unknown field names or raw errors", async () => {
    const server = app.getHttpServer();
    const invalid = await request(server)
      .post("/api/v1/collections")
      .set(withSession(owner))
      .send({ title: "", [secret]: secret })
      .expect(400);
    expect(invalid.body.error.code).toBe("validation_failed");
    expect(invalid.body.error.details.issues).toContainEqual({
      field: "title",
      rule: "min_length",
    });
    expect(invalid.body.error.details.issues).toContainEqual({ field: "$", rule: "unknown_field" });
    const nested = await request(server)
      .patch(`/api/v1/collections/${cid}/resources/reorder`)
      .set(withSession(owner))
      .send({ items: [{ resourceId: secret, position: -1, version: 0 }] })
      .expect(400);
    expect(nested.body.error.details.issues).toContainEqual({
      field: "items.*.resourceId",
      rule: "uuid",
    });
    const framework = await request(server).get("/contract-test/framework").expect(400);
    const unexpected = await request(server).get("/contract-test/unexpected").expect(500);
    const malformed = await request(server)
      .post("/api/v1/collections")
      .set("Content-Type", "application/json")
      .send(`{"${secret}":`)
      .expect(400);
    const badUuid = await request(server).get(`/api/v1/collections/${secret}`).expect(400);
    const badCursor = await request(server)
      .get(
        `/api/v1/discover?cursor=${Buffer.from(JSON.stringify({ u: new Date().toISOString(), id: secret })).toString("base64url")}`,
      )
      .expect(400);
    expect(badCursor.body.error.code).toBe("invalid_cursor");
    for (const res of [invalid, nested, framework, unexpected, malformed, badUuid, badCursor]) {
      expect(JSON.stringify(res.body)).not.toContain(secret);
      expect(res.body.error.requestId).toBe(res.headers["x-request-id"]);
      expect(Object.keys(res.body.error).sort()).toEqual([
        "code",
        "details",
        "message",
        "requestId",
      ]);
    }
  });

  it("preserves ready/degraded/unavailable status contracts without leaking probe errors", async () => {
    const service = app.get(HealthService);
    const readiness = spyOn(service, "readiness");
    try {
      for (const status of ["ready", "degraded", "unavailable"] as const) {
        const fixture: Readiness = {
          status,
          dependencies: {
            postgres: status === "unavailable" ? "unavailable" : "ready",
            redisQueue: status === "ready" ? "ready" : "unavailable",
          },
          admin: "present",
        };
        readiness.mockResolvedValueOnce(fixture);
        const res = await request(app.getHttpServer())
          .get("/api/v1/status")
          .expect(status === "unavailable" ? 503 : 200);
        if (status === "unavailable")
          expect(res.body.error.details).toEqual({ dependencies: fixture.dependencies });
        else expect(res.body.data).toEqual(fixture);
      }
    } finally {
      readiness.mockRestore();
    }
  });
});
