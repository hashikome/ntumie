import { type ExportCollection, type ExportLink, groupsOf } from "../export-document";

/** Export's columns, Import's template, and Download your data's collections.csv. */
const CSV_COLUMNS = [
  "collection",
  "collection description",
  "section",
  "section description",
  "url",
  "title",
  "tags",
  "note",
] as const;

// A spreadsheet runs a cell starting with one of these as a formula; a leading ' keeps it text, and
// Import takes that one ' off again.
const formulaStart = /^[=+\-@\t\r]/;
function csvCell(value: string | undefined) {
  const text = value ?? "";
  return `"${(formulaStart.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}

export const csvLine = (cells: Array<string | undefined>) => cells.map(csvCell).join(",");

/** The CSV's first line, its column names. */
export const CSV_HEADER = `${CSV_COLUMNS.join(",")}\n`;

// One collection's lines: one per link. Its and a section's descriptions sit on their first row only
// (Import reads them once); a section with no links (only references) keeps a row without a URL, and
// so does a collection with neither, so it isn't lost. References themselves don't travel: they are
// Ntumie's own.
export function csvRows(collection: ExportCollection): string {
  let firstOfCollection = true;
  const lines = groupsOf(collection)
    .flatMap((group) => {
      const links = group.entries.filter((e): e is ExportLink => e.kind === "link");
      let firstOfSection = true;
      return (links.length ? links : group.title ? [undefined] : []).map((link) => {
        const line = csvLine([
          collection.title,
          firstOfCollection ? collection.description : "",
          group.title,
          firstOfSection ? group.description : "",
          link?.url,
          link?.title,
          link?.tags.join(";"),
          link?.note,
        ]);
        firstOfCollection = false;
        firstOfSection = false;
        return `${line}\n`;
      });
    })
    .join("");
  return lines || `${csvLine([collection.title, collection.description])}\n`;
}
