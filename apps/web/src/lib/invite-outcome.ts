import type { Failure } from "./http";

/**
 * What a failed check or accept says about an invitation. Only the API's own refusals end it: not
 * found (unknown, used, lapsed or another person's), or a collection that takes nobody new. Anything
 * else (too many requests, an outage) says nothing of the invitation, so it is kept.
 */
export function inviteOutcome({
  status,
  code,
}: Pick<Failure, "status" | "code">): "sign-in" | "refused" | "retry" {
  if (status === 401) return "sign-in";
  return status === 404 || code === "collection_read_only" || code === "collection_held"
    ? "refused"
    : "retry";
}
