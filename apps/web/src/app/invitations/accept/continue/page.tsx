import type { Metadata } from "next";
import { NativeForm } from "../../../../components/native-form";
import { hasHubInvite } from "../../../../lib/access-forms";

export const metadata: Metadata = { title: "Join a hub" };
export const dynamic = "force-dynamic";
// After sign-in or sign-up, an invitation into a hub waits in a sealed cookie; one button accepts it
// with this session. An invitation that lapsed, was revoked, was used, or names another address lands
// here too, without the cookie.
export default async function Page() {
  if (!(await hasHubInvite()))
    return (
      <section className="reader feedback">
        <h1>Invitation unavailable</h1>
        <p>
          Open the link in your invitation email again, signed in with the address it was sent to,
          or ask for a new one.
        </p>
      </section>
    );
  return (
    <section className="reader account-flow">
      <h1>Join a hub</h1>
      <p>You're signed in. Accept the invitation to take the role it names.</p>
      <NativeForm action="/forms/hub-invite-resume">
        <button type="submit" className="button">
          Accept invitation
        </button>
      </NativeForm>
    </section>
  );
}
