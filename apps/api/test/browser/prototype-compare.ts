import type { Page } from "@playwright/test";
import type { Seeded } from "./prototype-seed";

// Where each of the prototype's screens lives in the app, and what to measure on both.

export type Mapped =
  | { route: string; persona: string; path: string }
  | { route: string; reason: string };

const settings: Record<string, string> = {
  "": "/settings/account",
  account: "/settings/account",
  security: "/settings/security",
  notifications: "/settings/notifications",
  device: "/settings/device",
  close: "/settings/leave",
};
// Later steps need the flow begun on the first (a cold open returns there), so only these open cold.
const signInSteps: Record<string, string> = {
  "": "/sign-in",
  reset: "/sign-in/reset",
  newpass: "/sign-in/new-password",
};
const signUpSteps: Record<string, string> = { "": "/sign-up" };

/** The app path for a prototype route ("<persona>-<screen>[/more]"), or why there is none yet. */
export function mapRoute(route: string, seeded: Seeded): Mapped {
  const dash = route.indexOf("-");
  const persona = route.slice(0, dash);
  const [screen, ...rest] = route.slice(dash + 1).split("/");
  const sub = rest.join("/");
  const at = (path: string): Mapped => ({ route, persona, path });
  const none = (reason: string): Mapped => ({ route, reason });
  const collection = (id: string) => {
    const uuid = seeded.collections[id];
    if (!uuid) return none(`no seeded collection "${id}"`);
    return at(seeded.linkKeys[id] ? `/c/${uuid}?k=${seeded.linkKeys[id]}` : `/c/${uuid}`);
  };
  switch (screen) {
    case "landing":
    case "site":
      return sub === "about" ? at("/about") : sub ? none("no app screen") : at("/");
    case "about":
    case "privacy":
    case "terms":
      return at(`/${screen}`);
    case "c":
      return collection(sub);
    case "hub": {
      const [hub] = rest;
      if (rest[1] === "visitor")
        return seeded.handles[hub]
          ? { route, persona: "visitor", path: `/@${seeded.handles[hub]}` }
          : none(`no seeded hub "${hub}"`);
      return seeded.handles[hub] ? at(`/@${seeded.handles[hub]}`) : none(`no seeded hub "${hub}"`);
    }
    case "home":
      return at(sub ? `/home/${sub}` : "/home");
    case "discover":
      if (!sub) return at("/discover");
      if (sub === "hubs") return at("/discover?tab=hubs");
      if (rest[0] === "tag") return at(`/discover?tag=${encodeURIComponent(rest[1])}`);
      if (rest[0] === "search") return at(`/discover?q=${encodeURIComponent(rest[1])}`);
      return none("no app screen");
    case "help":
      return at(sub ? `/help/${sub}` : "/help");
    case "signin":
      return sub in signInSteps ? at(signInSteps[sub]) : none("needs the sign-in flow begun");
    case "signup":
      return sub in signUpSteps ? at(signUpSteps[sub]) : none("needs the sign-up flow begun");
    case "start":
      return at("/start");
    case "save":
      return at("/capture");
    case "newhub":
      return at("/hubs/new");
    case "notifications":
      return at("/notifications");
    case "settings":
      return sub in settings ? at(settings[sub]) : none("no app screen");
    case "manage": {
      if (rest[0] === "overview") return at("/manage");
      if (rest[0] === "analytics" && rest[1])
        return seeded.collections[rest[1]]
          ? at(`/manage/analytics/${seeded.collections[rest[1]]}`)
          : none(`no seeded collection "${rest[1]}"`);
      if (rest[0] === "import" && rest[1]) return none("needs an import draft");
      if (rest[0] === "accounts" && rest[1]) return none("needs the reported account");
      if (rest.length > 1) return none("a dialog: needs the step that opens it");
      return at(`/manage/${rest[0]}`);
    }
    case "invite":
      return none("needs an invitation token");
    default:
      return none("no app screen");
  }
}

