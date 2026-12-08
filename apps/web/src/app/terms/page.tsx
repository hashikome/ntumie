import type { Metadata } from "next";
import { LegalPage } from "../../components/legal-page";
import { termsTitle } from "../../lib/legal-docs";

export const metadata: Metadata = { title: termsTitle };

export default function Page() {
  return <LegalPage kind="terms" />;
}
