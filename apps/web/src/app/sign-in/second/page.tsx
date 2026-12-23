import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, FieldError } from "../../../components/auth-card";
import { NativeForm } from "../../../components/native-form";
import { DraftSummary } from "../../../components/start-steps";
import { readDraft } from "../../../lib/capture-server";
import { readFlow } from "../../../lib/form-server";
import { queryValue } from "../../../lib/http";
import { signInError } from "../../../lib/sign-in-errors";
import { draftId, isDraftPath } from "../../../lib/validation";

export const metadata: Metadata = { title: "Confirm it's you" };
export const dynamic = "force-dynamic";

/** The authenticator's code, after a password, for an account protected by one; through Start, still
 * its step 3 of 3 under the draft. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, flow] = await Promise.all([searchParams, readFlow()]);
  if (!flow) redirect("/sign-in?error=flow-expired");
  const draft = draftId(flow.returnTo) ? await readDraft(draftId(flow.returnTo) ?? "") : null;
  const error = signInError(query, { "wrong-code": "wrong-totp" })?.message ?? null;
  return (
    <AuthCard
      kind={draft?.start ? "start" : "signin"}
      back="/sign-in/password"
      step={draft?.start ? [3, 3] : undefined}
    >
      {draft?.start && <DraftSummary draft={draft} />}
      {queryValue(query.notice) === "password-changed" && (
        <p className="au-sent" role="status">
          Password changed. We've emailed you to say so.
        </p>
      )}
      <h1 id="au-h">Confirm it's you</h1>
      <p className="au-lead">Your account is protected by an authenticator app.</p>
      <NativeForm action="/forms/sign-in-totp" className="au-form">
        <label className="au-lbl" htmlFor="au-code">
          Code from your authenticator app
        </label>
        <input
          className="au-in au-code-in"
          id="au-code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          spellCheck={false}
          required
          {...(error ? { "aria-invalid": true, "aria-describedby": "au-code-err" } : {})}
        />
        <FieldError id="au-code-err" message={error} />
        <div className="au-tools">
          <span />
          <a className="linkish" href="/help/recovery">
            Lost your authenticator?
          </a>
        </div>
        <button type="submit" className="btn primary au-wide">
          {isDraftPath(flow.returnTo) ? "Create collection" : "Sign in"}
        </button>
      </NativeForm>
    </AuthCard>
  );
}
