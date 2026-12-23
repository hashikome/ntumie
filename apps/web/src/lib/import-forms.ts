import "server-only";
import { webServerConfig } from "@ntumie/config/web-server";
import {
  type ImportRowAction,
  type ImportRowsRequest,
  type ImportView,
  importRowActions,
} from "@ntumie/types";
import { formPost, redirectResponse } from "./form-server";
import { type ApiPath, authCookies } from "./http";
import { serverSend } from "./server-transport";
import { isUuid } from "./validation";

const start = "/manage/import";
/** The most links Leave out's Undo can put back from the address it returns to. */
const undoableLeftOut = 100;

// The words for what the API refused, by its error code.
const refusals: Record<string, string> = {
  import_no_links: "import-no-links",
  import_too_many_links: "import-too-many",
  payload_too_large: "import-large",
  imports_waiting: "import-waiting",
  too_many_requests: "import-limited",
  version_conflict: "import-changed",
  invalid_import: "import-invalid",
  not_found: "import-gone",
  forbidden: "forbidden",
};
const refused = (code?: string) => (code && refusals[code]) || "unavailable";

/** A screen of one import, keeping the Review tab and how many links it shows. */
function screen(id: string, form: URLSearchParams, notice?: string) {
  const query = new URLSearchParams();
  const status = form.get("status");
  const shown = Number(form.get("shown"));
  if (status === "attention") query.set("status", status);
  if (Number.isInteger(shown) && shown > 10) query.set("shown", String(Math.min(shown, 5000)));
  if (notice) query.set("notice", notice);
  return `${start}/${id}${query.size ? `?${query}` : ""}`;
}

/**
 * The steps of an import after its file is read: changing chosen links, Review, Import, Undo and
 * Cancel. Each goes back to the import's page as the API leaves it.
 */
export async function importForm(action: string, request: Request, form: URLSearchParams) {
  if (!action.startsWith("import-")) return null;
  const id = form.get("id"),
    version = Number(form.get("version"));
  if (!isUuid(id) || !Number.isInteger(version) || version < 1)
    return redirectResponse(`${start}?notice=import-gone`);
  const base: ApiPath = `/api/v1/imports/${id}`;
  let path: ApiPath,
    body: object,
    method: "POST" | "DELETE" = "POST";
  let leftOut: string[] = [];
  if (action === "import-rows") {
    const rowAction = importRowActions.find((a) => a === form.get("rowAction"));
    const rowIds = [...new Set(form.getAll("rowIds").filter((r) => isUuid(r)))];
    if (!rowAction || !rowIds.length) return redirectResponse(screen(id, form));
    const request_: ImportRowsRequest = {
      version,
      rowIds,
      action: rowAction,
      ...target(rowAction, form),
    };
    path = `/api/v1/imports/${id}/rows`;
    body = request_;
    if (rowAction === "leave_out") leftOut = rowIds;
  } else if (action === "import-review" || action === "import-commit" || action === "import-undo") {
    path = `/api/v1/imports/${id}/${action.slice("import-".length)}`;
    body = { version };
  } else if (action === "import-cancel") {
    path = base;
    body = { version };
    method = "DELETE";
  } else return redirectResponse(screen(id, form));
  const result = await formPost<ImportView>(request, path, body, false, method);
  if (result.status === 401)
    return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(screen(id, form))}`);
  if (!result.ok)
    return redirectResponse(
      result.code === "not_found"
        ? `${start}?notice=import-gone`
        : screen(id, form, refused(result.code)),
    );
  // Links an earlier Import added stay in their collections; only what is left is forgotten.
  if (action === "import-cancel")
    return redirectResponse(
      `${start}?notice=${form.get("added") ? "import-closed" : "import-cancelled"}`,
    );
  if (action === "import-review") {
    // From Done ("Review them") the links that still need attention are what's left to see.
    const view = result.data;
    const status =
      view && !view.counts.ready && view.counts.attention ? "attention" : form.get("status");
    form.set("status", status ?? "");
  }
  if (leftOut.length) {
    const next = new URL(screen(id, form, "import-left-out"), "http://local.invalid");
    next.searchParams.set("n", String(leftOut.length));
    if (leftOut.length <= undoableLeftOut) next.searchParams.set("left", leftOut.join(","));
    return redirectResponse(`${next.pathname}${next.search}`);
  }
  return redirectResponse(screen(id, form));
}

// Where chosen links go. A collection is `c:<id>` or `new:<name>`; a section `s:<id>`, `new:<name>`,
// or empty for above the sections.
function target(action: ImportRowAction, form: URLSearchParams) {
  const value = form.get("target") ?? "";
  if (action === "collection") {
    if (value.startsWith("c:") && isUuid(value.slice(2))) return { collectionId: value.slice(2) };
    if (value.startsWith("new:")) return { newCollection: value.slice(4, 259) };
    return {};
  }
  if (action === "section") {
    if (value.startsWith("s:") && isUuid(value.slice(2))) return { sectionId: value.slice(2) };
    if (value.startsWith("new:")) return { newSection: value.slice(4, 259) };
  }
  return {};
}

/**
 * Start: the chosen file goes to the API with the hub it fills, which reads it and matches its
 * folders. The body is bounded before it is parsed; Content-Length is not trusted.
 */
export async function startImport(request: Request) {
  const config = webServerConfig();
  if (
    request.headers.get("origin") !== config.publicOrigin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response("Forbidden", { status: 403 });
  const limit = 10 * 1024 * 1024 + 65536,
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    const reader = request.body?.getReader();
    if (reader)
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
          await reader.cancel();
          return redirectResponse(`${start}?notice=import-large`);
        }
        chunks.push(value);
      }
    const parsed = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type") ?? "" },
      body: Buffer.concat(chunks),
    }).formData();
    const hubId = parsed.get("hubId"),
      file = parsed.get("file");
    if (!isUuid(typeof hubId === "string" ? hubId : null) || !(file instanceof File) || !file.size)
      return redirectResponse(`${start}?notice=import-no-file`);
    const body = new FormData();
    body.set("hubId", String(hubId));
    body.set("file", file);
    const headers = new Headers({ Accept: "application/json", Origin: config.publicOrigin });
    const cookie = authCookies(request.headers.get("cookie") ?? "");
    if (cookie) headers.set("cookie", cookie);
    const result = await serverSend<ImportView>(
      "/api/v1/imports",
      body,
      { method: "POST", headers, timeout: 30_000 },
      request.headers,
    );
    if (result.status === 401)
      return redirectResponse(`/sign-in?returnTo=${encodeURIComponent(start)}`);
    if (!result.ok) return redirectResponse(`${start}?notice=${refused(result.code)}`);
    return redirectResponse(`${start}/${result.data.id}`);
  } catch {
    return redirectResponse(`${start}?notice=import-invalid`);
  }
}
