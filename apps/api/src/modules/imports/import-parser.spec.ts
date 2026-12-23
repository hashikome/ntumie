import { describe, expect, it } from "bun:test";
import { maxTags } from "@ntumie/types";
import type { ExportCollection } from "../exports/export-document";
import {
  BOOKMARKS_FOOT,
  BOOKMARKS_HEAD,
  bookmarksFolder,
} from "../exports/renderers/bookmarks.renderer";
import { CSV_HEADER, csvRows } from "../exports/renderers/csv.renderer";
import {
  collectionAbout,
  csvRecords,
  folderMatches,
  IMPORT_ROWS,
  importAddress,
  matchCollection,
  parseImport,
  sectionAbout,
} from "./import-parser";

const link = (title: string, url: string, extra: { tags?: string[]; note?: string } = {}) => ({
  kind: "link" as const,
  title,
  url,
  tags: extra.tags ?? [],
  note: extra.note,
  addedAt: new Date("2026-12-01T10:00:00Z"),
});
const garden: ExportCollection = {
  id: "c1",
  title: "Kitchen garden",
  description: "Beds, soil and what to plant.",
  visibility: "public",
  updatedAt: new Date("2026-12-01T10:00:00Z"),
  lead: [link("No-dig gardening", "https://fixture-links.dev/no-dig")],
  sections: [
    {
      title: "Planning",
      description: "Before the first bed.",
      entries: [
        link("Companion planting", "https://fixture-links.dev/companion", {
          tags: ["planning", "beds"],
          note: "=SUM(A1) is not a formula",
        }),
      ],
    },
  ],
};
const shape = (links: ReturnType<typeof parseImport>["links"]) =>
  links.map((l) => [l.address, l.fileTitle, l.folder, l.section, l.tags, l.note]);
const expected = [
  ["https://fixture-links.dev/no-dig", "No-dig gardening", "Kitchen garden", "", [], ""],
  [
    "https://fixture-links.dev/companion",
    "Companion planting",
    "Kitchen garden",
    "Planning",
    ["planning", "beds"],
    "=SUM(A1) is not a formula",
  ],
];

