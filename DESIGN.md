---
name: "Ntumie"
description: "Good links belong together: a cobalt document on a tinted page, one control shape, one field, one card."
# The colour roles every Hashikome DESIGN.md defines (the Material roles of Google's DESIGN.md spec),
# as the locked redesign (prototype h-document, locked 8 December 2026) uses Ntumie's tokens: in light
# the page is the tinted surface and the sheet, cards, menus, dialogs and fields are white; in dark the
# page is the darkest tone and the sheet a step lighter.
colors:
  primary: "oklch(0.438 0.202 266)"            # #1e3fbf  filled buttons, selected state
  on-primary: "oklch(1 0 0)"                   # #ffffff  8.33:1
  secondary: "oklch(0.445 0.054 273)"          # #4a5272  = muted text; never a fill
  on-secondary: "oklch(1 0 0)"                 # #ffffff  7.66:1
  error: "oklch(0.48 0.17 25)"                 # #a92227  = danger: destructive text and the red confirm
  on-error: "oklch(1 0 0)"                     # #ffffff  7.15:1
  secondary-container: "oklch(0.945 0.023 275)"     # #e8ecfd = primary-soft: a selected item's fill
  on-secondary-container: "oklch(0.438 0.202 266)"  # #1e3fbf = link: its text, 7.08:1
  light:
    surface: "oklch(0.971 0.01 273)"           # #f3f5fc  the page (frame): bar, side lists, the Discussion margin
    on-surface: "oklch(0.212 0.058 271)"       # #0f1633  ink
    on-surface-variant: "oklch(0.445 0.054 273)"  # #4a5272 muted, 7.04:1 on surface
    surface-container: "oklch(1 0 0)"          # #ffffff  the sheet: document, cards, menus, dialogs, fields
    outline: "oklch(0.606 0.037 272)"          # #7a8199  border: every editable field's edge, 3.87:1
    outline-variant: "oklch(0.923 0.018 272)"  # #e1e5f2  divider: card edges, row and toolbar rules
  dark:
    primary: "oklch(0.529 0.217 267)"          # #3459e6  fills only (on-primary 5.63:1); blue text uses link
    secondary: "oklch(0.839 0.021 267)"        # #c4cad8
    on-secondary: "oklch(0.173 0.015 267)"     # #0d1017  11.6:1
    error: "oklch(0.74 0.13 25)"               # #f28881
    on-error: "oklch(0.212 0.058 271)"         # #0f1633  the light theme's ink, 7.28:1
    secondary-container: "oklch(0.295 0.053 269)"     # #222b47
    on-secondary-container: "oklch(0.781 0.111 272)"  # #9fb3ff
    surface: "oklch(0.173 0.015 267)"          # #0d1017  the page (frame)
    on-surface: "oklch(0.976 0.007 269)"       # #f5f7fc
    on-surface-variant: "oklch(0.839 0.021 267)"  # #c4cad8 10.51:1 on the sheet
    surface-container: "oklch(0.222 0.019 266)"   # #171b24 the sheet
    outline: "oklch(0.616 0.029 266)"          # #7d8597  4.65:1 on the sheet
    outline-variant: "oklch(0.305 0.023 267)"  # #2a2f3b
  # Ntumie's further roles, light / dark
  primary-hover: "light-dark(oklch(0.4 0.183 266), oklch(0.495 0.213 267))"
  primary-pressed: "light-dark(oklch(0.367 0.155 266), oklch(0.46 0.198 267))"
  link: "light-dark(oklch(0.438 0.202 266), oklch(0.781 0.111 272))"
  focus: "light-dark(oklch(0.438 0.202 266), oklch(0.781 0.111 272))"
  band: "light-dark(oklch(0.438 0.202 266), oklch(0.33 0.13 266))"
  on-band-muted: "light-dark(oklch(0.874 0.062 275), oklch(0.942 0.028 275))"
  band-overlay: "oklch(0.17 0.05 270 / 0.22)"
  annotation: "light-dark(oklch(0.553 0.174 38), oklch(0.758 0.159 56))"
  scrim: "light-dark(oklch(0.21 0.06 271 / 0.45), oklch(0 0 0 / 0.6))"
  notice: "light-dark(oklch(0.96 0.045 95), oklch(0.28 0.035 90))"
  on-notice: "light-dark(oklch(0.42 0.08 75), oklch(0.88 0.08 85))"
  success: "light-dark(oklch(0.485 0.102 160), oklch(0.837 0.111 159))"
  placeholder: "{colors.on-surface-variant}"
