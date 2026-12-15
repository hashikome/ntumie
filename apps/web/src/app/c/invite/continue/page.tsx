import type { Metadata } from "next";
import { FormNotice } from "../../../../components/form-notice";
import { NativeForm } from "../../../../components/native-form";
import { hasCollectionInvite } from "../../../../lib/access-forms";

export const metadata: Metadata = { title: "Open a shared collection" };
export const dynamic = "force-dynamic";
// After sign-in, the invitation waits in a sealed cookie; one button accepts it with this session.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { notice } = await searchParams;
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
      <FormNotice code={typeof notice === "string" ? notice : undefined} />
      <p>You're signed in. Open the collection to add it to Shared with me.</p>
      <NativeForm action="/forms/collection-invite-resume">
        <button type="submit" className="button">
          Open the collection
        </button>
      </NativeForm>
    </section>
  );
}
