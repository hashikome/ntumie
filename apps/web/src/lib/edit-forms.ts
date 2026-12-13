import type {
  CreateExportRequest,
  CreateExternalResourceRequest,
  CreateHeadingResourceRequest,
  UpdateCollectionRequest,
  UpdateResourceRequest,
} from "@ntumie/types";
import { maxDescriptionLength, maxNoteLength, maxTags } from "@ntumie/types";
import { formPost, redirectResponse } from "./form-server";
import { type ApiPath, safeReturn } from "./http";
import { serverDownload } from "./server-transport";
import { isUuid } from "./validation";

// Editing in the reader (slice 2, step 5). Every change the editor makes is one of these, answered
// as JSON to its script; Editing needs JavaScript, so nothing here redirects. The API decides.

const json = (result: { ok: boolean; status?: number }) =>
  Response.json(result, {
    status: result.ok ? 200 : result.status || 503,
    headers: { "Cache-Control": "private, no-store" },
  });
const invalid = () => json({ ok: false, status: 400, code: "validation_failed" } as never);
const count = (value: string | null, min = 0) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min ? n : null;
};
const text = (form: URLSearchParams, key: string, max: number) => {
  const value = form.get(key);
  return value === null ? undefined : value.slice(0, max);
};

export async function collectionEditForm(request: Request, form: URLSearchParams) {
  if (!request.headers.get("accept")?.includes("application/json")) return invalid();
  const id = form.get("id");
  if (!isUuid(id)) return invalid();
  const base: ApiPath = `/api/v1/collections/${id}`;
  const rid = form.get("rid");
  const item: ApiPath | null = isUuid(rid) ? `${base}/resources/${rid}` : null;
  const version = count(form.get("version"), 1);
  switch (form.get("op")) {
    case "collection": {
      const title = text(form, "title", 255)?.trim();
      const description = text(form, "description", maxDescriptionLength);
      if (!version || title === "") return invalid();
      return json(
        await formPost(
          request,
          base,
          { version, title, description } satisfies UpdateCollectionRequest,
          false,
          "PATCH",
        ),
      );
    }
    case "item": {
      if (!item || !version) return invalid();
      const tags = form.has("tags")
        ? form
            .getAll("tag")
            .map((tag) => tag.trim())
            .filter(Boolean)
            .slice(0, maxTags)
        : undefined;
      return json(
        await formPost(
          request,
          item,
          {
            version,
            title: text(form, "title", 255),
            description: text(form, "description", 500),
            note: text(form, "note", maxNoteLength),
            tags,
          } satisfies UpdateResourceRequest,
          false,
          "PATCH",
        ),
      );
    }
    case "link": {
      const url = form.get("url")?.trim();
      const position = count(form.get("position"));
      if (!url || url.length > 2048 || position === null) return invalid();
      return json(
        await formPost(request, `${base}/resources/external`, {
          url,
          position,
        } satisfies CreateExternalResourceRequest),
      );
    }
    case "section": {
      const title = text(form, "title", 255)?.trim();
      const firstItemId = form.get("firstItemId");
      const firstItemVersion = count(form.get("firstItemVersion"), 1);
      if (!title) return invalid();
      return json(
        await formPost(request, `${base}/resources/heading`, {
          title,
          ...(isUuid(firstItemId) && firstItemVersion ? { firstItemId, firstItemVersion } : {}),
        } satisfies CreateHeadingResourceRequest),
      );
    }
    case "move": {
      if (!item || !version) return invalid();
      const direction = form.get("direction");
      const beforeId = form.get("beforeId");
      const beforeVersion = count(form.get("beforeVersion"), 1);
      return json(
        await formPost(
          request,
          `${item}/move`,
          {
            version,
            ...(direction === "up" || direction === "down"
              ? { direction }
              : isUuid(beforeId) && beforeVersion
                ? { beforeId, beforeVersion }
                : {}),
          },
          false,
          "PATCH",
        ),
      );
    }
    case "remove":
      if (!item) return invalid();
      return json(await formPost(request, item, {}, false, "DELETE"));
    case "delete": {
      const impactToken = form.get("impactToken") ?? "";
      if (!/^[a-f0-9]{64}$/.test(impactToken)) return invalid();
      return json(await formPost(request, base, { impactToken }, false, "DELETE"));
    }
    default:
      return invalid();
  }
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
  const response = await serverDownload(
    "/api/v1/exports",
    { format, collectionIds: [id] } satisfies CreateExportRequest,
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
