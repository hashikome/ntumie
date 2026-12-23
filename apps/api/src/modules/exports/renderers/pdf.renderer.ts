import PDFDocument from "pdfkit";
import {
  type DocumentLine,
  documentLines,
  type ExportCollection,
  UNAVAILABLE,
} from "../export-document";

const LINK_COLOR = "#1155cc";
const TEXT_COLOR = "#111111";
const MUTED_COLOR = "#555555";

function writeLink(
  doc: PDFKit.PDFDocument,
  link: Extract<DocumentLine, { kind: "link" | "unavailable" }>,
): void {
  if (link.kind === "link")
    doc
      .font("Helvetica")
      .fontSize(11)
      .fillColor(LINK_COLOR)
      .text(link.title, { link: link.url, underline: true });
  else doc.font("Helvetica").fontSize(11).fillColor(MUTED_COLOR).text(UNAVAILABLE);
  if (link.kind === "link" && link.description)
    doc.font("Helvetica").fontSize(10).fillColor(MUTED_COLOR).text(link.description);
  if (link.note)
    doc
      .font("Helvetica-Oblique")
      .fontSize(10)
      .fillColor(TEXT_COLOR)
      .text(`Note: ${link.note}`, { indent: 12 });
  doc.moveDown(0.35);
}

export function renderPdf(
  collection: ExportCollection,
  hrefOf: (collectionId: string) => string,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 72, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.font("Helvetica-Bold").fontSize(20).fillColor(TEXT_COLOR).text(collection.title);
    doc.moveDown(0.75);
    if (collection.description) {
      doc.font("Helvetica").fontSize(11).fillColor(TEXT_COLOR).text(collection.description);
      doc.moveDown(0.75);
    }

    for (const line of documentLines(collection, hrefOf)) {
      if (line.kind === "link" || line.kind === "unavailable") writeLink(doc, line);
      else {
        doc.moveDown(0.5);
        doc
          .font(line.kind === "heading" ? "Helvetica-Bold" : "Helvetica")
          .fontSize(line.kind === "heading" ? 15 : 11)
          .fillColor(TEXT_COLOR)
          .text(line.kind === "heading" ? line.title : line.text);
        doc.moveDown(0.5);
      }
    }

    doc.end();
  });
}
