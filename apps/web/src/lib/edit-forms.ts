import type { DocumentExportRequest } from "@ntumie/types";
import { collectionEditRequest } from "./collection-edit-request";
import { formPost, redirectResponse } from "./form-server";
import { formReply, safeReturn } from "./http";
import { serverDownload } from "./server-transport";
import { isUuid } from "./validation";

// Editing in the reader. Every change the editor makes is one of these, answered as JSON to its
// script; Editing needs JavaScript, so nothing here redirects. The API decides.
export async function collectionEditForm(request: Request, form: URLSearchParams) {
  const call = request.headers.get("accept")?.includes("application/json")
    ? collectionEditRequest(form)
    : null;
  if (!call) return formReply({ ok: false, status: 400, code: "validation_failed" });
  return formReply(await formPost(request, call.path, call.body, false, call.method));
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
  return new Response(response.body, {
    headers: {
      "Content-Type": response.headers.get("content-type") ?? "application/octet-stream",
      "Content-Disposition": response.headers.get("content-disposition") ?? "attachment",
      "Cache-Control": "private, no-store",
    },
  });
}