describe("reading an import file", () => {
  it("reads Export's bookmarks back: collections, sections, descriptions, tags and notes", () => {
    const parsed = parseImport(BOOKMARKS_HEAD + bookmarksFolder(garden) + BOOKMARKS_FOOT);
    expect(parsed.sourceKind).toBe("bookmarks");
    expect(shape(parsed.links)).toEqual(expected);
    expect(parsed.descriptions.collections).toEqual({
      "Kitchen garden": "Beds, soil and what to plant.",
    });
    expect(parsed.descriptions.sections).toEqual({
      "Kitchen garden": { Planning: "Before the first bed." },
    });
  });

  it("reads Export's CSV back, taking off the guard against formulas", () => {
    const parsed = parseImport(CSV_HEADER + csvRows(garden));
    expect(parsed.sourceKind).toBe("csv");
    expect(shape(parsed.links)).toEqual(expected);
    expect(parsed.descriptions.collections["Kitchen garden"]).toBe("Beds, soil and what to plant.");
    expect(parsed.descriptions.sections["Kitchen garden"]?.Planning).toBe("Before the first bed.");
  });

  it("reads columns by name, needs only url, and keeps sections listed without links", () => {
    const parsed = parseImport(
      "\uFEFFNotes,URL,Folder,Section,Tags,Extra\r\n" +
        'why,https://fixture-links.dev/a,Reading,Later,"one; two|three",x\r\n' +
        ",,Reading,Empty one,,\r\n" +
        ",https://fixture-links.dev/b,,,,\r\n",
    );
    expect(shape(parsed.links)).toEqual([
      ["https://fixture-links.dev/a", "", "Reading", "Later", ["one", "two", "three"], "why"],
      ["https://fixture-links.dev/b", "", "Imported", "", [], ""],
    ]);
    expect(parsed.emptySections).toEqual([{ folder: "Reading", section: "Empty one" }]);
    expect(() => parseImport("title,folder\nA,B\n")).toThrow("No links found");
    expect(() => csvRecords('url,title\n"broken,title')).toThrow();
  });

  it("keeps a bookmarks section folder with no links as an empty section", () => {
    const parsed = parseImport(
      `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p><DT><H3>Misc</H3><DL><p>
        <DT><H3>Later</H3><DL><p><DT><H3>Deeper</H3><DL><p><DT><A HREF="https://fixture-links.dev/a">A</A></DL><p></DL><p>
        <DT><H3>Empty one</H3><DL><p></DL><p>
      </DL><p></DL><p>`,
    );
    // A link in a folder deeper down still fills its section.
    expect(parsed.emptySections).toEqual([{ folder: "Misc", section: "Empty one" }]);
  });

  it("keeps folders named like an object's own properties as plain names", () => {
    const csv =
      "collection,collection description,section,section description,url\n" +
      "__proto__,Proto's own,constructor,Constructor's own,https://fixture-links.dev/a\n" +
      "constructor,Not a function,__proto__,Nor a prototype,https://fixture-links.dev/b\n";
    const parsed = parseImport(csv);
    expect(({} as Record<string, unknown>).constructor).toBe(Object);
    expect(({} as Record<string, unknown>).Constructor).toBeUndefined();
    expect(Object.keys(Object.prototype)).toEqual([]);
    // As the import reads them back, after they are stored as JSON.
    const stored = JSON.parse(JSON.stringify(parsed.descriptions));
    expect(collectionAbout(stored, "__proto__")).toBe("Proto's own");
    expect(sectionAbout(stored, "__proto__", "constructor")).toBe("Constructor's own");
    expect(collectionAbout(stored, "constructor")).toBe("Not a function");
    expect(sectionAbout(stored, "constructor", "__proto__")).toBe("Nor a prototype");
    expect(collectionAbout(stored, "toString")).toBeUndefined();
    expect(sectionAbout(stored, "Garden", "hasOwnProperty")).toBeUndefined();
  });

  it("strips browsers' wrappers and folds folders deeper than a section", () => {
    const parsed = parseImport(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
  <DL><p>
    <DT><A HREF="https://fixture-links.dev/loose">Loose &amp; free</A>
    <DT><H3>Recipes</H3>
    <DD>What we cook.
    <DL><p>
      <DT><H3>Soups</H3>
      <DL><p>
        <DT><H3>Winter</H3>
        <DL><p><DT><A HREF='https://fixture-links.dev/soup' TAGS="hot,winter">Lentil soup</A></DL><p>
      </DL><p>
    </DL><p>
  </DL><p>
  <DT><H3>Other bookmarks</H3>
  <DL><p><DT><A HREF="https://fixture-links.dev/other">Other</A></DL><p>
</DL><p>`);
    expect(parsed.links.map((l) => [l.fileTitle, l.folder, l.section, l.folded, l.tags])).toEqual([
      ["Loose & free", "Bookmarks", "", "", []],
      ["Lentil soup", "Recipes", "Soups", "Winter", ["hot", "winter"]],
      ["Other", "Bookmarks", "", "", []],
    ]);
    expect(parsed.descriptions.collections).toEqual({ Recipes: "What we cook." });
  });

  it("cuts long cells to what their columns hold", () => {
    const long = "x".repeat(400);
    const [row] = parseImport(
      `url,title,collection,section,note,tags\nhttps://fixture-links.dev/a,${long},${long},${long},${long},"${Array.from({ length: 40 }, (_, i) => `t${i}`).join(";")}"\n`,
    ).links;
    expect([row.fileTitle.length, row.folder.length, row.section.length, row.note.length]).toEqual([
      255, 255, 255, 280,
    ]);
    expect(row.tags).toHaveLength(maxTags);
  });

  it("accepts 5,000 links and refuses 5,001", () => {
    const csv = (n: number) =>
      `url\n${Array.from({ length: n }, (_, i) => `https://fixture-links.dev/${i}`).join("\n")}\n`;
    expect(parseImport(csv(IMPORT_ROWS)).links).toHaveLength(IMPORT_ROWS);
    expect(() => parseImport(csv(IMPORT_ROWS + 1))).toThrow("more than 5,000");
    const html = (n: number) =>
      `<DL><p>${Array.from({ length: n }, (_, i) => `<DT><A HREF="https://fixture-links.dev/${i}">${i}</A>`).join("")}</DL>`;
    expect(parseImport(html(IMPORT_ROWS)).links).toHaveLength(IMPORT_ROWS);
    expect(() => parseImport(html(IMPORT_ROWS + 1))).toThrow("more than 5,000");
  });

  it("makes each empty section once and counts it toward the file's limit", () => {
    const head = "collection,section,url\n";
    const parsed = parseImport(
      `${head}Garden,Soil,\nGarden,soil,\nGarden,Beds,\nGarden,Beds,https://fixture-links.dev/b\n`,
    );
    expect(parsed.emptySections).toEqual([{ folder: "Garden", section: "Soil" }]);
    const sections = (n: number) =>
      Array.from({ length: n }, (_, i) => `Garden,Section ${i},`).join("\n");
    const file = (n: number) => `${head}${sections(n)}\nGarden,,https://fixture-links.dev/a\n`;
    expect(parseImport(file(IMPORT_ROWS - 1)).emptySections).toHaveLength(IMPORT_ROWS - 1);
    expect(() => parseImport(file(IMPORT_ROWS))).toThrow("more than 5,000");
  });

  it("tells a file's kind in linear time, however its tags are left open", () => {
    const started = performance.now();
    try {
      parseImport(`url\n${"<a ".repeat(330_000)}`);
    } catch {}
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("refuses addresses that aren't public web links", () => {
    expect(importAddress("https://fixture-links.dev/a").failure).toBeNull();
    for (const bad of [
      "javascript:alert(1)",
      "ftp://fixture-links.dev/a",
      "https://user:pw@fixture-links.dev/",
      "https://fixture-links.dev:8080/",
      "http://127.0.0.1/",
      "not a link",
    ])
      expect(importAddress(bad).url).toBeNull();
    expect(importAddress(`https://fixture-links.dev/${"a".repeat(2100)}`).failure).toBe(
      "url_too_long",
    );
  });
});

describe("matching a folder to a collection", () => {
  it("matches an exact title first, then every word starting a word of the title", () => {
    const cols = [
      { title: "Composting at home" },
      { title: "Seed starting indoors" },
      { title: "Seeds" },
    ];
    expect(matchCollection("seeds", cols)?.title).toBe("Seeds");
    expect(matchCollection("Compost", cols)?.title).toBe("Composting at home");
    expect(matchCollection("Allotment", cols)).toBeUndefined();
    expect(folderMatches("Kitchen garden", "Starting a kitchen garden")).toBe(true);
    expect(folderMatches("Mapishi ya chakula", "Mapishi ya chakula cha jioni")).toBe(true);
    expect(folderMatches("Café notes", "Café notebook")).toBe(true);
    expect(folderMatches("Misc", "Miscellany")).toBe(true);
    expect(folderMatches("a b", "anything")).toBe(false);
  });
});
