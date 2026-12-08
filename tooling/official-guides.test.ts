import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { officialGuides } from "../apps/api/src/operations/official-guides";

// Every official guide's link (the API's startup content) opens a Help answer the web has written.
test("each official guide links to a written Help answer", () => {
  const help = readFileSync(join(import.meta.dir, "../apps/web/src/lib/help-topics.tsx"), "utf8");
  const answers = new Set([...help.matchAll(/^ {4}id: "([a-z-]+)",$/gm)].map((m) => m[1]));
  expect(answers.size).toBeGreaterThan(20);
  const topics = officialGuides.flatMap((g) =>
    g.sections.flatMap((s) => s.links.map((l) => l.topic)),
  );
  for (const topic of topics) expect(answers).toContain(topic);
  expect(officialGuides).toHaveLength(5);
});
