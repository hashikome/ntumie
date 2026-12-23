import { strToU8 } from "fflate";
import { calendarDay } from "src/common/utils/time-zone";
import { type ExportCollection, type ExportLink, groupsOf, UNAVAILABLE } from "../export-document";

// An Excel workbook as the board lays it out: an Overview sheet (a row per collection, each linking
// to its sheet), then a sheet per collection: each section a bold row with its description beside
// it, then its links (title, clickable link, tags, note, who added it, the day). Frozen header,
// filters, set widths. For reading and passing on; CSV is the one that imports back. Every cell is an
// inline string or a number, never a formula.

// XML 1.0 refuses these characters, which fetched page titles sometimes carry.
const invalid =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these are exactly the characters to remove.
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const xml = (text: string) =>
  text
    .replace(invalid, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const column = (i: number) => String.fromCharCode(65 + i);
const ACCESS: Record<string, string> = {
  public: "Public",
  link: "Anyone with the link",
  private: "Only people with access",
};

// Styles: 0 plain, 1 bold, 2 link, 3 wrapped, 4 grey italic wrapped (a description), 5 grey.
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF1F3FBF"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF5B6475"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF5B6475"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_RELS = "http://schemas.openxmlformats.org/package/2006/relationships";

interface Row {
  cells: Array<string | number | undefined>;
  styles?: number[];
  /** A link to another sheet (Overview) or an address, on the cell at this column. */
  link?: { column: number; sheet?: string; url?: string };
  /** Merge the cells from B to the last column (a section's description). */
  merge?: boolean;
}

function cell(row: number, i: number, value: string | number | undefined, style = 0) {
  if (value === undefined || value === "") return "";
  const s = style ? ` s="${style}"` : "";
  return typeof value === "number"
    ? `<c r="${column(i)}${row}"${s}><v>${value}</v></c>`
    : `<c r="${column(i)}${row}" t="inlineStr"${s}><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}

function sheet(head: string[], widths: number[], rows: Row[]) {
  const last = `${column(head.length - 1)}${rows.length + 1}`;
  const data = [
    `<row r="1">${head.map((h, i) => cell(1, i, h, 1)).join("")}</row>`,
    ...rows.map(
      (r, k) =>
        `<row r="${k + 2}">${r.cells.map((v, i) => cell(k + 2, i, v, r.styles?.[i] ?? 0)).join("")}</row>`,
    ),
  ].join("");
  const merges = rows.flatMap((r, k) =>
    r.merge ? [`<mergeCell ref="B${k + 2}:${column(head.length - 1)}${k + 2}"/>`] : [],
  );
  const external: string[] = [];
  const links = rows.flatMap((r, k) => {
    // Excel refuses a workbook with a link address longer than this; such a link stays as text.
    if (!r.link || (r.link.url?.length ?? 0) > 2079) return [];
    const ref = `${column(r.link.column)}${k + 2}`;
    if (r.link.sheet)
      return [
        `<hyperlink ref="${ref}" location="'${xml(r.link.sheet.replaceAll("'", "''"))}'!A1"/>`,
      ];
    external.push(r.link.url ?? "");
    return [`<hyperlink ref="${ref}" r:id="rId${external.length}"/>`];
  });
  const body = `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${RELS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${data}</sheetData><autoFilter ref="A1:${last}"/>${merges.length ? `<mergeCells count="${merges.length}">${merges.join("")}</mergeCells>` : ""}${links.length ? `<hyperlinks>${links.join("")}</hyperlinks>` : ""}</worksheet>`;
  const rels = external.length
    ? `${HEAD}<Relationships xmlns="${PACKAGE_RELS}">${external.map((url, k) => `<Relationship Id="rId${k + 1}" Type="${RELS}/hyperlink" Target="${xml(url)}" TargetMode="External"/>`).join("")}</Relationships>`
    : null;
  return { body, rels, filter: `$A$1:$${column(head.length - 1)}$${rows.length + 1}` };
}

