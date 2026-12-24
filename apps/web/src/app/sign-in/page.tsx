import type { Collection } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, Consent, EmailField, SignInHelp } from "../../components/auth-card";
import { NativeForm } from "../../components/native-form";
import { DraftSummary } from "../../components/start-steps";
import { readDraft } from "../../lib/capture-server";
import { collectionPath, queryValue, safeReturn } from "../../lib/http";
import { readPendingAction } from "../../lib/pending-action";
import { readShared } from "../../lib/server-api";
import { readSession } from "../../lib/session";
import { signInError } from "../../lib/sign-in-errors";
import { draftId } from "../../lib/validation";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

// What signing in will let someone do, from where it leads.
function reason(
  returnTo: string,
  asked: boolean,
  action?: { label: string },
  why?: string,
  commentingOn?: string,
) {
  // The link just followed says why, ahead of a save still waiting from an earlier click.
  if (why === "report") return "Sign in to report it.";
  // What waits to run once they're in: Save, Subscribe, accepting an invitation.
  if (action) return `Sign in to ${action.label}.`;
  if (!asked) return null;
  if (returnTo.includes("compose=comment"))
    return commentingOn ? `Sign in to comment on ${commentingOn}.` : "Sign in to comment.";
  if (returnTo.startsWith("/settings")) return "Sign in to open Your account.";
  if (returnTo.startsWith("/notifications")) return "Sign in to see your notifications.";
  if (returnTo.startsWith("/manage")) return "Sign in to open Manage.";
  if (/^\/(c\/|@)/.test(returnTo)) return "Sign in to open this collection.";
  return null;
}

/** The title of the collection a signed-out comment waits on, as its reader may see it. */
async function commentTitle(returnTo: string) {
  if (!returnTo.includes("compose=comment")) return undefined;
  const url = new URL(returnTo, "http://local");
  const id = url.pathname.match(/^\/c\/([0-9a-f-]{36})$/)?.[1];
  if (!id) return undefined;
  const read = await readShared<Collection>(
    collectionPath(id),
    url.searchParams.get("k") ?? undefined,
  );
  return read.ok ? read.data.title : undefined;
}

/** Sign in, step one: the address (prototype #visitor-signin); Start a collection's email step. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const returnTo = safeReturn(queryValue(query.returnTo) ?? "/home");
  const waiting = draftId(returnTo);
  const [session, draft, pending] = await Promise.all([
    readSession(),
    waiting ? readDraft(waiting) : null,
    readPendingAction(),
  ]);
  // Signed in already, unless an action waits on a recent sign-in (an operator's, say).
  const waitingAction = pending?.target === returnTo ? pending : undefined;
  if (session && !waitingAction) redirect(returnTo);
  const error = signInError(query);
  const emailError = error ? error.message : null;
  // Start a collection, step 2: every address proves itself with a code first, so the step never
  // tells which accounts exist; then an account signs in and a new address creates one.
  if (draft?.start)
    return (
      <AuthCard kind="start" back={`/start/${draft.id}`} step={[2, 3]}>
        <DraftSummary draft={draft} />
        <h1 id="au-h">Your email</h1>
        <p className="au-lead">Sign in to keep it, or create your account.</p>
        <NativeForm action="/forms/sign-up-email" className="au-form">
          <input type="hidden" name="returnTo" value={returnTo} />
          <EmailField error={emailError} />
          <button type="submit" className="btn primary au-wide">
            Continue
          </button>
        </NativeForm>
        <Consent />
      </AuthCard>
    );
  const lead = draft
    ? "Sign in to save your link."
    : reason(
        returnTo,
        Boolean(queryValue(query.returnTo)),
        waitingAction,
        queryValue(query.why),
        await commentTitle(returnTo),
      );
  return (
    <AuthCard kind="signin" back={draft ? `/capture/${draft.id}` : "/"}>
      <h1 id="au-h">Sign in to Ntumie</h1>
      {lead && <p className="au-lead">{lead}</p>}
      <NativeForm action="/forms/sign-in-email" className="au-form">
        <input type="hidden" name="returnTo" value={returnTo} />
        <input
          type="hidden"
          name="purpose"
          value={queryValue(query.returnTo) ? "continue" : "sign-in"}
        />
        <EmailField error={emailError} autoComplete="username webauthn" />
        <button type="submit" className="btn primary au-wide">
          Continue
        </button>
      </NativeForm>
      <Consent />
      <p className="au-small">
        New here?{" "}
        <a
          href={`/sign-up${queryValue(query.returnTo) ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
        >
          Create an account
        </a>
      </p>
      <SignInHelp />
    </AuthCard>
  );
}
