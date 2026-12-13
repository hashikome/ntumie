import type { Metadata } from "next";
import { NativeForm } from "../../../../components/native-form";
import { hasCollectionInvite } from "../../../../lib/access-forms";

export const metadata: Metadata = { title: "Open a shared collection" };
export const dynamic = "force-dynamic";
// After sign-in, the invitation waits in a sealed cookie; one button accepts it with this session.
export default async function Page() {
  if (!(await hasCollectionInvite()))
    return (
      <section className="reader feedback">
        <h1>Invitation unavailable</h1>
        <p>Open the link in your invitation email again, or ask for a new one.</p>
      </section>
    );
  return (
    <section className="reader account-flow">
      <h1>Open a shared collection</h1>
      <p>You're signed in. Open the collection to add it to Shared with me.</p>
      <NativeForm action="/forms/collection-invite-resume">
        <button type="submit" className="button">
          Open the collection
        </button>
      </NativeForm>
    </section>
  );
}
