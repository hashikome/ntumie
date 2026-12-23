import type { ImportRowStatus, ImportRowsPage, ImportRowView, ImportView } from "@ntumie/types";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { FormNotice } from "../../../../components/form-notice";
import {
  ImportLeftOut,
  ImportSelect,
  SelectAll,
  SelectedCount,
} from "../../../../components/import-selection";
import { NotInRole } from "../../../../components/manage-refusals";
import { OperatorFailure } from "../../../../components/operator-failure";
import { RefreshWhilePending } from "../../../../components/refresh-while-pending";
import { type ApiPath, queryValue } from "../../../../lib/http";
import { attentionText, importSourceName, links } from "../../../../lib/import-words";
import { manageAccess } from "../../../../lib/manage-access";
import { operatorRead } from "../../../../lib/operator-read";
import { isUuid } from "../../../../lib/validation";
export const metadata: Metadata = { title: "Import · Manage" };
export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;
type Shown = { status: "ready" | "attention"; shown: number };

// One import's steps (prototype transfer.js found, review, done): What we found, then Review, then
// Done with Undo. A commit or an undo runs in the background; the page follows it.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Query>;
}) {
  const { id } = await params;
  const here = `/manage/import/${id}`;
  const { allowed } = await manageAccess("import", here);
  if (!allowed) return <NotInRole />;
  if (!isUuid(id)) return <Gone />;
  const query = await searchParams;
  const result = await operatorRead<ImportView>(`/api/v1/imports/${id}` as ApiPath, here);
  if (!result.ok)
    return result.status === 404 ? <Gone /> : <OperatorFailure error={result} returnTo={here} />;
  const view = result.data;
  const asked = queryValue(query.status, 16);
  const shown: Shown = {
    status:
      asked === "attention" || asked === "ready"
        ? asked
        : view.counts.ready || !view.counts.attention
          ? "ready"
          : "attention",
    shown: Math.min(
      5000,
      Math.max(10, Math.floor(Number(queryValue(query.shown, 8)) / 10) * 10 || 10),
    ),
  };
  const notice = queryValue(query.notice, 64);
  const left = notice === "import-left-out" && (
    <ImportLeftOut
      count={Number(queryValue(query.n, 8)) || 0}
      restore={{
        id,
        version: view.version,
        rowIds: (queryValue(query.left, 4000) ?? "").split(",").filter((r) => isUuid(r)),
        ...shown,
      }}
    />
  );
  const notices = (
    <>
      <FormNotice code={notice} />
      <Working view={view} />
    </>
  );
  const step =
    view.stage === "done" && view.job !== "commit" ? (
      <Done view={view} shown={shown} notices={notices} />
    ) : view.stage === "found" && !view.job ? (
      <Found view={view} shown={shown} notices={notices} />
    ) : (
      <Review view={view} shown={shown} notices={notices} rows={await rowsOf(id, shown, here)} />
    );
  return (
    <div className="mg-page">
      {step}
      {left}
      <RefreshWhilePending pending={Boolean(view.job) || view.counts.checking > 0} />
    </div>
  );
}

/** The links of one status, as many as are shown, a page of the API's at a time. */
async function rowsOf(id: string, { status, shown }: Shown, here: string) {
  const rows: ImportRowView[] = [];
  let cursor: string | null = null;
  do {
    const limit = Math.min(100, shown + 1 - rows.length);
    const page: Awaited<ReturnType<typeof operatorRead<ImportRowsPage>>> =
      await operatorRead<ImportRowsPage>(
        `/api/v1/imports/${id}/rows?status=${status}&limit=${limit}${cursor ? `&cursor=${cursor}` : ""}` as ApiPath,
        here,
      );
    if (!page.ok) break;
    rows.push(...page.data.rows);
    cursor = page.data.nextCursor;
  } while (cursor && rows.length <= shown);
  return rows;
}

function Gone() {
  return (
    <div className="mg-page">
      <h1 id="mg-h">This import is no longer here</h1>
      <section className="mg-card">
        <p className="set-hint">
          It was cancelled, or 30 days passed since it last changed. Nothing more will be added from
          it.
        </p>
        <p>
          <a className="btn primary" href="/manage/import">
            Import a file
          </a>
        </p>
      </section>
    </div>
  );
}

