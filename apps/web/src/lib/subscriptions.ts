import "server-only";
import type { SubscriptionsView } from "@ntumie/types";
import { cache } from "react";
import { serverRead } from "./server-api";
import { readSession } from "./session";

/** The signed-in person's subscriptions, read once per request (null signed out or unavailable). */
export const mySubscriptions = cache(async (): Promise<SubscriptionsView | null> => {
  if (!(await readSession())) return null;
  const read = await serverRead<SubscriptionsView>("/api/v1/me/subscriptions");
  return read.ok ? read.data : null;
});
