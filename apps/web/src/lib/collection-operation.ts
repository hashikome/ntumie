"use server";
import { webServerConfig } from "@ntumie/config/web-server";
import type {
  CreateShareRequest,
  LinkResetResult,
  TransferCollectionRequest,
  UpdateCollectionRequest,
} from "@ntumie/types";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { CollectionOperationState } from "../components/collection-operation-fields";
import { formPost } from "./form-server";
import { type ApiPath, safeDocumentReturn, safeReturn } from "./http";
import { keepPendingAction } from "./pending-action";
import { isUuid } from "./validation";

export async function collectionOperation(
  _previous: CollectionOperationState,
  data: FormData,
): Promise<CollectionOperationState> {
  const incoming = await headers();
  if (incoming.get("origin") !== webServerConfig().publicOrigin) throw new Error("Invalid origin");
  const id = String(data.get("id") ?? "");
  const action = String(data.get("action") ?? "");
  if (!isUuid(id)) return { error: "Invalid collection." };
  const base: ApiPath = `/api/v1/collections/${id}`;
  let path = base;
  let method: "POST" | "DELETE" | "PATCH" = "POST";
  let body: Record<string, unknown> = {};
  const impactToken = String(data.get("impactToken") ?? "");
  if (["delete", "transfer"].includes(action) && !/^[a-f0-9]{64}$/.test(impactToken))
    return { error: "Reload this page to review what will change." };
  switch (action) {
    case "delete":
      body = { impactToken };
      method = "DELETE";
      break;
    case "transfer":
      path = `${base}/transfer`;
      body = {
        email: String(data.get("email") ?? "").trim(),
        impactToken,
      } satisfies TransferCollectionRequest;
      break;
    case "grant": {
      const role = String(data.get("role") ?? "viewer");
      if (role !== "viewer" && role !== "contributor") return { error: "Choose a valid role." };
      path = `${base}/shares`;
      body = {
        email: String(data.get("email") ?? "").trim(),
        role,
      } satisfies CreateShareRequest;
      break;
    }
    case "revoke": {
      const userId = String(data.get("userId") ?? "");
      if (!isUuid(userId)) return { error: "Invalid person." };
      path = `${base}/shares/${userId}`;
      method = "DELETE";
      break;
    }
    case "set_visibility": {
      const visibility = String(data.get("visibility") ?? "");
      const version = Number(data.get("version"));
      if (visibility !== "public" && visibility !== "link" && visibility !== "private")
        return { error: "Choose who can read it." };
      if (!Number.isInteger(version) || version < 1)
        return { error: "Reload this page and try again." };
      method = "PATCH";
      body = { visibility, version } satisfies UpdateCollectionRequest;
      break;
    }
    case "reset_link":
      path = `${base}/link/reset`;
      break;
    default:
      return { error: "Choose an available action." };
  }
  const result = await formPost<Partial<LinkResetResult>>(
    new Request(webServerConfig().publicOrigin, { headers: incoming }),
    path,
    body,
    false,
    method,
  );
  if (!result.ok && result.status === 401) {
    const target = safeReturn(
      action === "delete" || action === "transfer" ? "/manage/collections" : `/c/${id}/access`,
    );
    const labels: Record<string, string> = {
      delete: "delete this collection",
      transfer: "transfer this collection",
      grant: "grant access to this collection",
      revoke: "remove access to this collection",
      set_visibility: "change who can read this collection",
      reset_link: "reset this collection's link",
    };
    await keepPendingAction({
      path,
      method,
      body,
      target,
      label: labels[action],
      issued: Date.now(),
    });
    redirect(`/sign-in?returnTo=${encodeURIComponent(target)}`);
  }
  if (!result.ok && result.code === "version_conflict" && ["delete", "transfer"].includes(action))
    redirect(
      `/c/${id}/actions?${new URLSearchParams({ action, notice: "impact-changed", returnTo: safeDocumentReturn(data.get("returnTo") ?? `/c/${id}`) })}`,
    );
  if (!result.ok)
    return {
      error:
        result.status === 403 || result.status === 404
          ? "This action is no longer available to you."
          : result.code === "collection_held"
            ? "Distribution is on hold. Contact support for review."
            : result.code === "private_people_limit"
              ? "Free plans share a private collection with up to 3 people, you included. Remove people first."
              : result.code === "version_conflict"
                ? "This collection changed since you opened it. Reload and try again."
                : "The action could not be completed. Check the details and current access, then try again.",
    };
  if (action === "delete" || action === "transfer") redirect("/manage/collections?notice=done");
  redirect(`/c/${id}/access?notice=done`);
}
