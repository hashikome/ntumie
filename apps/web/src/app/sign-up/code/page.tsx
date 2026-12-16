import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, FieldError, SigningInAs } from "../../../components/auth-card";
import { NativeForm } from "../../../components/native-form";
import { ResendCode } from "../../../components/resend-code";
import { DraftSummary } from "../../../components/start-steps";
import { readDraft } from "../../../lib/capture-server";
import { readFlow } from "../../../lib/form-server";
import { queryValue } from "../../../lib/http";
import { invitationCard } from "../../../lib/invitation-path";
import { signInError } from "../../../lib/sign-in-errors";
import { draftId } from "../../../lib/validation";

export const metadata: Metadata = { title: "Check your email" };
export const dynamic = "force-dynamic";

/** The one email a new account costs: a code to type here, with no link. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, flow] = await Promise.all([searchParams, readFlow()]);
  if (!flow) redirect("/sign-up?error=flow-expired");
  const draft = draftId(flow.returnTo) ? await readDraft(draftId(flow.returnTo) ?? "") : null;
  // An invitation's address is fixed: Back returns to its card, with no Change.
  const first = flow.named
    ? invitationCard
    : draft?.start
      ? `/sign-in?returnTo=${encodeURIComponent(flow.returnTo)}`
      : `/sign-up?returnTo=${encodeURIComponent(flow.returnTo)}`;
  const error = signInError(query)?.message ?? null;
  return (
    <AuthCard
      kind={draft?.start ? "start" : "signup"}
      back={first}
      step={draft?.start ? [3, 3] : undefined}
    >
      {draft?.start && <DraftSummary draft={draft} />}
      <h1 id="au-h">Check your email</h1>
      {flow.named ? (
        <p className="au-lead">
          We sent a code to <b>{flow.email}</b>.
        </p>
      ) : (
        <SigningInAs email={flow.email} change={first} verb="We sent a code to" />
      )}
      <NativeForm action="/forms/sign-up-code" className="au-form">
        <label className="au-lbl" htmlFor="au-code">
          Code from the email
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
        <button type="submit" className="btn primary au-wide">
          Continue
        </button>
      </NativeForm>
      <div className="au-tools">
        <span className="au-mute">Works for 10 minutes</span>
        <ResendCode retryAt={flow.retryAt ?? 0} />
      </div>
      <p className="au-sent" role="status">
        {queryValue(query.notice) === "resent" ? `We sent a new code to ${flow.email}.` : ""}
      </p>
      <p className="au-small au-rule">No email? Check your spam folder.</p>
    </AuthCard>
  );
}
