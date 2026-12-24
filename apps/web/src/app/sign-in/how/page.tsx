import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, SigningInAs } from "../../../components/auth-card";
import { PasskeyStep } from "../../../components/passkey-step";
import { DraftSummary } from "../../../components/start-steps";
import { readDraft } from "../../../lib/capture-server";
import { readFlow } from "../../../lib/form-server";
import { queryValue } from "../../../lib/http";
import { invitationCard } from "../../../lib/invitation-path";
import { draftId } from "../../../lib/validation";

export const metadata: Metadata = { title: "Choose how to sign in" };
export const dynamic = "force-dynamic";

/** Choose how to sign in, for every address after Continue: a passkey first, the password next. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, flow] = await Promise.all([searchParams, readFlow()]);
  if (!flow) redirect("/sign-in?error=flow-expired");
  const draft = draftId(flow.returnTo) ? await readDraft(draftId(flow.returnTo) ?? "") : null;
  const first = `/sign-in?returnTo=${encodeURIComponent(flow.returnTo)}`;
  return (
    <AuthCard
      kind={draft?.start ? "start" : "signin"}
      back={flow.invited ? invitationCard : first}
      step={draft?.start ? [3, 3] : undefined}
    >
      {draft?.start && <DraftSummary draft={draft} />}
      {queryValue(query.notice) === "known" && (
        <p className="au-sent" role="status">
          You already have an account. Sign in to continue.
        </p>
      )}
      <h1 id="au-h">Choose how to sign in</h1>
      <SigningInAs email={flow.email} change={flow.invited ? undefined : first} />
      <PasskeyStep mode="sign-in" label="Use a passkey" />
      <a className="btn au-wide" href="/sign-in/password">
        Use your password
      </a>
      <p className="au-small au-rule">
        No passkey on this device? Use your password. If you set up an authenticator app, it asks
        for its code next.
      </p>
    </AuthCard>
  );
}
