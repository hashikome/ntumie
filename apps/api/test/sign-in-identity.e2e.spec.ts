import { afterAll, describe, expect, it } from "bun:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

// The columns and table that link a person to their account at auth (slice 4, step 2): what the
// database itself refuses, whatever the code above it does.
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** Whether the database refused the write. */
function refused(write: PromiseLike<unknown>): Promise<boolean> {
  return Promise.resolve(write).then(
    () => false,
    () => true,
  );
}

let n = 0;
function person(data: Record<string, unknown> = {}) {
  n += 1;
  const tag = `${Date.now().toString(36)}${n}`;
  return prisma.user.create({
    data: {
      username: `idn${tag}`.slice(0, 20),
      name: "Person",
      email: `idn-${tag}@example.com`,
      ...data,
    },
  });
}

describe("sign-in identity in the database", () => {
  it("keeps a numeric account at auth, once per person", async () => {
    const linked = await person({
      authSubject: "312345678901234567",
      givenName: "Neema",
      familyName: "Juma",
    });
    expect(linked.authSubject).toBe("312345678901234567");
    expect(await refused(person({ authSubject: "312345678901234567" }))).toBe(true);
    expect(await refused(person({ authSubject: "not-numeric" }))).toBe(true);
  });

  it("holds both names or neither, never empty", async () => {
    expect((await person()).givenName).toBeNull();
    expect(await refused(person({ givenName: "Neema" }))).toBe(true);
    expect(await refused(person({ givenName: "", familyName: "Juma" }))).toBe(true);
  });

  it("records each passkey once per person, and goes with the person", async () => {
    const owner = await person();
    await prisma.signInPasskey.create({
      data: { userId: owner.id, passkeyId: "401", credentialId: "cred-a", name: "Phone" },
    });
    expect(
      await refused(
        prisma.signInPasskey.create({
          data: { userId: owner.id, passkeyId: "401", credentialId: "cred-b", name: "Phone" },
        }),
      ),
    ).toBe(true);
    expect(
      await refused(
        prisma.signInPasskey.create({
          data: { userId: owner.id, passkeyId: "402", credentialId: "cred-a", name: "Phone" },
        }),
      ),
    ).toBe(true);
    await prisma.user.delete({ where: { id: owner.id } });
    expect(await prisma.signInPasskey.count({ where: { userId: owner.id } })).toBe(0);
  });
});
