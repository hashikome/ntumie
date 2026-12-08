import { type ReaderView, readerHref } from "../lib/reader-view";
import { AppForm } from "./app-form";
import { FocusKeys } from "./focus-keys";
import { Icon, type IconName } from "./icon";

// The reader's strip on the sheet (prototype readerIcons): the mode menu (Detailed, Compact, and
// Editing for those who can edit), then icons of one weight: Save, which fills once saved, and
// Focus. The menu is a popover, so it opens without a script.
export function ReaderToolbar({
  id,
  view,
  canEdit,
  canManage,
  saved,
  savable,
  signedIn,
}: {
  id: string;
  view: ReaderView;
  canEdit: boolean;
  /** The owner: Manage access at the toolbar's left end (prototype tb-actions). */
  canManage: boolean;
  saved: boolean;
  /** Only a public collection can be saved, and only when whether it's saved could be read. */
  savable: boolean;
  signedIn: boolean;
}) {
  const here = readerHref(id, view);
  type Mode = { href: string; icon: IconName; label: string; hint: string; on: boolean };
  const modes: Mode[] = [
    ...(canEdit
      ? [
          {
            href: `/c/${id}/edit`,
            icon: "pencil",
            label: "Editing",
            hint: "Add, arrange and describe links",
            on: false,
          } satisfies Mode,
        ]
      : []),
    {
      href: readerHref(id, view, { compact: true }),
      icon: "list",
      label: "Compact",
      hint: "Titles, sites, tags and notes",
      on: view.compact,
    },
    {
      href: readerHref(id, view, { compact: false }),
      icon: "eye",
      label: "Detailed",
      hint: "Also what each page is about",
      on: !view.compact,
    },
  ];
  const current = view.compact
    ? modes.find((m) => m.label === "Compact")
    : modes.find((m) => m.label === "Detailed");
  const savedLabel = saved ? "Saved" : "Save";
  return (
    <div className="toolbar reader-strip">
      {canManage && (
        <span className="tb-actions">
          <a
            className="btn quiet icon"
            href={`/c/${id}/access`}
            aria-label="Manage access"
            title="Manage access"
          >
            <Icon name="people" />
          </a>
        </span>
      )}
      <div className="end">
        <button
          className="btn quiet sm mode-btn"
          type="button"
          popoverTarget="reader-mode"
          aria-label={`View: ${current?.label}`}
          title={current?.label}
        >
          <Icon name={current?.icon ?? "eye"} />
          <span className="mode-lbl">{current?.label}</span>
          <Icon name="down" />
        </button>
        <div id="reader-mode" className="pop card mode-menu" popover="auto">
          <nav aria-label="View">
            {modes.map((mode) => (
              <a
                key={mode.label}
                className="mode-item"
                href={mode.href}
                aria-current={mode.on ? "true" : undefined}
              >
                <Icon name={mode.icon} />
                <span>
                  {mode.label}
                  <small>{mode.hint}</small>
                </span>
                {mode.on && <Icon name="check" />}
              </a>
            ))}
          </nav>
        </div>
        <span className="sep" aria-hidden="true" />
        {!savable ? null : signedIn ? (
          <AppForm action="/forms/collection-save" method="post">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="saved" value={String(saved)} />
            <input type="hidden" name="returnTo" value={here} />
            <button
              className="btn quiet icon keep-ic"
              type="submit"
              aria-pressed={saved}
              aria-label={savedLabel}
              title={savedLabel}
            >
              <Icon name="bookmark" />
            </button>
          </AppForm>
        ) : (
          <a
            className="btn quiet icon keep-ic"
            href={`/sign-in?${new URLSearchParams({ returnTo: here })}`}
            aria-label="Save (sign in first)"
            title="Save"
          >
            <Icon name="bookmark" />
          </a>
        )}
        <a
          className="btn quiet icon"
          href={readerHref(id, view, { focus: !view.focus })}
          aria-label={view.focus ? "Exit focus" : "Focus mode"}
          title={view.focus ? "Exit focus (Esc)" : "Focus mode (Ctrl+\\)"}
          data-focus-toggle
        >
          <Icon name={view.focus ? "shrink" : "focus"} />
        </a>
        <FocusKeys focused={view.focus} />
      </div>
    </div>
  );
}