typography:
  body:
    fontFamily: "Schibsted Grotesk, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: 0.9375rem
    lineHeight: 1.375rem
    fontWeight: 400
  meta:           { fontSize: 0.875rem,  lineHeight: 1.25rem, fontWeight: 400 }
  badge:          { fontSize: 0.6875rem, lineHeight: 1.125rem, fontWeight: 650 }
  row:            { fontSize: 1.0625rem, lineHeight: 1.5rem,  fontWeight: 600 }
  title:          { fontSize: 1.125rem,  lineHeight: 1.5rem,  fontWeight: 700 }
  section:        { fontSize: 1.25rem,   lineHeight: 1.75rem, fontWeight: 700, letterSpacing: -0.015em }
  lead:           { fontSize: 1.3125rem, lineHeight: 1.55,    fontWeight: 400 }
  reader-section: { fontSize: 1.5rem,    lineHeight: 2rem,    fontWeight: 700, letterSpacing: -0.02em }
  page:           { fontSize: 2.25rem,   lineHeight: 2.5rem,  fontWeight: 700, letterSpacing: -0.03em }
  brand-body:     { fontSize: 1.0625rem, lineHeight: 1.6 }
  brand-heading:  { fontSize: 2.5rem,    lineHeight: 1.05,    fontWeight: 700, letterSpacing: -0.035em }
  collection:     { fontSize: 2.75rem,   lineHeight: 3rem,    fontWeight: 800, letterSpacing: -0.04em }
  display:        { fontSize: "clamp(3rem, 1.5rem + 4.5vw, 5.25rem)", lineHeight: 0.95, fontWeight: 800, letterSpacing: -0.04em }
rounded:
  xs: 0.25rem
  control: 0.5rem
  field: 0.5rem
  cta: 0.75rem
  card: 0.875rem
  panel: 1rem
  dialog: 1.25rem
  pill: 999px
spacing:
  unit: 0.25rem
  scale: [0.125rem, 0.25rem, 0.375rem, 0.5rem, 0.625rem, 0.75rem, 0.875rem, 1rem, 1.25rem, 1.5rem, 1.75rem, 2rem, 2.5rem, 3rem, 4rem, 6rem]
  control: 2.5rem
  control-sm: 2rem
  bar: 4rem
  sheet: 47.5rem
  pane: "clamp(16rem, 22vw, 28rem)"
components:
  button-primary: { backgroundColor: "{colors.primary}", textColor: "{colors.on-primary}", rounded: "{rounded.control}", height: "{spacing.control-sm}" }
  button-secondary: { backgroundColor: "{colors.surface-container}", border: "1px solid {colors.outline-variant}", rounded: "{rounded.control}", height: "{spacing.control-sm}" }
  button-quiet: { backgroundColor: "transparent", rounded: "{rounded.control}" }
  button-danger: { backgroundColor: "{colors.error}", textColor: "{colors.on-error}", rounded: "{rounded.control}" }
  field: { backgroundColor: "{colors.surface-container}", border: "1px solid {colors.outline}", rounded: "{rounded.control}", height: "{spacing.control}" }
  card: { backgroundColor: "{colors.surface-container}", border: "1px solid {colors.outline-variant}", rounded: "{rounded.panel}" }
  dialog: { backgroundColor: "{colors.surface-container}", rounded: "{rounded.dialog}" }
  tag: { textColor: "{colors.on-surface-variant}", rounded: "{rounded.pill}", height: 1.5rem }
  side-list-current: { backgroundColor: "{colors.secondary-container}", textColor: "{colors.on-secondary-container}" }
