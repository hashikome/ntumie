import type { ExportJob } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountProfile } from "../../../components/account-profile";
import { FormNotice } from "../../../components/form-notice";
import { LocalTime } from "../../../components/local-time";
import { ZoneInput } from "../../../components/zone-input";
import { queryValue } from "../../../lib/http";
import { serverRead } from "../../../lib/server-api";
import { readOwnProfileResult } from "../../../lib/session";

export const metadata: Metadata = { title: "Account" };

// Settings › Account (prototype settings.js account()): the profile card, then Your data, with
// Download your data and Leave Ntumie.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, result, data] = await Promise.all([
    searchParams,
    readOwnProfileResult(),
    serverRead<ExportJob | null>("/api/v1/exports/data"),
  ]);
  if (!result.ok && result.status === 401) redirect("/sign-in?returnTo=%2Fsettings%2Faccount");
  if (!result.ok)
    return (
      <>
        <h1 id="set-h">Account</h1>
        <section className="card set-card">
          <p className="set-hint">We couldn't load your account. Try again shortly.</p>
          <p>
            <a className="btn" href="/settings/account">
              Reload
            </a>
          </p>
        </section>
      </>
    );
  const since = new Date(result.data.createdAt).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <>
      <FormNotice code={queryValue(query.notice)} />
      <h1 id="set-h">Account</h1>
      <AccountProfile key={result.data.id} profile={result.data} since={since} />
      <section className="card set-card set-rows" aria-labelledby="dt-h">
        <h2 id="dt-h">Your data</h2>
        <p className="set-hint">Take a copy with you, or leave.</p>
        <DataDownload job={data.ok ? data.data : null} />
        <div className="sw-row">
          <div>
            <span className="sw-l">Leave Ntumie</span>
            <span className="set-hint">Delete your account and your collections.</span>
          </div>
          <a className="btn mg-danger set-close" href="/settings/leave">
            Leave
          </a>
        </div>
      </section>
    </>
  );
}

// Download your data (prototype settings.js takeoutRow): Prepare; Preparing until the email comes;
// then Download while it works, 7 days, with Prepare a new one, which replaces it.
function DataDownload({ job }: { job: ExportJob | null }) {
  const prepare = (label: string, className: string) => (
    <form className="set-inline" action="/forms/data-export" method="post">
      <ZoneInput />
      <button className={className} type="submit">
        {label}
      </button>
    </form>
  );
  const label = <span className="sw-l">Download your data</span>;
  if (job?.state === "preparing")
    return (
      <div className="sw-row" role="status">
        <div>
          {label}
          <span className="set-hint">Preparing. We'll email you when it's ready.</span>
        </div>
      </div>
    );
  if (job?.state === "ready")
    return (
      <div className="sw-row">
        <div>
          {label}
          <span className="set-hint">
            Ready until <LocalTime at={job.expiresAt} variant="day" />, only for you.{" "}
            {prepare("Prepare a new one", "linkish")}
          </span>
        </div>
        <a className="btn" href={`/exports/${job.id}/file`}>
          Download
        </a>
      </div>
    );
  return (
    <div className="sw-row">
      <div>
        {label}
        <span className="set-hint">
          {job?.state === "failed"
            ? "We couldn't make your last copy. Prepare it again."
            : "Your collections, comments and account, in one file."}
        </span>
      </div>
      {prepare("Prepare", "btn")}
    </div>
  );
}
