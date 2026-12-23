import type { ExportJob } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard } from "../../../components/auth-card";
import { LocalTime } from "../../../components/local-time";
import type { ApiPath } from "../../../lib/http";
import { operatorRead } from "../../../lib/operator-read";
import { isUuid } from "../../../lib/validation";
export const metadata: Metadata = { title: "Your export" };
export const dynamic = "force-dynamic";

const formatName: Record<ExportJob["format"], string> = {
  xlsx: "an Excel workbook",
  bookmarks: "browser bookmarks",
  markdown: "Markdown",
  csv: "CSV",
  zip: "a zip file",
};

// Where "Your export is ready" leads: the download, only for the person who asked (signed in); an
// export past its 7 days, or never theirs, says it has expired, with a way back to Export.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = isUuid(id)
    ? await operatorRead<ExportJob>(`/api/v1/exports/${id}` as ApiPath, `/exports/${id}`)
    : null;
  const job = result?.ok ? result.data : null;
  // A copy of the person's data lives in Settings › Account.
  if (job?.kind === "data") redirect("/settings/account");
  if (!job || job.state === "failed")
    return (
      <AuthCard kind="signin" back="/home">
        <h1 id="au-h">{job ? "This export couldn't be made" : "This export has expired"}</h1>
        <p className="au-lead">
          {job
            ? "Something went wrong while preparing it. You can export again."
            : "An export works for 7 days after it's made, only for the person who asked for it. You can export again."}
        </p>
        <a className="btn primary au-wide" href="/manage/export">
          Export again
        </a>
      </AuthCard>
    );
  const what = `${job.label}, as ${formatName[job.format]}`;
  if (job.state === "preparing")
    return (
      <AuthCard kind="signin" back="/manage/export">
        <h1 id="au-h">Your export is being prepared</h1>
        <p className="au-lead">{what}. We'll email you a link when it's ready.</p>
        <a className="btn au-wide" href="/manage/export">
          Go to Export
        </a>
      </AuthCard>
    );
  return (
    <AuthCard kind="signin" back="/manage/export">
      <h1 id="au-h">Your export is ready</h1>
      <p className="au-lead">
        {what}. It works until <LocalTime at={job.expiresAt} variant="day" />, only for you.
      </p>
      <a className="btn primary au-wide" href={`/exports/${job.id}/file`}>
        Download
      </a>
    </AuthCard>
  );
}