// The step's title with its actions at the right, then where you are; it stays in view while a long
// review scrolls.
function Header({
  view,
  step,
  title,
  notices,
  children,
}: {
  view: ImportView;
  step: 2 | 3;
  title: string;
  notices: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <div className="tf-hdr">
        <div className="tf-head">
          <h1 id="mg-h" tabIndex={-1}>
            {title}
          </h1>
          {!view.job && <div className="tf-head-acts">{children}</div>}
        </div>
        <p className="tf-crumb">
          <a href="/manage/import">Import</a>
          <span aria-hidden="true">·</span>
          <span>Step {step} of 3</span>
          <span aria-hidden="true">·</span>
          <span>{view.fileName}</span>
        </p>
      </div>
      {notices}
    </>
  );
}

/** A button that takes the import a step on, keeping the Review tab shown. */
function StepButton({
  view,
  shown,
  action,
  className,
  children,
  disabled,
}: {
  view: ImportView;
  shown: Shown;
  action: "review" | "commit" | "undo" | "cancel";
  className: string;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <form className="tf-step" action={`/forms/import-${action}`} method="post">
      <Revision view={view} shown={shown} />
      {action === "cancel" && view.counts.imported > 0 && (
        <input type="hidden" name="added" value="1" />
      )}
      <button className={className} type="submit" disabled={disabled}>
        {children}
      </button>
    </form>
  );
}
function Revision({ view, shown }: { view: ImportView; shown: Shown }) {
  return (
    <>
      <input type="hidden" name="id" value={view.id} />
      <input type="hidden" name="version" value={view.version} />
      <input type="hidden" name="status" value={shown.status} />
      <input type="hidden" name="shown" value={shown.shown} />
    </>
  );
}

// What runs in the background, or stopped: a commit, an undo, pages still being looked up.
function Working({ view }: { view: ImportView }) {
  const line =
    view.job === "commit"
      ? `Adding ${links(view.counts.ready)}. This page updates when they're in.`
      : view.job === "undo"
        ? "Taking this import's links back out. This page updates when it's done."
        : view.failedJob === "commit"
          ? "The import stopped before it finished. Links it added are in your collections; import again to add the rest."
          : view.failedJob === "undo"
            ? "Undo stopped before it finished. Try Undo import again."
            : view.counts.checking
              ? `Checking ${links(view.counts.checking)}: their titles and descriptions come from each page.`
              : null;
  if (!line) return null;
  return (
    <div className={`form-notice${view.failedJob && !view.job ? " error" : " info"}`} role="status">
      <p>{line}</p>
    </div>
  );
}

function Found({ view, shown, notices }: { view: ImportView; shown: Shown; notices: ReactNode }) {
  const { found } = view;
  // Matches first, then the folders that become new collections (Q1).
  const folders = [
    ...found.folders.filter((f) => !f.isNew),
    ...found.folders.filter((f) => f.isNew),
  ];
  return (
    <>
      <Header view={view} step={2} title="What we found" notices={notices}>
        <StepButton view={view} shown={shown} action="cancel" className="btn quiet">
          Cancel
        </StepButton>
        <StepButton view={view} shown={shown} action="review" className="btn primary">
          Review the links
        </StepButton>
      </Header>
      <section className="mg-card tf-found" aria-label="Summary">
        <p className="tf-big">
          <b>{links(found.links)}</b> in{" "}
          {found.folders.length === 1 ? "1 folder" : `${found.folders.length} folders`}
        </p>
        <ul className="tf-list">
          {folders.map((f) => (
            <li key={f.folder}>
              <span className="tf-where">
                “{f.folder}” <span className="tf-arrow">→</span>{" "}
                <b>{f.isNew ? `New collection “${f.title}”` : f.title}</b>
              </span>
              <small>{links(f.ready)}</small>
            </li>
          ))}
        </ul>
        <p className="set-hint">
          Titles and descriptions come from each page, as when you save a link. Your file's title is
          used only when a page can't be reached.
        </p>
        {(found.alreadySaved > 0 || found.unreachable > 0) && (
          <p className="set-hint">
            {found.alreadySaved > 0 &&
              `${links(found.alreadySaved)} you already saved will be skipped. `}
            {found.unreachable > 0 &&
              `${links(found.unreachable)} couldn't be reached; you can retry or import without a preview.`}
          </p>
        )}
      </section>
    </>
  );
}

