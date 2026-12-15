import { describe, expect, it } from "bun:test";
import { accountUsername } from "../users/account-onboarding";
import { ensurePersonalHub, hubName } from "./hub-onboarding";

const fakeUsers = (taken: string[] = []) =>
  ({
    $queryRaw: async (_sql: unknown, identity: string) =>
      taken.some((name) => name.replaceAll("-", "") === identity) ? [{ id: "existing" }] : [],
  }) as unknown as Parameters<typeof accountUsername>[0];

// A database holding one person with no current hub: their owned hub is `owned()`.
const fakeDb = (options: {
  reserved: string[];
  person: { username: string; name: string };
  owned?: () => unknown;
  created?: (data: unknown) => void;
}) => {
  const db = {
    $transaction: (work: (tx: unknown) => unknown) => work(db),
    $queryRaw: async () => [],
    hubHandleReservation: {
      findUnique: async ({ where }: { where: { handle: string } }) =>
        options.reserved.includes(where.handle) ? { hubId: "other" } : null,
    },
    user: {
      findUnique: async ({ where }: { where: { username?: string } }) =>
        where.username ? null : { currentHub: null },
      findUniqueOrThrow: async () => options.person,
      update: async () => ({}),
    },
    // The person's hubs (hubsOf): the one they own, if any; they are no one's member.
    hubMember: { findMany: async () => [] },
    hub: {
      findMany: async () => {
        const owned = options.owned?.();
        return owned ? [owned] : [];
      },
      create: async ({ data }: { data: unknown }) => {
        options.created?.(data);
        return data;
      },
    },
  };
  return db as unknown as Parameters<typeof ensurePersonalHub>[0];
};

describe("separate account and hub defaults", () => {
  it("derives unique usernames from names and excludes app routes", async () => {
    expect(await accountUsername(fakeUsers(), "John Beef")).toBe("john-beef");
    expect(await accountUsername(fakeUsers(["john-beef"]), "John Beef")).toBe("john-beef-2");
    expect(await accountUsername(fakeUsers(["johnbeef"]), "John Beef")).toBe("john-beef-2");
    for (const name of ["Settings", "Home", "Platform", "Manage", "Support", "Share"])
      expect(await accountUsername(fakeUsers(), name)).toBe(`${name.toLowerCase()}-2`);
  });
  it("uses a readable random username when no usable name exists", async () => {
    expect(await accountUsername(fakeUsers(), "")).toMatch(/^[a-z]+-[a-z]+-[a-f0-9]{4}$/);
  });
  it("uses the person's username for a first hub and preserves their full name on a handle collision", async () => {
    let hub: unknown = null;
    let made = 0;
    const db = fakeDb({
      reserved: ["john-beef"],
      person: { username: "john-beef", name: "John Beef" },
      owned: () => hub,
      created: (data) => {
        hub = data;
        made++;
      },
    });
    expect(await ensurePersonalHub(db, "u")).toMatchObject({
      ownerUserId: "u",
      handle: "john-beef-2",
      name: "John's collections",
    });
    // The second save finds the hub the first made, and makes none.
    expect(await ensurePersonalHub(db, "u")).toMatchObject({ handle: "john-beef-2" });
    expect(made).toBe(1);
  });
});

it("trims a truncated hub stem before suffixing a colliding handle", async () => {
  const username = `${"a".repeat(54)}-bcdef`;
  const db = fakeDb({ reserved: [username], person: { username, name: "Boundary" } });
  expect(await ensurePersonalHub(db, "person")).toMatchObject({ handle: `${"a".repeat(54)}-2` });
});

it("names a first hub after the person's first name, else their handle", () => {
  expect(hubName("Amina Juma", "amina")).toBe("Amina's collections");
  expect(hubName("  ", "baraka-mwita")).toMatch(/^Baraka's collections$/);
});

it("keeps a long one-word name's hub name within 255 characters", () => {
  const name = hubName(`${"é".repeat(300)} Juma`, "long");
  expect([...name].length).toBe(255);
  expect(name.endsWith("é's collections")).toBe(true);
});
