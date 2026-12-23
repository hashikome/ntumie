import { expect, it } from "bun:test";
import type { HubExportFormat } from "@ntumie/types";
import type { Collection } from "src/generated/prisma/client";
import type { ExportCollection } from "./export-document";
import { writeHubExport } from "./render";

const collection = (id: string): ExportCollection => ({
  id,
  title: `Collection ${id}`,
  visibility: "public",
  updatedAt: new Date("2026-12-01T10:00:00Z"),
  lead: [
    {
      kind: "link",
      title: "A page",
      url: `https://fixture-links.dev/${id}`,
      tags: [],
      addedAt: new Date("2026-12-01T10:00:00Z"),
    },
  ],
  sections: [],
});

it("stops at once, in every format, when where it writes refuses more", async () => {
  const collections = ["a", "b", "c"].map(collection);
  for (const format of ["xlsx", "bookmarks", "markdown", "csv"] as HubExportFormat[]) {
    let loaded = 0;
    let pushes = 0;
    const full = new Error("full");
    const writing = writeHubExport(
      format,
      collections.map((c) => [{ id: c.id, title: c.title } as Collection]),
      async ([c]) => {
        loaded++;
        return collections.filter((x) => x.id === c.id);
      },
      "UTC",
      new Date(),
      () => {
        if (++pushes > 1) throw full;
      },
    );
    await expect(writing).rejects.toBe(full);
    // Nothing past the batch being written is loaded.
    expect(loaded).toBeLessThan(collections.length);
  }
});
