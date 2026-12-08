import type { Metadata } from "next";
import { LegalPage } from "../../components/legal-page";
import { privacyTitle } from "../../lib/legal-docs";

export const metadata: Metadata = { title: privacyTitle };

export default function Page() {
  return <LegalPage kind="privacy" />;
}
