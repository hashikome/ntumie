import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import postcss from "postcss";

// The app's stylesheet against the approved prototype's, rule by rule: for each selector both write
// (in the same media context), the final value of each property. It covers what the screen comparison
// can't open: popups, menus, toasts and states the prototype draws only on demand. A difference is a
// candidate: a rule elsewhere may win on the page, so check it in the browser before changing it.
//
//   bun run compare:prototype-css [--prototype <app.css>] [--app <globals.css>]

const root = resolve(import.meta.dir, "..");
const { values } = parseArgs({
  options: {
    prototype: {
      type: "string",
      default: resolve(root, "prototypes/ntumie-redesign/h-document/app.css"),
    },
    app: { type: "string", default: resolve(root, "apps/web/src/app/globals.css") },
  },
});

const value = (v: string) =>
  v
    .replace(/\s+/g, " ")
    .replace(/(^|[\s(,])0\./g, "$1.")
    .replace(/\s*([(),/])\s*/g, "$1")
    .trim()
    .toLowerCase();
// `:root .x` raises a rule's weight without changing what it styles, and `:where()` only lowers it.
const selector = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/^:root\s+/, "")
    .replace(/^:root(?=[.#[])/, "")
    .replace(/:where\(([^()]*)\)/g, "$1")
    .trim();

type Declared = { value: string; line: number };
function finalValues(path: string) {
  const rules = new Map<string, Record<string, Declared & { important: boolean }>>();
  postcss.parse(readFileSync(path, "utf8")).walkRules((rule) => {
    const context: string[] = [];
    for (let p = rule.parent; p && p.type !== "root"; p = p.parent)
      if (p.type === "atrule") {
        const at = p as postcss.AtRule;
        context.unshift(`@${at.name} ${value(at.params)}`);
      }
    if (context.some((c) => c.startsWith("@keyframes"))) return;
    for (const raw of rule.selectors) {
      const key = `${context.join(" ")}|${selector(raw)}`;
      const props = rules.get(key) ?? {};
      rule.each((node) => {
        if (node.type !== "decl" || node.prop.startsWith("--")) return;
        if (props[node.prop]?.important && !node.important) return;
        props[node.prop] = {
          value: value(node.value),
          important: node.important,
          line: node.source?.start?.line ?? 0,
        };
      });
      rules.set(key, props);
    }
  });
  return rules;
}

const prototype = finalValues(values.prototype);
const app = finalValues(values.app);
let count = 0;
for (const [key, props] of prototype) {
  const other = app.get(key);
  if (!other) continue;
  for (const [prop, mine] of Object.entries(props)) {
    const theirs = other[prop];
    if (!theirs || theirs.value === mine.value) continue;
    count++;
    console.log(
      `${key}  ${prop}: prototype ${mine.value} (line ${mine.line}), app ${theirs.value} (line ${theirs.line})`,
    );
  }
}
console.log(`\n${count} values differ on selectors both stylesheets write.`);
