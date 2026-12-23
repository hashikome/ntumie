import {
  type AuditFacts,
  auditActionLabels,
  auditStateLabels,
  type HubExportFormat,
} from "@ntumie/types";
import { importSourceName, links } from "./import-words";

export const auditActionLabel = (action: string) =>
  auditActionLabels[action as keyof typeof auditActionLabels] ?? action;

export const auditState = (state: string) => auditStateLabels[state] ?? state;

const formatNames: Record<HubExportFormat, string> = {
  xlsx: "Excel workbook",
  bookmarks: "Browser bookmarks",
  markdown: "Markdown",
  csv: "CSV",
};
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const collections = (n: number) => count(n, "collection", "collections");

/** What an export or an import held, as an entry's rows under What happened. */
export function auditFactRows(action: string, facts: AuditFacts): [string, string][] {
  const n = (key: keyof AuditFacts) => (facts[key] as number | undefined) ?? 0;
  if (action === "collections.export" && facts.format)
    return [
      [
        "Collections",
        facts.scope === "all"
          ? `All collections (${n("collections")})`
          : collections(n("collections")),
      ],
      ["Referenced collections", n("referenced") ? `${n("referenced")} included` : "Not included"],
      ["Links", links(n("links"))],
      ["Format", formatNames[facts.format]],
      [
        "Delivered",
        facts.delivery === "download"
          ? "Downloaded at once"
          : "Prepared, and a link emailed; it works for 7 days",
      ],
    ];
  if (action === "import.complete" && facts.source) {
    const made = n("madeCollections") + n("madeSections");
    return [
      ["From", importSourceName(facts.source)],
      [
        "Added",
        n("links") ? `${links(n("links"))} into ${collections(n("collections"))}` : "Nothing",
      ],
      [
        "Made new",
        made
          ? `${collections(n("madeCollections"))}, ${count(n("madeSections"), "section", "sections")}`
          : "Nothing",
      ],
      ["Still needing attention", links(n("attention"))],
    ];
  }
  if (action === "import.undo")
    return [
      ["Removed", `${links(n("links"))} taken back out of their collections`],
      [
        "Collections it made",
        n("removedCollections") + n("keptCollections")
          ? `${n("removedCollections")} removed, ${n("keptCollections")} kept`
          : "None",
      ],
    ];
  return [];
}
