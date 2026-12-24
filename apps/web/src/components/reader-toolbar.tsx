import { type ReaderView, readerHref } from "../lib/reader-view";
import { AppForm } from "./app-form";
import { FocusKeys } from "./focus-keys";
import { Icon, type IconName } from "./icon";
import { ReportPopup } from "./report-popup";
import { ScriptOnly } from "./script-only";
import { SheetHead } from "./sheet-head";

// The strip on the sheet (prototype toolbar and readerIcons). A reader's: the mode menu (Detailed,
// Compact), then icons of one weight: Save, which fills once saved, Report, and Focus. A keeper's: the
// owner's actions at the left end (Manage access, Delete collection), then the mode menu with
// Editing first, and Focus. The menu is a popover, so it opens without a script; Editing needs one,
// so it is offered only once the page runs it.
export function ReaderToolbar({
  id,
  title,
  view,
  canEdit,
  editing,
  ownerActions,
  exportAction,
  analytics = false,
  saved,
  savable,
  reportable,
  reportedAt,
  signedIn,
}: {
  id: string;
  /** Named when a visitor signs in to save it ("Sign in to save …"). */
  title: string;
  view: ReaderView;
  canEdit: boolean;
  editing: boolean;
  /** The owner's Manage access and Delete collection, at the toolbar's left end (tb-actions). */
  ownerActions?: React.ReactNode;
  /** Export, for the owner and contributors (prototype toolbar's corner). */
  exportAction?: React.ReactNode;
  /** Analytics filtered to the collection, for those who run its hub. */
  analytics?: boolean;
  saved: boolean;
  /** Only a public collection can be saved, and only when whether it's saved could be read. */
  savable: boolean;
  /** Anyone can read it and the reader doesn't keep it: Report, after Save. */
  reportable: boolean;
  /** Their open report on it, if any. */
  reportedAt: string | null;
  signedIn: boolean;
}) {
  const here = readerHref(id, view);
  type Mode = {
    href: string;
    icon: IconName;
    label: string;
    hint: string;
    on: boolean;
    script?: boolean;
  };
  const modes: Mode[] = [
    ...(canEdit
      ? [
          {
            href: readerHref(id, view, { editing: true }),
            icon: "pencil",
            label: "Editing",
            hint: "Add, arrange and describe links",
            on: editing,
            script: true,
          } satisfies Mode,
        ]
      : []),
    {
      href: readerHref(id, view, { compact: true, editing: false }),
      icon: "list",
      label: "Compact",
      hint: "Titles, sites, tags and notes",
      on: !editing && view.compact,
    },
    {
      href: readerHref(id, view, { compact: false, editing: false }),
      icon: "eye",
      label: "Detailed",
      hint: "Also what each page is about",
      on: !editing && !view.compact,
    },
  ];
  const current = modes.find((m) => m.on);
  const savedLabel = saved ? "Saved" : "Save";
  return (
    <div className="toolbar reader-strip">
      {ownerActions && <span className="tb-actions">{ownerActions}</span>}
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
        <div id="reader-mode" className="pop card mode-menu menu-sheet" popover="auto">
          <SheetHead title="View" popover="reader-mode" />
          <nav aria-label="View">
            {modes.map((mode) => {
              const link = (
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
              );
              return mode.script ? <ScriptOnly key={mode.label}>{link}</ScriptOnly> : link;
            })}
          </nav>
        </div>
        <span className="sep" aria-hidden="true" />
        {/* Signed out, Save signs in first and then saves (the form route keeps it waiting). */}
        {canEdit || !savable ? null : (
          <AppForm action="/forms/collection-save" method="post">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="title" value={title} />
            <input type="hidden" name="saved" value={String(signedIn && saved)} />
            <input type="hidden" name="returnTo" value={here} />
            <button
              className="btn quiet icon keep-ic"
              type="submit"
              aria-pressed={signedIn && saved}
              aria-label={signedIn ? savedLabel : "Save"}
              title={signedIn ? savedLabel : "Save"}
            >
              <Icon name="bookmark" />
            </button>
          </AppForm>
        )}
        {reportable && (
          <ReportPopup
            kind="collection"
            targetId={id}
            returnTo={here}
            signedIn={signedIn}
            openerClass="btn quiet icon"
            reportedAt={reportedAt}
          />
        )}
        {exportAction}
        {analytics && (
          <a
            className="btn quiet icon"
            href={`/manage/analytics/${id}`}
            aria-label="Analytics"
            title="Analytics"
          >
            <Icon name="chart" />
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
