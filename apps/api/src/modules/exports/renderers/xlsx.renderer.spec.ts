import { expect, it } from "bun:test";
import { strFromU8, unzipSync } from "fflate";
import type { Collection } from "src/generated/prisma/client";
import type { ExportCollection } from "../export-document";
import { inMemory, writeHubExport } from "../render";

// The workbook Manage's export writes for these collections, as one batch.
async function workbook(collections: ExportCollection[]) {
  const sink = inMemory();
  await writeHubExport(
    "xlsx",
    [collections.map((c) => ({ id: c.id, title: c.title }) as Collection)],
    async () => collections,
    "UTC",
    new Date(),
    sink.push,
  );
  return unzipSync(sink.body());
}

const collection = (title: string, url: string): ExportCollection => ({
  id: title,
  title,
  visibility: "public",
  updatedAt: new Date("2026-12-01T10:00:00Z"),
  lead: [
    { kind: "link", title: "A page", url, tags: [], addedAt: new Date("2026-12-01T10:00:00Z") },
  ],
  sections: [],
});

it("keeps within what Excel opens: no sheet called History, no over-long link address", async () => {
  const long = `https://fixture-links.dev/${"a".repeat(2100)}`;
  const files = await workbook([
    collection("History", "https://fixture-links.dev/short"),
    collection("Long", long),
  ]);
  const book = strFromU8(files["xl/workbook.xml"]);
  expect(book).not.toMatch(/<sheet name="History"/i);
  expect(book).toContain('<sheet name="History 2"');
  const rels = Object.keys(files)
    .filter((name) => name.startsWith("xl/worksheets/_rels/"))
    .map((name) => strFromU8(files[name]))
    .join("");
  expect(rels).toContain("https://fixture-links.dev/short");
  expect(rels).not.toContain(long);
  // The long address is still in its sheet, as text.
  const sheets = Object.keys(files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .map((name) => strFromU8(files[name]))
    .join("");
  expect(sheets).toContain(long);
});

it("links a reference to its collection's sheet when that collection is in the workbook", async () => {
  const history = collection("History", "https://fixture-links.dev/history");
  const garden: ExportCollection = {
    ...collection("Garden", "https://fixture-links.dev/garden"),
    sections: [
      {
        title: "Background",
        entries: [
          { kind: "reference", target: { id: "History", title: "History" } },
          { kind: "reference", target: { id: "elsewhere", title: "Elsewhere" } },
        ],
      },
    ],
  };
  const files = await workbook([garden, history]);
  const sheet = strFromU8(files["xl/worksheets/sheet2.xml"]);
  expect(sheet).toContain(`location="'History 2'!A1"`);
  expect(sheet).toContain("See “Elsewhere”");
  expect(sheet.match(/location=/g)).toHaveLength(1);
});
