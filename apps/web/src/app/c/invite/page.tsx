import type { Metadata } from "next";
import { CollectionInviteEntry } from "../../../components/collection-invite-entry";
import { FormNotice } from "../../../components/form-notice";
import { queryValue } from "../../../lib/http";

export const metadata: Metadata = { title: "Open a shared collection" };
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  return (
    <section className="reader account-flow">
      <h1>Open a shared collection</h1>
      <FormNotice code={queryValue(query.notice)} />
      <CollectionInviteEntry />
    </section>
  );
}
