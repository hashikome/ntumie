import type {
  CreateExternalResourceRequest,
  CreateHeadingResourceRequest,
  UpdateCollectionRequest,
  UpdateResourceRequest,
} from "@ntumie/types";
import { maxDescriptionLength, maxNoteLength, maxTags } from "@ntumie/types";
import type { ApiPath } from "./http";
import { captureUrl, isUuid, withScheme } from "./validation";

// Editing in the reader: each change the editor posts to /forms/collection-edit, mapped to the API
// call it makes, or null when the form is not one the editor sends. The API decides the rest.

export interface EditRequest {
  path: ApiPath;
  method: "POST" | "PATCH" | "DELETE";
  body: unknown;
}

const count = (value: string | null, min = 0) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min ? n : null;
};
const text = (form: URLSearchParams, key: string, max: number) => {
  const value = form.get(key);
  return value === null ? undefined : value.slice(0, max);
};

export function collectionEditRequest(form: URLSearchParams): EditRequest | null {
  const id = form.get("id");
  if (!isUuid(id)) return null;
  const base: ApiPath = `/api/v1/collections/${id}`;
  const rid = form.get("rid");
  const item: ApiPath | null = isUuid(rid) ? `${base}/resources/${rid}` : null;
  const version = count(form.get("version"), 1);
  switch (form.get("op")) {
    case "collection": {
      const title = text(form, "title", 255)?.trim();
      const description = text(form, "description", maxDescriptionLength);
      if (!version || title === "") return null;
      return {
        path: base,
        method: "PATCH",
        body: { version, title, description } satisfies UpdateCollectionRequest,
      };
    }
    case "item": {
      if (!item || !version) return null;
      const tags = form.has("tags")
        ? form
            .getAll("tag")
            .map((tag) => tag.trim())
            .filter(Boolean)
            .slice(0, maxTags)
        : undefined;
      return {
        path: item,
        method: "PATCH",
        body: {
          version,
          title: text(form, "title", 255),
          description: text(form, "description", 500),
          note: text(form, "note", maxNoteLength),
          tags,
        } satisfies UpdateResourceRequest,
      };
    }
    case "link": {
      // Typed as Save a link takes it: "garden.org/beds" is https://garden.org/beds.
      const url = captureUrl(withScheme((form.get("url") ?? "").trim()));
      const position = count(form.get("position"));
      if (!url || position === null) return null;
      return {
        path: `${base}/resources/external`,
        method: "POST",
        body: { url, position } satisfies CreateExternalResourceRequest,
      };
    }
    case "section": {
      const title = text(form, "title", 255)?.trim();
      const firstItemId = form.get("firstItemId");
      const firstItemVersion = count(form.get("firstItemVersion"), 1);
      if (!title) return null;
      return {
        path: `${base}/resources/heading`,
        method: "POST",
        body: {
          title,
          ...(isUuid(firstItemId) && firstItemVersion ? { firstItemId, firstItemVersion } : {}),
        } satisfies CreateHeadingResourceRequest,
      };
    }
    case "move": {
      if (!item || !version) return null;
      const direction = form.get("direction");
      const beforeId = form.get("beforeId");
      const beforeVersion = count(form.get("beforeVersion"), 1);
      return {
        path: `${item}/move`,
        method: "PATCH",
        body: {
          version,
          ...(direction === "up" || direction === "down"
            ? { direction }
            : isUuid(beforeId) && beforeVersion
              ? { beforeId, beforeVersion }
              : {}),
        },
      };
    }
    case "remove":
      return item ? { path: item, method: "DELETE", body: {} } : null;
    case "delete": {
      const impactToken = form.get("impactToken") ?? "";
      // Delete both: the hub's last collection, with the hub (its owner only; the API checks).
      const withHub = form.get("withHub") === "1";
      return /^[a-f0-9]{64}$/.test(impactToken)
        ? { path: base, method: "DELETE", body: { impactToken, ...(withHub ? { withHub } : {}) } }
        : null;
    }
    default:
      return null;
  }
}
