import type { ImportWaiting } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice, noticeText } from "../../../components/form-notice";
import { Icon } from "../../../components/icon";
import { ImportDrop } from "../../../components/import-drop";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { type ApiPath, queryValue } from "../../../lib/http";
import { importSourceName, links, needAttention } from "../../../lib/import-words";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
export const metadata: Metadata = { title: "Import · Manage" };
export const dynamic = "force-dynamic";

// Where the links are, as Notion and Raindrop show their import sources: picking one shows how to
// get its file; the drop area takes any of them.
const sources = [
  [
    "chrome",
    "Chrome",
    "In Chrome, open the bookmark manager (Ctrl+Shift+O), then ⋮ › Export bookmarks. Drop the file it saves below.",
  ],
  [
    "edge",
    "Edge",
    "In Edge, open Favorites (Ctrl+Shift+O), then ⋯ › Export favorites. Drop the file it saves below.",
  ],
  [
    "firefox",
    "Firefox",
    "In Firefox, open the Library (Ctrl+Shift+O), then Import and Backup › Export Bookmarks to HTML. Drop the file below.",
  ],
  [
    "safari",
    "Safari",
    "In Safari, choose File › Export › Bookmarks. Drop the file it saves below.",
  ],
  [
    "csv",
    "CSV",
    "Start from the template: the columns Ntumie reads, with two example rows. Only url is needed; fill in the rest where you can.",
  ],
] as const;

// Manage › Tools › Import, Start (prototype transfer.js start): the import still waiting, if any,
// then where the links are and the file to read. Nothing is added until the person presses Import.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub } = await manageAccess("import", "/manage/import");
  if (!allowed || !hub) return <NotInRole />;
  const query = await searchParams;
  const result = await operatorRead<ImportWaiting | null>(
    `/api/v1/imports/current?hubId=${hub.id}` as ApiPath,
    "/manage/import",
  );
  if (!result.ok) return <OperatorFailure error={result} returnTo="/manage/import" />;
  const waiting = result.data;
  const picked = sources.find(([key]) => key === queryValue(query.src, 16));
  // A file that couldn't be read says why under the drop area; anything else is a notice.
  const notice = queryValue(query.notice, 64);
  const fileError =
    notice?.startsWith("import-") && notice !== "import-cancelled" && notice !== "import-closed";
  return (
    <div className="mg-page">
      <h1 id="mg-h">Import</h1>
      {!fileError && <FormNotice code={notice} />}
      {waiting && (
        <div className="tf-resume" role="status">
          <Icon name="stack" />
          <p>
            <b>{importSourceName(waiting.sourceKind)}</b>{" "}
            {waiting.stage === "done"
              ? `has ${links(waiting.attention)} that still ${waiting.attention === 1 ? "needs" : "need"} attention.`
              : `is waiting for review: ${waiting.ready} ready, ${needAttention(waiting.attention)}.`}
          </p>
          <a className="btn sm primary" href={`/manage/import/${waiting.id}`}>
            Continue
          </a>
        </div>
      )}
      <section className="mg-card" aria-labelledby="up-h">
        <h2 id="up-h">Where are your links?</h2>
        <nav className="tf-sources" aria-labelledby="up-h">
          {sources.map(([key, label]) => (
            <a
              key={key}
              className="tf-src"
              href={picked?.[0] === key ? "/manage/import" : `/manage/import?src=${key}`}
              aria-current={picked?.[0] === key ? "true" : undefined}
            >
              {label}
            </a>
          ))}
        </nav>
        {picked ? (
          <p className="tf-how-to">
            {picked[2]}
            {picked[0] === "csv" && (
              <>
                {" "}
                <a href="/manage/import/template">Download the template</a>
              </>
            )}
          </p>
        ) : (
          <p className="set-hint">Pick one to see how to get the file.</p>
        )}
        <ImportDrop hubId={hub.id} />
        {fileError && (
          <p className="set-err" role="alert">
            {noticeText(notice)}
          </p>
        )}
        <ul className="tf-what">
          <li>
            Folders go into your collections when their names match; the rest become new
            collections. You can change any of them.
          </li>
          <li>Links you already saved are skipped.</li>
          <li>Nothing is added until you've seen what was found and pressed Import.</li>
        </ul>
      </section>
    </div>
  );
}