function Review({
  view,
  shown,
  rows,
  notices,
}: {
  view: ImportView;
  shown: Shown;
  rows: ImportRowView[];
  notices: ReactNode;
}) {
  const { status } = shown;
  const total = view.counts[status];
  const visible = rows.slice(0, shown.shown);
  const ready = view.counts.ready;
  const tab = (s: ImportRowStatus) =>
    `/manage/import/${view.id}${s === "attention" ? "?status=attention" : "?status=ready"}`;
  const more = `/manage/import/${view.id}?status=${status}&shown=${shown.shown + 10}`;
  return (
    <>
      <Header
        view={view}
        step={2}
        title={`Review ${importSourceName(view.sourceKind)}`}
        notices={notices}
      />
      <div className="mg-filters">
        <nav className="segm" aria-label="Show">
          {(
            [
              ["ready", "Ready"],
              ["attention", "Needs attention"],
            ] as const
          ).map(([s, label]) => (
            <a
              key={s}
              className="segm-o"
              href={tab(s)}
              aria-current={s === status ? "page" : undefined}
            >
              {label} <span className="seg-n">{view.counts[s]}</span>
            </a>
          ))}
        </nav>
        {!view.job && (
          <span className="tf-go">
            <StepButton view={view} shown={shown} action="cancel" className="btn quiet">
              Cancel
            </StepButton>
            <StepButton
              view={view}
              shown={shown}
              action="commit"
              className="btn primary"
              disabled={!ready}
            >
              Import {links(ready)}
            </StepButton>
          </span>
        )}
      </div>
      <section className="mg-card mg-table-card" aria-label="Links in this import">
        {visible.length ? (
          <>
            <form id="imp-sel" action="/forms/import-rows" method="post">
              <Revision view={view} shown={shown} />
              <section className="mg-selbar" aria-label="Selected links">
                <SelectedCount form="imp-sel" />
                {status === "attention" && (
                  <>
                    <button className="btn sm" type="submit" name="rowAction" value="retry">
                      Retry
                    </button>
                    <button
                      className="btn sm quiet"
                      type="submit"
                      name="rowAction"
                      value="file_title"
                    >
                      Use the file's title
                    </button>
                  </>
                )}
                <button className="btn sm quiet" type="submit" name="rowAction" value="leave_out">
                  Leave out
                </button>
                <button className="btn sm quiet" type="reset">
                  Clear selection
                </button>
              </section>
              <div className="mg-scroll">
                <table className={`mg-table tf-table${status === "attention" ? " why" : ""}`}>
                  <thead>
                    <tr>
                      <th scope="col">
                        <SelectAll form="imp-sel" />
                      </th>
                      <th scope="col">Link</th>
                      <th scope="col">Tags</th>
                      <th scope="col">Collection</th>
                      <th scope="col">Section</th>
                      {status === "attention" && <th scope="col">What to do</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((row) => (
                      <Row key={row.id} view={view} row={row} />
                    ))}
                  </tbody>
                </table>
              </div>
            </form>
            {visible.map((row) => (
              <RowForms key={row.id} view={view} shown={shown} row={row} />
            ))}
            {total > shown.shown && (
              <p className="mg-more">
                <a className="btn sm" href={more}>
                  Load more
                </a>{" "}
                <span className="set-hint">
                  Showing {shown.shown} of {total.toLocaleString("en")}
                </span>
              </p>
            )}
          </>
        ) : (
          <p className="set-hint">
            {status === "ready"
              ? view.counts.checking
                ? "Links appear here as their pages are checked."
                : "Nothing is ready yet. Choose collections under Needs attention."
              : "Nothing needs attention."}
          </p>
        )}
      </section>
    </>
  );
}

