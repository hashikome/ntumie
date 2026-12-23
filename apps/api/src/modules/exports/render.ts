import { publicOrigins } from "@ntumie/config/public-origins";
import type { DocumentFormat, HubExportFormat } from "@ntumie/types";
import { strToU8, Zip, ZipDeflate } from "fflate";
import { calendarDay } from "src/common/utils/time-zone";
import type { Collection } from "src/generated/prisma/client";
import {
  bundleNames,
  CONTENT_TYPES,
  dated,
  EXTENSIONS,
  type ExportCollection,
  slugOf,
} from "./export-document";
import { BOOKMARKS_FOOT, BOOKMARKS_HEAD, bookmarksFolder } from "./renderers/bookmarks.renderer";
import { CSV_HEADER, csvRows } from "./renderers/csv.renderer";
import { renderDocx } from "./renderers/docx.renderer";
import { renderMarkdown } from "./renderers/markdown.renderer";
import { renderPdf } from "./renderers/pdf.renderer";
import { xlsxWriter } from "./renderers/xlsx.renderer";

export interface ExportFile {
  filename: string;
  contentType: string;
  body: Buffer;
}

/** A collection's address on Ntumie, where a reference points from outside the export. */
export const collectionUrl = (id: string) =>
  new URL(`/c/${id}`, publicOrigins(process.env).webOrigin).href;

/**
 * One collection as a document, named after it and dated by `day` in the person's zone
 * ("starting-a-kitchen-garden-2026-12-23.pdf").
 */
export async function renderDocument(
  format: DocumentFormat,
  collection: ExportCollection,
  day: string,
): Promise<ExportFile> {
  const body =
    format === "pdf"
      ? await renderPdf(collection, collectionUrl)
      : format === "docx"
        ? await renderDocx(collection, collectionUrl)
        : renderMarkdown(collection, collectionUrl);
  return {
    filename: dated(`${slugOf(collection.title) || collection.id}.${EXTENSIONS[format]}`, day),
    contentType: CONTENT_TYPES[format],
    body,
  };
}

/** Where an export's bytes go as they are made. */
export type Push = (chunk: Uint8Array) => void;

/**
 * Manage's export of many collections, written a batch of collections at a time: `load` gives each
 * batch, and nothing of it is kept once it is written. One workbook, one bookmarks file or one CSV;
 * Markdown is a document per collection, zipped when there are several, each reference linking to its
 * file when that collection is in the same export. Dated by when it was asked for, in the person's
 * zone. Returns the file's name and type; its bytes went to `push`.
 */
export async function writeHubExport(
  format: HubExportFormat,
  batches: Collection[][],
  load: (batch: Collection[]) => Promise<ExportCollection[]>,
  zone: string,
  askedAt: Date,
  push: Push,
): Promise<Omit<ExportFile, "body">> {
  const day = calendarDay(askedAt, zone);
  const named = (name: string, type: keyof typeof CONTENT_TYPES) => ({
    filename: dated(name, day),
    contentType: CONTENT_TYPES[type],
  });
  const each = async (write: (collection: ExportCollection) => void) => {
    for (const batch of batches) for (const collection of await load(batch)) write(collection);
  };
  const all = batches.flat();
  if (format === "csv") {
    push(strToU8(CSV_HEADER));
    await each((c) => push(strToU8(csvRows(c))));
    return named("ntumie-links.csv", "csv");
  }
  if (format === "bookmarks") {
    push(strToU8(BOOKMARKS_HEAD));
    await each((c) => push(strToU8(bookmarksFolder(c))));
    push(strToU8(BOOKMARKS_FOOT));
    return named("ntumie-bookmarks.html", "bookmarks");
  }
  if (format === "markdown" && all.length === 1) {
    const [only] = await load(all);
    push(new Uint8Array(renderMarkdown(only, collectionUrl)));
    return named(`${slugOf(only.title) || only.id}.md`, "markdown");
  }
  const zip = zipTo(push);
  if (format === "xlsx") {
    const workbook = xlsxWriter(all, zone, zip.add);
    await each((c) => workbook.collection(c));
    workbook.finish();
    zip.end();
    return named("ntumie-collections.xlsx", "xlsx");
  }
  const names = bundleNames(all, EXTENSIONS.markdown);
  const hrefOf = (id: string) => names.get(id) ?? collectionUrl(id);
  await each((c) => zip.add(names.get(c.id) as string, new Uint8Array(renderMarkdown(c, hrefOf))));
  zip.end();
  return named("ntumie-documents.zip", "zip");
}

// A zip archive written file by file: each is compressed as it is added and goes straight out.
function zipTo(push: Push) {
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    push(chunk);
  });
  return {
    add(name: string, data: Uint8Array) {
      const file = new ZipDeflate(name, { level: 6 });
      zip.add(file);
      file.push(data, true);
    },
    end: () => zip.end(),
  };
}

/** Bytes kept in memory as they come, for a file made in the request. */
export function inMemory() {
  const chunks: Uint8Array[] = [];
  return {
    push: (chunk: Uint8Array) => void chunks.push(chunk),
    body: () => Buffer.concat(chunks),
  };
}

export const FORMAT_NAMES: Record<HubExportFormat, string> = {
  xlsx: "an Excel workbook",
  bookmarks: "browser bookmarks",
  markdown: "Markdown",
  csv: "CSV",
};
