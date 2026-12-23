import { documentLines, type ExportCollection, UNAVAILABLE } from "../export-document";

function escapeMarkdown(text: string) {
  return text.replace(/[\\`*_{}[\]()#+!<>|]/g, "\\$&").replace(/\r?\n/g, " ");
}
const target = (url: string) => `<${url.replaceAll(">", "%3E").replaceAll("<", "%3C")}>`;

// A collection as the prototype writes it: "- [Title](url) — what the page is about", its note under
// it; sections as headings with their descriptions. `hrefOf` says where a reference points: its own
// file in the same export, else the collection on Ntumie.
export function renderMarkdown(
  collection: ExportCollection,
  hrefOf: (collectionId: string) => string,
): Buffer {
  const lines = [`# ${escapeMarkdown(collection.title)}`, ""];
  if (collection.description) lines.push(escapeMarkdown(collection.description), "");
  for (const line of documentLines(collection, hrefOf)) {
    if (line.kind === "heading") lines.push("", `## ${escapeMarkdown(line.title)}`, "");
    else if (line.kind === "text") lines.push(escapeMarkdown(line.text), "");
    else {
      lines.push(
        line.kind === "link"
          ? `- [${escapeMarkdown(line.title)}](${target(line.url)})${
              line.description ? ` — ${escapeMarkdown(line.description)}` : ""
            }`
          : `- ${UNAVAILABLE}`,
      );
      if (line.note) lines.push(`  Note: ${escapeMarkdown(line.note)}`);
    }
  }
  return Buffer.from(
    `${lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trimEnd()}\n`,
    "utf8",
  );
}
