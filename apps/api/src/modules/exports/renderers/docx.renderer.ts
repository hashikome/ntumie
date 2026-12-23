import { Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import {
  type DocumentLine,
  documentLines,
  type ExportCollection,
  UNAVAILABLE,
} from "../export-document";

const noteParagraph = (note: string) =>
  new Paragraph({
    indent: { left: 720 },
    children: [new TextRun({ text: `Note: ${note}`, italics: true })],
  });

function paragraphs(line: DocumentLine): Paragraph[] {
  if (line.kind === "heading")
    return [new Paragraph({ text: line.title, heading: HeadingLevel.HEADING_2 })];
  if (line.kind === "text") return [new Paragraph({ text: line.text })];
  const item =
    line.kind === "link"
      ? new Paragraph({
          bullet: { level: 0 },
          children: [
            new ExternalHyperlink({
              link: line.url,
              children: [new TextRun({ text: line.title, style: "Hyperlink" })],
            }),
            ...(line.description ? [new TextRun({ text: ` — ${line.description}` })] : []),
          ],
        })
      : new Paragraph({ bullet: { level: 0 }, text: UNAVAILABLE });
  return [item, ...(line.note ? [noteParagraph(line.note)] : [])];
}

export function renderDocx(
  collection: ExportCollection,
  hrefOf: (collectionId: string) => string,
): Promise<Buffer> {
  const children = [
    new Paragraph({ text: collection.title, heading: HeadingLevel.HEADING_1 }),
    ...(collection.description ? [new Paragraph({ text: collection.description })] : []),
    ...documentLines(collection, hrefOf).flatMap(paragraphs),
  ];
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}
