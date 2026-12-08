import type { ReactNode } from "react";
import { PublicFooter } from "../../components/public-footer";
import { readSession } from "../../lib/session";

// Signed out, Help ends with the public pages' footer; signed in, the account menu holds its links.
export default async function HelpLayout({ children }: { children: ReactNode }) {
  const session = await readSession();
  return (
    <>
      {children}
      {!session && <PublicFooter />}
    </>
  );
}
