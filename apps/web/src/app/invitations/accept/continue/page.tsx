import type { Metadata } from "next";
import { FormNotice } from "../../../../components/form-notice";
import { NativeForm } from "../../../../components/native-form";
import { hasHubInvite, hasHubTransfer, waitingOpenInvite } from "../../../../lib/access-forms";

export const metadata: Metadata = { title: "Join a hub" };
export const dynamic = "force-dynamic";
// After sign-in or sign-up, a transfer of a hub (or an invitation into one) waits in a sealed cookie;
// one button accepts it with this session. One that lapsed, was revoked or cancelled, was used, or
// names another person lands here too, without the cookie.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // A waiting transfer or invitation is told by its cookie (sign-in keeps no query of its own); a
  // refused one comes back marked by kind.
  const [waitingOpen, waitingTransfer, waitingInvite, { kind, notice }] = await Promise.all([
    waitingOpenInvite(),
    hasHubTransfer(),
    hasHubInvite(),
    searchParams,
  ]);
  const notes = <FormNotice code={typeof notice === "string" ? notice : undefined} />;
  // Opened while the service couldn't say what it is: the same step again.
  if (waitingOpen)
    return (
      <section className="reader account-flow">
        <h1>Open your invitation</h1>
        {notes}
        <NativeForm action="/forms/invitation-open">
          <button type="submit" className="button">
            Try again
          </button>
        </NativeForm>
      </section>
    );
  const transfer = waitingTransfer || (!waitingInvite && kind === "transfer");
  if (!waitingTransfer && !waitingInvite)
    return (
      <section className="reader feedback">
        <h1>{transfer ? "Transfer unavailable" : "Invitation unavailable"}</h1>
        <p>
          {transfer
            ? "It was cancelled, or it lapsed because you're no longer a manager of the hub. Open the link in the email again, signed in as yourself, or ask its owner."
            : "Open the link in your invitation email again, signed in with the address it was sent to, or ask for a new one."}
        </p>
      </section>
    );
  return (
    <section className="reader account-flow">
      <h1>{transfer ? "Own a hub" : "Join a hub"}</h1>
      {notes}
      <p>
        {transfer
          ? "You're signed in. Accept to become the hub's owner; its owner stays on as a manager."
          : "You're signed in. Accept the invitation to take the role it names."}
      </p>
      <NativeForm action={transfer ? "/forms/hub-transfer-resume" : "/forms/hub-invite-resume"}>
        <button type="submit" className="button">
          {transfer ? "Accept ownership" : "Accept invitation"}
        </button>
      </NativeForm>
    </section>
  );
}