---

# Design System: Ntumie

## Overview

**Creative North Star: "Good links belong together."** A collection gathers the resources that explain
one idea, in the order they make sense, and reads as a document: a white sheet on a quietly tinted page,
with the hub's list on its left and Discussion on its right. Reading gets the most space; nothing is
invented to fill a page: no decorative covers, recommendations or social proof.

This file owns every concrete theme value and is the standard every screen is built and audited
against. It was written at lock (8 December 2026) from the chosen redesign, the prototype
`prototypes/ntumie-redesign/h-document` (see `prototypes/README.md`); which screen is the reference for
each reusable piece is in `docs/design-docs/ui-patterns.md`, and the owner's taste for every product in
the workspace's `brand/design-taste.md`. `apps/web/src/app/globals.css` installs these tokens; until
the redesign's slices ship, the built app still shows the previous design.

**Key Characteristics:**

- One cobalt hue (~266) in both themes. Brand surfaces (the landing page, About) carry it as a band;
  app screens stay quiet, with blue only for actions, links, focus and the selected state.
- A document on a page: in light the page (`surface`, the frame) is tinted and everything you read or
  type in (`surface-container`, the sheet) is white; in dark the page is the darkest tone and the
  sheet one step lighter.
- Each theme has one **fill** blue (`primary`: filled buttons, the selected state; white text) and a
  separate **link** role for blue text. In dark the fill is too dark for text, so text uses `link`.
- Neutrals lean toward the brand hue, so page, ink and accent read as one family.
- Light-first: Light is the default, with Dark and System as options, all from one set of OKLCH tokens.
- One self-hosted sans, Schibsted Grotesk: fixed rem sizes in the product, a fluid display size on
  brand pages.
- One shape per kind of control, wherever it sits: every button and field a rounded rectangle at the
  control radius (8px; 12px for the large calls to action), one button size (32px with the meta text;
  44px for touch and on phones); pills only for tags, chips and segmented filters; larger corners for
  cards, popups and sheets; circles only for avatars. Grouping comes from the page and sheet tones and
  from rules, not from shadows.
- The lowercase wordmark `ntumie.` is the logo; tabs, bookmarks and home screens show its `n.` in white
  on a cobalt square. The service's own account and its hub are named "ntumie." too.

## Colors

One cobalt with tinted neutrals; every text role meets 4.5:1 and every field edge 3:1 in both themes.

