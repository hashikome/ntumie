import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { SUPPORT_DAILY_RESERVE } from "../src/email/daily-share";
import { EmailDelivery } from "../src/email/delivery";
import { enqueueRenderedEmail } from "../src/email/outbox";
import { CaptureProvider, type EmailProvider } from "../src/email/provider";
import { PrismaClient } from "../src/generated/prisma/client";

// Products share one provider allowance: counted mail stops at the daily share and waits for the
// next UTC day, while uncounted mail (support messages) is never held.
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const secret = "test-delivery-encryption-secret-32-characters";
const suppressionSecret = "test-suppression-secret-independent-of-auth";
const capture = new CaptureProvider();
// Two left for invitations once support's reserve is set aside.
const delivery = new EmailDelivery(prisma, capture, secret, SUPPORT_DAILY_RESERVE + 2);
const shareKey = () => `email-daily-mail:${new Date().toISOString().slice(0, 10)}`;
const notice = () =>
  prisma.$transaction((tx) =>
    enqueueRenderedEmail(tx, {
      secret,
      suppressionSecret,
      to: `share-${randomUUID()}@example.com`,
      identifier: randomUUID(),
      rendered: { subject: "A collection was shared with you", html: "<p>Hi</p>", text: "Hi" },
      expiresAt: new Date(Date.now() + 86400_000 * 3),
    }),
  );
const uncounted = () =>
  prisma.$transaction((tx) =>
    enqueueRenderedEmail(tx, {
      secret,
      suppressionSecret,
      to: `support-${randomUUID()}@example.com`,
      identifier: randomUUID(),
      rendered: { subject: "A support message", html: "<p>Help</p>", text: "Help" },
      counted: false,
      expiresAt: new Date(Date.now() + 300_000),
    }),
  );

beforeEach(async () => {
  capture.clear();
  await prisma.requestBudget.deleteMany({ where: { key: shareKey() } });
});
afterAll(async () => {
  await prisma.requestBudget.deleteMany({ where: { key: shareKey() } });
  await prisma.$disconnect();
});

describe("the daily share of mail", () => {
  it("sends up to the share, then holds the rest until the next UTC day", async () => {
    const rows = [await notice(), await notice(), await notice()];
    for (const row of rows) await delivery.deliver(row.id);
    const after = await prisma.emailOutbox.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
    });
    const held = after.filter((row) => row.state === "pending");
    expect(after.filter((row) => row.state === "sent")).toHaveLength(2);
    expect(held).toHaveLength(1);
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    expect(held[0].availableAt.getTime()).toBe(tomorrow.getTime());
    expect(held[0].attempts).toBe(0);
    expect(held[0].leaseToken).toBeNull();
    expect(held[0].payload).not.toBeNull();
    expect(capture.messages.size).toBe(2);
  });

  it("never holds or counts uncounted mail", async () => {
    await notice().then((row) => delivery.deliver(row.id));
    await notice().then((row) => delivery.deliver(row.id));
    const row = await uncounted();
    expect(row.counted).toBe(false);
    await delivery.deliver(row.id);
    expect((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.id } })).state).toBe(
      "sent",
    );
    expect(
      (await prisma.requestBudget.findUniqueOrThrow({ where: { key: shareKey() } })).count,
    ).toBe(2);
  });

  it("counts a message once, however many tries it takes", async () => {
    let failures = 1;
    const flaky: EmailProvider = {
      send: async (key, payload) => {
        if (failures-- > 0) throw new Error("provider unavailable");
        return capture.send(key, payload);
      },
    };
    const retrying = new EmailDelivery(prisma, flaky, secret, SUPPORT_DAILY_RESERVE + 2);
    const row = await notice();
    await retrying.deliver(row.id);
    expect((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.id } })).state).toBe(
      "pending",
    );
    // The retry is due after a back-off; bring it forward rather than wait.
    await prisma.emailOutbox.update({ where: { id: row.id }, data: { availableAt: new Date() } });
    await retrying.deliver(row.id);
    expect((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.id } })).state).toBe(
      "sent",
    );
    expect(
      (await prisma.requestBudget.findUniqueOrThrow({ where: { key: shareKey() } })).count,
    ).toBe(1);
  });
});
