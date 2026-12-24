import "server-only";
import { readDraft, saveDraft } from "./capture-server";
import { flowCookie, formPost, redirectResponse } from "./form-server";
import { authCookies } from "./http";
import {
  accountFingerprint,
  lastAccountCookie,
  pendingActionCookie,
  readPendingAction,
} from "./pending-action";
import { endSettingsFlows } from "./settings-forms";
import type { SignInFlow } from "./sign-in-flow";
import { draftId } from "./validation";
export async function completeSignIn(
  request: Request,
  flow: SignInFlow,
  result: { setCookies?: string[]; data?: { done?: { leaving?: boolean } | null } },
) {
  const verified = result.setCookies?.length
    ? result.setCookies.map((cookie) => cookie.split(";")[0]).join("; ")
    : authCookies(request.headers.get("cookie") ?? "");
  // The new session, the flow ended, and nothing left half set up by whoever was here before.
  const done = [
    ...(result.setCookies ?? []),
    flowCookie("", 0),
    lastAccountCookie(flow.email),
    ...(await endSettingsFlows()),
  ];
  // Someone who chose to leave lands on their scheduled deletion, with Cancel deletion.
  if (result.data?.done?.leaving) return redirectResponse("/settings/leave", done);
  // Signed in again: run the action that asked for it, with the new session.
  if (flow.purpose === "resume") {
    const pending = await readPendingAction();
    // Keep shared recovery data until replay returns, including if this request
    // is interrupted before the API command can run.
    const finish = async (target: string) =>
      redirectResponse(target, [...done, await pendingActionCookie(null)]);
    // A waiting action runs only for the person it belongs to, or, for a signed-out visitor's own
    // request (Subscribe), for whoever signed in to finish it.
    if (
      !pending ||
      pending.target !== flow.returnTo ||
      (!pending.anyone && pending.owner !== accountFingerprint(flow.email))
    )
      return finish(flow.returnTo);
    const headers = new Headers(request.headers);
    headers.set("cookie", verified);
    const replay = await formPost<{ token?: string }>(
      new Request(request.url, { headers }),
      pending.path,
      pending.body,
      false,
      pending.method ?? "POST",
    );
    const join = pending.target.includes("?") ? "&" : "?";
    const notice = replay.ok
      ? (pending.success ?? "done")
      : replay.status === 409
        ? "conflict"
        : replay.status === 403
          ? "forbidden"
          : replay.status === 429
            ? "limited"
            : "unavailable";
    return finish(
      `${pending.target}${join}notice=${notice}${pending.anchor ? `#${pending.anchor}` : ""}`,
    );
  }
  const captureId = draftId(flow.returnTo);
  if (captureId) {
    const draft = await readDraft(captureId);
    if (draft) {
      const headers = new Headers(request.headers);
      headers.set("cookie", verified);
      return saveDraft(new Request(request.url, { headers }), draft, done);
    }
  }
  return redirectResponse(flow.returnTo, done);
}