- **Primary** (light #1e3fbf, dark #3459e6): filled buttons, the selected tab, toggles on. Hover and
  pressed are a step darker. In dark it is a fill only.
- **Link** (#1e3fbf / #9fb3ff): links, the current item's words in a side list, the On this page marker.
  A link in running text (a paragraph) is underlined; navigation, rows and sign-in's links are not.
- **Focus** (as link): the 2px focus ring, 3px from the control (1px on fields).
- **Ink, `on-surface`** (#0f1633 / #f5f7fc): all text that isn't muted or a link.
- **Muted, `on-surface-variant`** (#4a5272 / #c4cad8): secondary text, hints, meta lines, placeholders.
- **Page, `surface`** (#f3f5fc / #0d1017): the frame behind the sheet: the bar, side lists, margins.
- **Sheet, `surface-container`** (#ffffff / #171b24): documents, cards, menus, dialogs, fields.
- **Border, `outline`** (#7a8199 / #7d8597): the edge of every editable field and control.
- **Divider, `outline-variant`** (#e1e5f2 / #2a2f3b): card edges, row and toolbar rules. Never a field edge.
- **Primary-soft, `secondary-container`** (#e8ecfd / #222b47): a selected item's fill, the pressed choice.
- **Danger, `error`** (#a92227 / #f28881): destructive actions' text and the red confirm button, whose
  label is white in light and the light theme's ink in dark. Red marks what is lost or shut out at once
  (Delete, Remove, Revoke, Suspend, Hold, Hide); offers the other person accepts stay neutral.
- **Success** (#15704b / #86e0af): "Marked as the answer", toggles on.
- **Notice** (#fbf2d0 / #302814, text #664610 / #f0d49b): held, hidden and deleting notes; a referred
  place's flash.
- **Band** (#1e3fbf / #162d77) with **on-band-muted** and **band-overlay**: the landing page's and
  About's band only.
- **Annotation** (#c2410e / #fb923c): the landing page's labelled sample only; never actions or state.
- **Scrim** (ink at 45% / black at 60%): behind dialogs and sheets.
- **Avatar palette**: the ten generated hub-picture pairs (`hubpic.js`) are a palette of their own,
  used only in generated pictures.

### Canonical color and type variables

Installed in the global stylesheet as Tailwind's theme (`@theme`); semantic utilities such as
`bg-canvas` and `text-ink` come from it. Do not copy a second palette into components or emails.

```css
@theme {
  --color-canvas: light-dark(oklch(1 0 0), oklch(0.173 0.015 267));
  --color-surface: light-dark(oklch(0.971 0.01 273), oklch(0.222 0.019 266));
  --color-frame: light-dark(oklch(0.971 0.01 273), oklch(0.173 0.015 267));
  --color-sheet: light-dark(oklch(1 0 0), oklch(0.222 0.019 266));
  --color-ink: light-dark(oklch(0.212 0.058 271), oklch(0.976 0.007 269));
  --color-muted: light-dark(oklch(0.445 0.054 273), oklch(0.839 0.021 267));
  --color-border: light-dark(oklch(0.606 0.037 272), oklch(0.616 0.029 266));
  --color-divider: light-dark(oklch(0.923 0.018 272), oklch(0.305 0.023 267));
  --color-primary: light-dark(oklch(0.438 0.202 266), oklch(0.529 0.217 267));
  --color-primary-hover: light-dark(oklch(0.4 0.183 266), oklch(0.495 0.213 267));
  --color-primary-pressed: light-dark(oklch(0.367 0.155 266), oklch(0.46 0.198 267));
  --color-primary-soft: light-dark(oklch(0.945 0.023 275), oklch(0.295 0.053 269));
  --color-on-primary: oklch(1 0 0);
  --color-link: light-dark(oklch(0.438 0.202 266), oklch(0.781 0.111 272));
  --color-focus: light-dark(oklch(0.438 0.202 266), oklch(0.781 0.111 272));
  --color-band: light-dark(oklch(0.438 0.202 266), oklch(0.33 0.13 266));
  --color-on-band-muted: light-dark(oklch(0.874 0.062 275), oklch(0.942 0.028 275));
  --color-band-overlay: oklch(0.17 0.05 270 / 0.22);
  --color-annotation: light-dark(oklch(0.553 0.174 38), oklch(0.758 0.159 56));
  --color-scrim: light-dark(oklch(0.21 0.06 271 / 0.45), oklch(0 0 0 / 0.6));
  --color-notice: light-dark(oklch(0.96 0.045 95), oklch(0.28 0.035 90));
  --color-notice-ink: light-dark(oklch(0.42 0.08 75), oklch(0.88 0.08 85));
  --color-danger: light-dark(oklch(0.48 0.17 25), oklch(0.74 0.13 25));
  --color-on-danger: light-dark(oklch(1 0 0), oklch(0.212 0.058 271));
  --color-success: light-dark(oklch(0.485 0.102 160), oklch(0.837 0.111 159));

  --font-sans: "Brand", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --text-badge: 0.6875rem;          --text-badge--line-height: 1.125rem;
  --text-meta: 0.875rem;            --text-meta--line-height: 1.25rem;
  --text-ui: 0.9375rem;             --text-ui--line-height: 1.375rem;
  --text-row: 1.0625rem;            --text-row--line-height: 1.5rem;
  --text-title: 1.125rem;           --text-title--line-height: 1.5rem;
  --text-section: 1.25rem;          --text-section--line-height: 1.75rem;
  --text-lead: 1.3125rem;           --text-lead--line-height: 1.55;
  --text-reader-section: 1.5rem;    --text-reader-section--line-height: 2rem;
  --text-page: 2.25rem;             --text-page--line-height: 2.5rem;   --text-page--letter-spacing: -0.03em;
  --text-brand-body: 1.0625rem;     --text-brand-body--line-height: 1.6;
  --text-brand-heading: 2.5rem;     --text-brand-heading--line-height: 1.05; --text-brand-heading--letter-spacing: -0.035em;
  --text-collection: 2.75rem;       --text-collection--line-height: 3rem; --text-collection--letter-spacing: -0.04em;
  --text-display: clamp(3rem, 1.5rem + 4.5vw, 5.25rem); --text-display--line-height: 0.95; --text-display--letter-spacing: -0.04em;

  --spacing: 0.25rem;
  --radius-xs: 0.25rem;
  --radius-control: 0.5rem;
  --radius-field: 0.5rem;
  --radius-card: 0.875rem;
  --radius-panel: 1rem;
  --radius-dialog: 1.25rem;
  --radius-pill: 999px;
  --shadow-elevation: 0 1px 2px oklch(0.21 0.06 271 / 0.08), 0 20px 50px oklch(0.21 0.06 271 / 0.14);
  --ease-feedback: cubic-bezier(0.22, 1, 0.36, 1);
}
```

Removed at lock, unused by the design: `--text-body`, `--color-danger-soft`, `--color-success-soft`,
`--radius-tag`, `--gutter`, `--row-inset`. `--color-on-primary-muted` is renamed `--color-on-band-muted`.

## Typography

One family, **Schibsted Grotesk** (variable, 400 to 900), self-hosted as `Brand`, with the system sans as
fallback. Text is never under 14px except the 11px count badge.

- **ui** 15/22, 400: the product's body text, controls, menus, side lists.
- **meta** 14/20, 400: meta lines, hints, timestamps, side-list questions, On this page.
- **row** 17/24, 600: a collection's link titles and list rows.
- **title** 18/24, 700: card and dialog titles. **section** 20/28, 700: a page's section heading.
- **lead** 21/1.55, 400: a collection's description.
- **reader-section** 24/32, 700: a collection's section heading.
- **page** 36/40, 700: Help answers, a hub's name, settings and Manage page titles.
- **collection** 44/48, 800 (34px on a phone): a collection's title.
- **brand-body** 17/1.6, **brand-heading** 40/1.05, 700, and **display** 48 to 84px, 800: the landing page
  and About only.
- Weights in use: 400, 600, 700, 800 (650 for small bold labels and the badge). Counts, times and codes
  use tabular figures.

## Layout

- **The frame:** a 4rem bar (logo, search in the middle on Discover and Help, then Discover, + and the
  picture), then up to three columns: a side list (`pane`, 16 to 28rem), the 47.5rem sheet, and a
  right column (Discussion, or Help's On this page). The column gap is 1.5rem.
- **Help:** three columns (topics as chevron sections, the answer, On this page with a marker); two
  under 1100px; one on a phone, the topics as scrolling tabs.
- **Single-task cards** (sign in, Start a collection, Start a hub): one centred card on the page, a
  back arrow and "Step n of m" on its top line, the faint wordmark below; one width through every step.
- **Spacing** steps of 0.25rem: 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.25, 1.5, 1.75, 2, 2.5,
  3, 4 and 6rem. Controls are 2.5rem tall (2rem small), 2.75rem on touch screens and under 48rem. On a
  one-task page outside the app (`.au`: sign-in, sign-up, an invitation, a page opened from an email)
  buttons and fields are 2.75rem at every width, with 0.5rem corners, as Hashikome's sign-in.
- **Breakpoints:** 48rem is the main switch (phone below: side lists become tabs, dialogs become bottom
  sheets, the right column moves to a sheet); 64rem, 68.75rem (Help drops On this page) and 75rem (three
  columns). Page gutters: 1rem on a phone, 1.5rem on a tablet, 2.5rem on a desktop.

## Elevation & Depth

Depth comes from tone: the white sheet on the tinted page, and rules. Only floating things have a
shadow: menus, popovers and dialogs use `--shadow-elevation`; nothing at rest does. The avatar stack's
ring and the scroll-row fades are separations, not elevation.

## Shapes

- Radii: 0.5rem for every button, icon button, field and menu row; 0.75rem the large calls to action
  (52px tall); a box that holds a control is its radius plus the gap (the share link box, 14px);
  0.875rem cards in lists; 1rem panels and side cards; 1.25rem dialogs and sheets; the brand band
  runs the window's full width, square; pills (999px) only for tags, chips and segmented filters; circles only for avatars.
- Borders: 1px divider for cards and rules; 1px border for every editable field; a 2px blue marker on a
  side list's current item and Help's On this page; tabs underline the current one in blue.

## Components

- **Buttons:** primary (filled cobalt, white label), secondary (white with a divider edge), quiet (no
  fill until hover), danger (filled red; the confirm in a popup that loses or shuts out something).
  Labels never end in "…". Icon buttons are quiet circles with a tooltip.
- **Fields:** one look everywhere: the sheet colour, the border edge, 0.5rem corners, the muted
  placeholder, the 2px focus ring on the visible box (search boxes and the @handle box too).
- **Cards:** the sheet colour with a divider edge and 1rem corners; rows inside separated by rules.
- **Popups:** one popup for every action: the action's name with ×, a bold question naming the thing, a
  line on what happens, the fields, then Cancel and the verb (red only when something is lost). "Confirm
  it's you" is a second step inside the same popup. Never a popup on a popup: a choice inside a panel is
  a step of its own with Back, or Done.
- **Side lists:** chevron sections, the one you're in open, its current item marked; quieter than the
  content. On a phone they become a row of tabs with ‹ ›.
- **Mode menu:** a view's mode is one menu (icon, name, chevron), each mode described inside; never a
  toggle or a pair.
- **Share:** the apps first (WhatsApp, X, LinkedIn, Email, their own marks in the ink's colour), then the
  link with the blue Copy, the main action.
- **Notices:** held, hidden and deleting notes in the notice colour, the icon centred on the text.
- **Tags:** pills, 1.5rem tall; in Editing each has its own 24px remove button beside it.

### Avatars

- **A person:** their Gravatar for the sign-in email, when the email is verified and the account is
  active; otherwise a drawn portrait the API generates, seeded by the immutable user UUID (Shuffle in Your
  account draws another). Round.
- **A hub:** the picture its owner uploaded or chose; otherwise one generated from the same shapes and
  palette as a person's portrait, seeded by the hub's immutable UUID so a rename never changes it. Square.
  Never colour tiles or an initial.
- The generated palette and shapes stay the same in both themes.

### Timestamps

Exact timestamps use the account's selected timezone, or the device's in Automatic, without a timezone
suffix. Explicit choices render on the server; Automatic waits for the browser's formatting rather than
showing UTC before hydration. Without JavaScript, Automatic falls back to a labelled UTC (operator tables
label it once); saved explicit choices still apply. A relative age keeps the exact timestamp, in the same
timezone, on hover. Account settings offer a labelled Timezone select, Automatic first.

## Do's and Don'ts

- **Do** consume the semantic roles (`bg-sheet`, `text-ink`, `border-border`), never raw palette values.
- **Do** use `primary` for fills and `link` for blue text, in both themes.
- **Do** give every editable field the `border` edge and the focus ring; every placeholder the muted role.
- **Do** keep red for what is lost or shut out at once; keep offers neutral.
- **Do** build to the scales above: the type roles, the 0.25rem spacing steps, the named radii and the
  z-index layers (base 1, raised 5, sticky 20, menu 45, overlay 50, skip 60; dialogs in the top layer).
- **Don't** use the divider as a field edge, or the browser's default placeholder grey.
- **Don't** add shadows to anything at rest, accent stripes, or icons in tinted circles on list rows.
- **Don't** use blue for headings, orange anywhere but the landing page's annotation, or text under 14px
  (the count badge excepted).
- **Don't** write a literal size, radius, colour or shadow where a token exists (`999px` is
  `--radius-pill`, `#fff` on a fill is `--color-on-primary`).