function Row({ view, row }: { view: ImportView; row: ImportRowView }) {
  const collection = view.candidates.find((c) => c.id === row.collectionId);
  const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
  const newCollections = [
    ...new Set(
      [
        view.candidates.some((c) => same(c.title, row.folder)) ? "" : row.folder,
        row.newCollection ?? "",
      ].filter(Boolean),
    ),
  ];
  const sections = collection?.sections ?? [];
  const newSections = [
    ...new Set(
      [
        row.section && !sections.some((s) => same(s.title, row.section)) ? row.section : "",
        row.newSection ?? "",
      ].filter(Boolean),
    ),
  ];
  const placed = Boolean(row.collectionId || row.newCollection);
  return (
    <tr>
      <td>
        <input type="checkbox" name="rowIds" value={row.id} aria-label={`Select ${row.title}`} />
      </td>
      <td className="mg-link">
        <b>{row.title}</b>
        <small>
          {row.site || row.url} · from “{row.folder}”{row.fromFile ? " · title from your file" : ""}
        </small>
      </td>
      <td>
        {row.tags.length ? (
          row.tags.map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))
        ) : (
          <span className="set-hint">—</span>
        )}
      </td>
      <td>
        <ImportSelect
          form={`ic-${row.id}`}
          id={`ic-${row.id}-t`}
          label={`Collection for ${row.title}`}
          value={
            row.collectionId
              ? `c:${row.collectionId}`
              : row.newCollection
                ? `new:${row.newCollection}`
                : ""
          }
        >
          <option value="">Choose…</option>
          {view.candidates.map((c) => (
            <option key={c.id} value={`c:${c.id}`}>
              {c.title}
            </option>
          ))}
          {newCollections.map((name) => (
            <option key={name} value={`new:${name}`}>
              New collection “{name}”
            </option>
          ))}
        </ImportSelect>
      </td>
      <td>
        {placed ? (
          <ImportSelect
            form={`is-${row.id}`}
            id={`is-${row.id}-t`}
            label={`Section for ${row.title}`}
            value={
              row.sectionId ? `s:${row.sectionId}` : row.newSection ? `new:${row.newSection}` : ""
            }
            emptyChoice
          >
            <option value="">Above the sections</option>
            {sections.map((s) => (
              <option key={s.id} value={`s:${s.id}`}>
                {s.title}
              </option>
            ))}
            {newSections.map((name) => (
              <option key={name} value={`new:${name}`}>
                New section “{name}”
              </option>
            ))}
          </ImportSelect>
        ) : (
          <span className="set-hint">—</span>
        )}
      </td>
      {row.status === "attention" && (
        <td>
          <span className="mg-why">{attentionText(row)}</span>
        </td>
      )}
    </tr>
  );
}

// Each link's own forms for its collection and section, outside the selection's form.
function RowForms({ view, shown, row }: { view: ImportView; shown: Shown; row: ImportRowView }) {
  return (
    <>
      {(["collection", "section"] as const).map((action) => (
        <form
          key={action}
          id={`${action === "collection" ? "ic" : "is"}-${row.id}`}
          action="/forms/import-rows"
          method="post"
          hidden
        >
          <Revision view={view} shown={shown} />
          <input type="hidden" name="rowIds" value={row.id} />
          <input type="hidden" name="rowAction" value={action} />
        </form>
      ))}
    </>
  );
}

function Done({ view, shown, notices }: { view: ImportView; shown: Shown; notices: ReactNode }) {
  const { done } = view;
  const attention = view.counts.attention;
  return (
    <>
      <Header view={view} step={3} title={`${links(done.added)} added`} notices={notices}>
        {view.undoable && (
          <StepButton view={view} shown={shown} action="undo" className="btn quiet">
            Undo import
          </StepButton>
        )}
        <a className="btn primary" href="/manage/import">
          Import another file
        </a>
      </Header>
      <section className="mg-card" aria-label="Where they went">
        <ul className="tf-list">
          {done.where.map((w) => (
            <li key={w.collectionId}>
              <a href={`/c/${w.collectionId}`}>
                <b>{w.title}</b>
              </a>
              <small>{links(w.links)}</small>
            </li>
          ))}
        </ul>
        {done.newCollections > 0 && (
          <p className="set-hint">
            New collections are{" "}
            {done.newCollectionsRead === "private"
              ? "visible only to people with access"
              : "readable by anyone with the link"}{" "}
            until you choose otherwise in Share.
          </p>
        )}
        {attention > 0 && (
          <form className="tf-left" action="/forms/import-review" method="post">
            <Revision view={view} shown={{ ...shown, status: "attention" }} />
            {links(attention)} still need{attention === 1 ? "s" : ""} attention.{" "}
            <button className="linkish" type="submit">
              Review {attention === 1 ? "it" : "them"}
            </button>
          </form>
        )}
      </section>
    </>
  );
}
