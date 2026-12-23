import type { ExportJob, HubExportPage } from "@ntumie/types";
import type { Metadata } from "next";
import { FormNotice } from "../../../components/form-notice";
import { HubExportForm } from "../../../components/hub-export-form";
import { LocalTime } from "../../../components/local-time";
import { NotInRole } from "../../../components/manage-refusals";
import { OperatorFailure } from "../../../components/operator-failure";
import { RefreshWhilePending } from "../../../components/refresh-while-pending";
import { type ApiPath, queryValue } from "../../../lib/http";
import { manageAccess } from "../../../lib/manage-access";
import { operatorRead } from "../../../lib/operator-read";
export const metadata: Metadata = { title: "Export · Manage" };
export const dynamic = "force-dynamic";

const formatName: Record<ExportJob["format"], string> = {
  xlsx: "Excel workbook",
  bookmarks: "Browser bookmarks",
  markdown: "Markdown",
  csv: "CSV",
  zip: "Zip",
};

// Manage › Tools › Export (prototype transfer.js renderExport), for those who run the hub: its
// collections, many at once, in one of four formats. Small exports download at once; big ones are
// prepared, emailed as a link and listed under Recent exports for 7 days.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { allowed, hub } = await manageAccess("export", "/manage/export");
  if (!allowed || !hub) return <NotInRole />;
  const result = await operatorRead<HubExportPage>(
    `/api/v1/exports/hub?hubId=${hub.id}` as ApiPath,
    "/manage/export",
  );
  if (!result.ok) return <OperatorFailure error={result} returnTo="/manage/export" />;
  const { collections, recent } = result.data;
  return (
    <div className="mg-page">
      <h1 id="mg-h">Export</h1>
      <p className="set-hint mg-sub">
        Your collections, many at once: to read, to keep in a browser, or to bring back into Ntumie.
        For one collection as a document (PDF, Word or Markdown), use Export on the collection.
      </p>
      <FormNotice code={queryValue((await searchParams).notice, 64)} />
      {collections.length ? (
        <HubExportForm hubId={hub.id} collections={collections} />
      ) : (
        <section className="mg-card">
          <p className="set-hint">This hub has no collections to export yet.</p>
        </section>
      )}
      <section className="mg-card" aria-labelledby="xr-h">
        <h2 id="xr-h">Recent exports</h2>
        <p className="set-hint">Big exports are emailed to you and listed here for 7 days.</p>
        {recent.length ? (
          <ul className="mg-rows">
            {recent.map((x) => (
              <li key={x.id} className="mg-row">
                <span className="mg-who">
                  <b>{x.label}</b>
                  <small>
                    {formatName[x.format]} · <LocalTime at={x.createdAt} />
                    {x.state === "ready" && (
                      <>
                        {" "}
                        · Works until <LocalTime at={x.expiresAt} variant="day" />
                      </>
                    )}
                  </small>
                </span>
                <div className="mg-acts">
                  {x.state === "ready" ? (
                    <a className="btn sm" href={`/exports/${x.id}/file`}>
                      Download
                    </a>
                  ) : x.state === "preparing" ? (
                    <span className="mg-pill">Preparing…</span>
                  ) : (
                    <span className="mg-pill">Couldn't be made</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="set-hint">None right now.</p>
        )}
      </section>
      <RefreshWhilePending pending={recent.some((x) => x.state === "preparing")} />
    </div>
  );
}