export type Box = { x: number; y: number; w: number; h: number };
export type Landmarks = {
  url: string;
  bar: Box | null;
  /** The column the title sits in. */
  column: Box | null;
  /** The page's, the bar's and the title's colours: the theme, as each side resolved it. */
  colors: { page: string; bar: string | null; text: string };
  h1: { text: string; box: Box; size: number; weight: number } | null;
  headings: { tag: string; text: string; size: number; weight: number }[];
  buttons: { text: string; box: Box }[];
  /** Each labelled field: its label's font, the field's box and padding, and the gap above it. */
  fields: {
    label: string;
    size: number;
    weight: number;
    box: Box;
    padding: string;
    background: string;
  }[];
  lines: string[];
  /** Each component by its tag and classes (the first shown one): the styles the browser resolved. */
  components: Record<string, Record<string, string>>;
};

/** The computed properties compared per component: shape, colour, type and size. */
const COMPONENT_PROPS = [
  "border-top-left-radius",
  "background-color",
  "color",
  "font-size",
  "font-weight",
  "height",
  "padding",
  "margin",
  "line-height",
  "border-top-width",
  "border-top-color",
  "box-shadow",
  "gap",
] as const;

/** The page's landmarks, by tag and role, since class names differ between the two. */
export function measure(page: Page): Promise<Landmarks> {
  return page.evaluate((props) => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      };
    };
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        r.width > 0 && r.height > 0 && style.visibility !== "hidden" && style.display !== "none"
      );
    };
    const font = (el: Element) => {
      const style = getComputedStyle(el);
      return { size: Number.parseFloat(style.fontSize), weight: Number(style.fontWeight) };
    };
    const words = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
    const bar = [...document.querySelectorAll("header.bar, header")].find(shown) ?? null;
    const h1 = [...document.querySelectorAll("h1")].find(shown) ?? null;
    // The column the title sits in: the title and the headings lined up with it (within 48px), so
    // side lists and panels beside it don't count.
    const lined = h1
      ? [h1, ...document.querySelectorAll("h2, h3")]
          .filter(shown)
          .map((el) => el.getBoundingClientRect())
          .filter((r) => Math.abs(r.x - h1.getBoundingClientRect().x) <= 48)
      : [];
    const left = Math.min(...lined.map((r) => r.x));
    const column = lined.length
      ? {
          x: Math.round(left),
          y: 0,
          w: Math.round(Math.max(...lined.map((r) => r.right)) - left),
          h: 0,
        }
      : null;
    const buttons = [...document.body.querySelectorAll("button, a.btn, [role=button]")]
      .filter(shown)
      .map((el) => ({
        text: words(el) || el.getAttribute("aria-label") || "",
        box: box(el) as Box,
      }));
    return {
      url: location.pathname + location.search + location.hash,
      bar: box(bar),
      column,
      colors: {
        page: getComputedStyle(document.body).backgroundColor,
        bar: bar ? getComputedStyle(bar).backgroundColor : null,
        text: getComputedStyle(h1 ?? document.body).color,
      },
      h1: h1 ? { text: words(h1), box: box(h1) as Box, ...font(h1) } : null,
      headings: [...document.querySelectorAll("h2, h3")]
        .filter(shown)
        .map((el) => ({ tag: el.tagName.toLowerCase(), text: words(el), ...font(el) })),
      buttons,
      fields: [...document.querySelectorAll("label[for]")].filter(shown).flatMap((label) => {
        const field = document.getElementById(label.getAttribute("for") ?? "");
        if (
          !field ||
          !shown(field) ||
          !field.matches("input:not([type=checkbox]):not([type=radio]), textarea, select")
        )
          return [];
        const style = getComputedStyle(field);
        return [
          {
            label: words(label),
            ...font(label),
            box: box(field) as Box,
            padding: style.padding,
            background: style.backgroundColor,
          },
        ];
      }),
      lines: document.body.innerText
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean),
      components: (() => {
        const found: Record<string, Record<string, string>> = {};
        for (const el of document.body.querySelectorAll("[class]")) {
          if (el.closest("svg") || !shown(el)) continue;
          const key = `${el.tagName.toLowerCase()}.${[...el.classList].sort().join(".")}`;
          if (found[key]) continue;
          const style = getComputedStyle(el);
          found[key] = Object.fromEntries(props.map((p) => [p, style.getPropertyValue(p)]));
        }
        return found;
      })(),
    };
  }, COMPONENT_PROPS);
}

