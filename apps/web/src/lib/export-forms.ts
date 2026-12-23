import type {
  DataExportRequest,
  DocumentExportRequest,
  ExportJob,
  HubExportFormat,
  HubExportRequest,
} from "@ntumie/types";
import { formPost, redirectResponse } from "./form-server";
import { safeReturn } from "./http";
import { serverDownload } from "./server-transport";
import { isUuid } from "./validation";

// A file the API made, passed straight through to the browser as a download.
function fileResponse(response: Response) {
  return new Response(response.body, {
    headers: {
      "Content-Type": response.headers.get("content-type") ?? "application/octet-stream",
      "Content-Disposition": response.headers.get("content-disposition") ?? "attachment",
      "Cache-Control": "private, no-store",
    },
  });
}

// Export one collection (prototype openExport): a plain form, so the file downloads with or without
// a script. The API's file passes straight through; a failure returns to the collection with a notice.
const formats = { pdf: "pdf", docx: "docx", md: "markdown" } as const;
export async function collectionExportForm(request: Request, form: URLSearchParams) {
  const id = form.get("id");
  const format = formats[form.get("format") as keyof typeof formats] ?? "pdf";
  const back = (notice: string) => {
    const url = new URL(safeReturn(form.get("returnTo")), "http://local.invalid");
    url.searchParams.set("notice", notice);
    return redirectResponse(url.pathname + url.search);
  };
  if (!isUuid(id)) return back("export-failed");
  const timeZone = form.get("timeZone")?.slice(0, 100);
  const response = await serverDownload(
    "/api/v1/exports",
    {
      format,
      collectionId: id,
      ...(timeZone ? { timeZone } : {}),
    } satisfies DocumentExportRequest,
    request.headers,
  );
  if (response?.status === 401)
    return redirectResponse(
      `/sign-in?returnTo=${encodeURIComponent(safeReturn(form.get("returnTo")))}`,
    );
  if (!response?.ok || !response.body) return back("export-failed");
  return fileResponse(response);
}

// Manage › Export (prototype transfer.js): all the hub's collections or the ones chosen, in one of four
// formats. A small export downloads at once; a big one is prepared and emailed, and the page says so.
const hubFormats: HubExportFormat[] = ["xlsx", "bookmarks", "markdown", "csv"];
const refusals: Record<number, string> = {
  202: "export-preparing",
  413: "export-too-big",
  429: "export-waiting",
};
export async function hubExportForm(request: Request, form: URLSearchParams) {
  const back = (notice: string) => redirectResponse(`/manage/export?notice=${notice}`);
  const hubId = form.get("hubId");
  if (!isUuid(hubId)) return back("export-failed");
  const format = hubFormats.find((f) => f === form.get("format")) ?? "xlsx";
  const chosen =
    form.get("scope") === "some"
      ? [...new Set(form.getAll("collectionIds").filter((id) => isUuid(id)))]
      : undefined;
  if (chosen && !chosen.length) return back("export-none");
  const timeZone = form.get("timeZone")?.slice(0, 100);
  const response = await serverDownload(
    "/api/v1/exports/hub",
    {
      hubId,
      format,
      ...(chosen ? { collectionIds: chosen } : {}),
      refs: form.get("refs") === "1",
      ...(timeZone ? { timeZone } : {}),
    } satisfies HubExportRequest,
    request.headers,
  );
  if (response?.status === 401)
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent("/manage/export")}`);
  const refused = response && refusals[response.status];
  if (refused) return back(refused);
  if (!response?.ok || !response.body) return back("export-failed");
  return fileResponse(response);
}

// Settings › Account › Download your data: a new copy, prepared and emailed. Asked for while one is
// being prepared, it is that one; twice a day at most.
export async function dataExportForm(request: Request, form: URLSearchParams) {
  const account = "/settings/account";
  const timeZone = form.get("timeZone")?.slice(0, 100);
  const body: DataExportRequest = timeZone ? { timeZone } : {};
  const result = await formPost<ExportJob>(request, "/api/v1/exports/data", body);
  if (result.status === 401)
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(account)}`);
  const notice = result.ok
    ? "data-preparing"
    : result.status === 429
      ? "data-limited"
      : "data-failed";
  return redirectResponse(`${account}?notice=${notice}`);
}

// A prepared export's file, for the person who asked (the API checks): from Recent exports and the
// emailed page. A file no longer there (expired, or never theirs) goes back to its page, which says so.
export async function preparedExportFile(request: Request, id: string) {
  if (!isUuid(id)) return redirectResponse("/manage/export");
  const response = await serverDownload(`/api/v1/exports/${id}/file`, undefined, request.headers);
  if (response?.status === 401)
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(`/exports/${id}`)}`);
  if (!response?.ok || !response.body) return redirectResponse(`/exports/${id}`);
  return fileResponse(response);
}
