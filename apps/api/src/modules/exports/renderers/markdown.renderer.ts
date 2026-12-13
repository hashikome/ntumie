import { ExportDocument, exportLines } from "../export-document";

function escapeMarkdown(text: string) {
  return text.replace(/[\\`*_{}[\]()#+!<>|]/g, "\\$&").replace(/\r?\n/g, " ");
}
export function renderMarkdown(document: ExportDocument): Buffer {
  const lines = [`# ${escapeMarkdown(document.title)}`, ""];
  if (document.description) lines.push(document.description, "");
  for (const item of exportLines(document)) {
    // A link as the prototype writes it: "- [Title](url) — what the page is about", its note under it.
    if (item.kind === "link") {
      lines.push(
        `- [${escapeMarkdown(item.title)}](<${item.url.replaceAll(">", "%3E").replaceAll("<", "%3C")}>)${
          item.description ? ` — ${escapeMarkdown(item.description)}` : ""
        }`,
      );
      if (item.note) lines.push(`  Note: ${escapeMarkdown(item.note)}`);
    } else if (item.kind === "heading")
      lines.push("", `${"#".repeat(item.level)} ${escapeMarkdown(item.title)}`, "");
    else lines.push(escapeMarkdown(item.title), "");
  }
  return Buffer.from(`${lines.join("\n").trimEnd()}\n`, "utf8");
}