// A sheet's name: at most 31 characters, none of []:*?/\, no apostrophe at either end, unique
// whatever the case, and never "History", which Excel keeps for itself.
function sheetNames(collections: Array<{ title: string }>) {
  const used = new Set(["overview", "history"]);
  return collections.map((c) => {
    const base =
      c.title
        .replace(invalid, "")
        .replace(/[[\]:*?/\\]/g, " ")
        .replace(/^'+|'+$/g, "")
        .trim()
        .slice(0, 31)
        .trim() || "Collection";
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base.slice(0, 27).trim()} ${k}`;
    used.add(name.toLowerCase());
    return name;
  });
}

const linksOf = (c: ExportCollection) =>
  groupsOf(c).flatMap((g) => g.entries.filter((e): e is ExportLink => e.kind === "link"));

/**
 * A workbook written a collection at a time, so only one collection's sheet is in memory: `add`
 * takes each file of the package as it is made. Every collection is named up front (its sheet name,
 * where references lead), then given to `collection` in that order; `finish` writes the Overview and
 * the workbook's index.
 */
export function xlsxWriter(
  collections: Array<{ id: string; title: string }>,
  zone: string,
  add: (name: string, data: Uint8Array) => void,
) {
  const names = sheetNames(collections);
  const sheetOf = new Map(collections.map((c, i) => [c.id, names[i]]));
  const overview: Row[] = [];
  const filters: string[] = [];
  // The package's own files first, where readers that sniff a file's type look for them.
  add(
    "[Content_Types].xml",
    strToU8(
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${["Overview", ...names].map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    ),
  );
  add(
    "_rels/.rels",
    strToU8(
      `${HEAD}<Relationships xmlns="${PACKAGE_RELS}"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
  );
  add("xl/styles.xml", strToU8(STYLES));
  return {
    collection(c: ExportCollection) {
      const index = overview.length;
      overview.push({
        cells: [
          c.title,
          c.description,
          c.sections.length,
          linksOf(c).length,
          ACCESS[c.visibility],
          calendarDay(c.updatedAt, zone),
        ],
        styles: [2, 3],
        link: { column: 0, sheet: names[index] },
      });
      const rows: Row[] = [];
      for (const group of groupsOf(c)) {
        if (group.title)
          rows.push({
            cells: [group.title, group.description],
            styles: [1, 4],
            merge: !!group.description,
          });
        for (const entry of group.entries)
          rows.push(
            entry.kind === "link"
              ? {
                  cells: [
                    "",
                    entry.title,
                    entry.url,
                    entry.tags.join(", "),
                    entry.note,
                    entry.addedBy,
                    calendarDay(entry.addedAt, zone),
                  ],
                  styles: [0, 0, 2, 0, 3],
                  link: { column: 2, url: entry.url },
                }
              : {
                  cells: ["", entry.target ? `See “${entry.target.title}”` : UNAVAILABLE],
                  styles: [0, 5],
                  // A collection that is in the workbook too opens at its sheet.
                  ...(entry.target && sheetOf.has(entry.target.id)
                    ? { link: { column: 1, sheet: sheetOf.get(entry.target.id) } }
                    : {}),
                },
          );
      }
      const made = sheet(
        ["Section", "Title", "Link", "Tags", "Note", "Added by", "Added"],
        [24, 44, 50, 20, 40, 14, 12],
        rows,
      );
      written(index + 2, made);
      filters[index + 1] = made.filter;
    },
    finish() {
      const made = sheet(
        ["Collection", "Description", "Sections", "Links", "General access", "Updated"],
        [34, 60, 10, 8, 24, 14],
        overview,
      );
      written(1, made);
      filters[0] = made.filter;
      const all = ["Overview", ...names];
      add(
        "xl/workbook.xml",
        strToU8(
          `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets>${all.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><definedNames>${all.map((n, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(n.replaceAll("'", "''"))}'!${filters[i]}</definedName>`).join("")}</definedNames></workbook>`,
        ),
      );
      add(
        "xl/_rels/workbook.xml.rels",
        strToU8(
          `${HEAD}<Relationships xmlns="${PACKAGE_RELS}">${all.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${RELS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${all.length + 1}" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
        ),
      );
    },
  };

  function written(number: number, made: ReturnType<typeof sheet>) {
    add(`xl/worksheets/sheet${number}.xml`, strToU8(made.body));
    if (made.rels) add(`xl/worksheets/_rels/sheet${number}.xml.rels`, strToU8(made.rels));
  }
}
