import type { Metadata } from "next";
import { AuthCard } from "../../../components/auth-card";
import { InvitationEntry } from "../../../components/invitation-entry";

export const metadata: Metadata = { title: "Your invitation" };
export const dynamic = "force-dynamic";

// The email's link: its token is read from the fragment and the card opens on the next page.
export default function Page() {
  return (
    <AuthCard kind="signin" back="/">
      <h1 id="au-h">Opening your invitation</h1>
      <InvitationEntry />
    </AuthCard>
  );
}
