import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, Consent, SigningInAs } from "../../../components/auth-card";
import { CreateAccountForm } from "../../../components/create-account-form";
import { DraftSummary } from "../../../components/start-steps";
import { readDraft } from "../../../lib/capture-server";
import { readFlow } from "../../../lib/form-server";
import { queryValue } from "../../../lib/http";
import { invitationCard } from "../../../lib/invitation-path";
import { signInError } from "../../../lib/sign-in-errors";
import { draftId } from "../../../lib/validation";

export const metadata: Metadata = { title: "Create your account" };
export const dynamic = "force-dynamic";

/**
 * A new account: both names (required wherever an account is made), then how it signs in: a
 * passkey first, a password if not.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, flow] = await Promise.all([searchParams, readFlow()]);
  if (!flow) redirect("/sign-up?error=flow-expired");
  const draft = draftId(flow.returnTo) ? await readDraft(draftId(flow.returnTo) ?? "") : null;
  const error = signInError(query);
  const passwordError = error && error.name !== "name-required" ? error.message : null;
  const change = flow.named
    ? invitationCard
    : draft?.start
      ? `/sign-in?returnTo=${encodeURIComponent(flow.returnTo)}`
      : `/sign-up?returnTo=${encodeURIComponent(flow.returnTo)}`;
  return (
    <AuthCard
      kind={draft?.start ? "start" : "signup"}
      back={change}
      step={draft?.start ? [3, 3] : undefined}
    >
      {draft?.start && <DraftSummary draft={draft} />}
      {flow.named ? (
        // After an invitation's card, which took both names: only how it signs in.
        <>
          <h1 id="au-h">Choose how you'll sign in</h1>
          <p className="au-lead">
            For <b>{flow.email}</b>.
          </p>
        </>
      ) : (
        <>
          <h1 id="au-h">Create your account</h1>
          <SigningInAs email={flow.email} change={change} verb="Creating an account as" />
        </>
      )}
      <CreateAccountForm
        email={flow.email}
        named={Boolean(flow.named)}
        passwordError={passwordError}
        startWithPassword={queryValue(query.password) === "1"}
      />
      {flow.named ? (
        <Consent />
      ) : (
        // Someone whose account waits at this address isn't told what comes next: they land on
        // their hub, as a sign-in does.
        !flow.waiting && (
          <p className="au-small au-rule">
            {draft?.start
              ? "Next: your collection is created. Your hub comes with it."
              : "Next: start your first collection. Your hub comes with it."}
          </p>
        )
      )}
    </AuthCard>
  );
}
