"use server";
import type { ManagedCollection } from "@ntumie/types";
import { managedCollectionsRows } from "../../components/manage-rows";
import type { ManageRow } from "../../components/manage-table";
import { failure, type Result } from "../../lib/http";
import { serverRead } from "../../lib/server-api";

type List = "managed-collections";

// A continuation read returns server-rendered rows so operation forms retain
// their server-generated IDs. Each request uses the current session and API policy;
// the API rejects signed-out or unauthorized reads, so no separate session pre-read.
export async function loadManageRows(
  kind: List,
  sealed: string,
  cursor: string,
): Promise<Result<ManageRow[]>> {
  if (
    typeof cursor !== "string" ||
    cursor.length > 4096 ||
    typeof sealed !== "string" ||
    sealed.length > 4096
  )
    return failure("invalid_cursor", 400);
  switch (kind) {
    case "managed-collections": {
      const params = new URLSearchParams({ cursor, ...(sealed ? { q: sealed } : {}) });
      const result = await serverRead<ManagedCollection[]>(`/api/v1/manage/collections?${params}`);
      return result.ok ? { ...result, data: managedCollectionsRows(result.data) } : result;
    }
    default:
      return failure("not_found", 404);
  }
}
