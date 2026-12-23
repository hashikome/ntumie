import { expect, it } from "bun:test";
import type { Prisma } from "../generated/prisma/client";
import { recordAudit } from "./audit";

it("rejects authored content and secrets as audit state before touching persistence", () => {
  const tx = {} as Prisma.TransactionClient;
  for (const action of [
    "collection.published",
    "collection.updated",
    "collection.transferred_out",
  ] as const) {
    expect(() =>
      recordAudit(tx, {
        hubId: "unused",
        actorUserId: "unused",
        action,
        effect: {
          beforeState: "private content",
          afterState: "synthetic-secret",
          outcome: "success",
        },
      }),
    ).toThrow("Invalid bounded audit effect");
  }
});

it("rejects an export's or an import's facts outside their fixed choices and counts", () => {
  const tx = {} as Prisma.TransactionClient;
  const base = { hubId: "unused", actorUserId: "unused" };
  const export_ = {
    format: "csv",
    scope: "all",
    delivery: "download",
    collections: 2,
    referenced: 0,
    links: 9,
  } as const;
  for (const input of [
    // A free-text value, a count that isn't one, a key missing, a key another action owns.
    { action: "collections.export", facts: { ...export_, format: "notes.txt" } },
    { action: "collections.export", facts: { ...export_, links: -1 } },
    { action: "collections.export", facts: { ...export_, links: 1.5 } },
    { action: "collections.export", facts: { ...export_, delivery: undefined } },
    { action: "collections.export", facts: { ...export_, source: "csv" } },
    { action: "import.undo", facts: { links: 1, removedCollections: 0 } },
    { action: "collection.published", facts: { links: 1 } },
  ])
    expect(() => recordAudit(tx, { ...base, ...input } as never)).toThrow("Invalid audit facts");
});