type Difference = { what: string; prototype: unknown; app: unknown };

const near = (a: number, b: number) => Math.abs(a - b) <= 2;
const digits = (line: string) => line.replace(/\d[\d,.]*/g, "#");

/** The differences that matter: boxes off by more than 2px, fonts, buttons and words. */
export function compare(proto: Landmarks, app: Landmarks) {
  const found: Difference[] = [];
  const boxes = (what: string, a: Box | null, b: Box | null, keys: (keyof Box)[]) => {
    if (!a || !b) {
      if (a || b) found.push({ what: `${what}: missing`, prototype: a, app: b });
      return;
    }
    for (const k of keys)
      if (!near(a[k], b[k])) found.push({ what: `${what} ${k}`, prototype: a[k], app: b[k] });
  };
  boxes("bar", proto.bar, app.bar, ["h"]);
  for (const key of ["page", "bar", "text"] as const)
    if (proto.colors[key] !== app.colors[key])
      found.push({ what: `${key} colour`, prototype: proto.colors[key], app: app.colors[key] });
  boxes("title column", proto.column, app.column, ["x", "w"]);
  if (proto.h1?.text !== app.h1?.text)
    found.push({ what: "h1 text", prototype: proto.h1?.text ?? null, app: app.h1?.text ?? null });
  if (proto.h1 && app.h1) {
    boxes("h1", proto.h1.box, app.h1.box, ["x", "y", "w", "h"]);
    if (!near(proto.h1.size, app.h1.size) || proto.h1.weight !== app.h1.weight)
      found.push({
        what: "h1 font",
        prototype: `${proto.h1.size}px ${proto.h1.weight}`,
        app: `${app.h1.size}px ${app.h1.weight}`,
      });
  }
  const heads = new Map(app.headings.map((h) => [`${h.tag} ${h.text}`, h]));
  for (const h of proto.headings) {
    const other = heads.get(`${h.tag} ${h.text}`);
    if (!other) found.push({ what: `${h.tag} missing`, prototype: h.text, app: null });
    else if (!near(h.size, other.size) || h.weight !== other.weight)
      found.push({
        what: `${h.tag} font "${h.text}"`,
        prototype: `${h.size}px ${h.weight}`,
        app: `${other.size}px ${other.weight}`,
      });
  }
  const protoHeads = new Set(proto.headings.map((h) => `${h.tag} ${h.text}`));
  for (const h of app.headings)
    if (!protoHeads.has(`${h.tag} ${h.text}`))
      found.push({ what: `${h.tag} extra`, prototype: null, app: h.text });
  const appButtons = new Map(app.buttons.map((b) => [b.text, b.box]));
  for (const b of proto.buttons) {
    const other = appButtons.get(b.text);
    if (!other) found.push({ what: "button missing", prototype: b.text, app: null });
    else if (!near(b.box.h, other.h))
      found.push({ what: `button "${b.text}" h`, prototype: b.box.h, app: other.h });
  }
  const appFields = new Map(app.fields.map((f) => [f.label, f]));
  for (const f of proto.fields) {
    const other = appFields.get(f.label);
    if (!other) {
      found.push({ what: "field missing", prototype: f.label, app: null });
      continue;
    }
    if (!near(f.size, other.size) || f.weight !== other.weight)
      found.push({
        what: `label font "${f.label}"`,
        prototype: `${f.size}px ${f.weight}`,
        app: `${other.size}px ${other.weight}`,
      });
    boxes(`field "${f.label}"`, f.box, other.box, ["h", "w"]);
    if (f.padding !== other.padding)
      found.push({ what: `field padding "${f.label}"`, prototype: f.padding, app: other.padding });
    if (f.background !== other.background)
      found.push({
        what: `field colour "${f.label}"`,
        prototype: f.background,
        app: other.background,
      });
    if (proto.h1 && app.h1 && f === proto.fields[0])
      boxes(
        "title to first field",
        { x: 0, y: f.box.y - proto.h1.box.y, w: 0, h: 0 },
        { x: 0, y: other.box.y - app.h1.box.y, w: 0, h: 0 },
        ["y"],
      );
  }
  const protoButtons = new Set(proto.buttons.map((b) => b.text));
  for (const b of app.buttons)
    if (!protoButtons.has(b.text))
      found.push({ what: "button extra", prototype: null, app: b.text });
  // A component both sides draw (the same tag and classes) must resolve to the same styles: its
  // corner, colours, type and size, so a rule the prototype applies to it can't be left out.
  // What can't be seen is left out: screen-reader-only text, a corner or border colour on a box with
  // neither fill nor border, a gap where there is no flex or grid, and the height of text, which
  // follows its words; a control's height counts.
  const control = /^(button|input|select|textarea|summary)\.|^a\..*\b(btn|chip|pick-t)\b/;
  const clear = (c: string | undefined) => !c || c === "rgba(0, 0, 0, 0)" || /\/ 0\)$/.test(c);
  const painted = (x: Record<string, string>) =>
    !clear(x["background-color"]) || x["border-top-width"] !== "0px";
  for (const [key, styles] of Object.entries(proto.components)) {
    const other = app.components[key];
    if (!other || key.includes(".sr-only")) continue;
    for (const [prop, value] of Object.entries(styles)) {
      const mine = other[prop];
      if (value === mine) continue;
      if (prop === "height" && (!control.test(key) || near(parseFloat(value), parseFloat(mine))))
        continue;
      if (prop === "gap" && (value === "normal" || mine === "normal")) continue;
      if (prop === "border-top-left-radius" && !painted(styles) && !painted(other)) continue;
      if (
        prop === "border-top-color" &&
        styles["border-top-width"] === "0px" &&
        other["border-top-width"] === "0px"
      )
        continue;
      found.push({ what: `${key} ${prop}`, prototype: value, app: mine });
    }
  }
  return { differences: found, text: wordDiff(proto.lines.join(" "), app.lines.join(" ")) };
}

/**
 * The words that differ, as runs in reading order (line breaks don't count: the two wrap differently).
 * A run whose only change is its numbers is the data's, not the design's.
 */
function wordDiff(prototype: string, app: string) {
  const a = prototype.split(" ").filter(Boolean).slice(0, 4000);
  const b = app.split(" ").filter(Boolean).slice(0, 4000);
  // Longest common subsequence, from the end, then walked from the start.
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  const runs: { prototype: string; app: string }[] = [];
  let i = 0;
  let j = 0;
  let removed: string[] = [];
  let added: string[] = [];
  const flush = () => {
    if (removed.length || added.length)
      runs.push({ prototype: removed.join(" "), app: added.join(" ") });
    removed = [];
    added = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (
      j >= b.length ||
      (i < a.length && table[(i + 1) * width + j] >= table[i * width + j + 1])
    )
      removed.push(a[i++]);
    else added.push(b[j++]);
  }
  flush();
  return {
    changed: runs.filter((r) => digits(r.prototype) !== digits(r.app)),
    numbersOnly: runs.filter((r) => digits(r.prototype) === digits(r.app)),
  };
}
