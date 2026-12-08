import { webServerConfig } from "@ntumie/config/web-server";
import { PrivacyBody, privacyTitle, TermsBody, ToConfirm, termsTitle } from "../lib/legal-docs";
import { readSession } from "../lib/session";
import { PublicFooter } from "./public-footer";

// The Privacy notice and the Terms of service (prototype legal.js): a draft note, the title, who and
// when, the link to the other document, then its numbered sections. Signed out, the public footer
// follows; signed in, the account menu holds its links.
export async function LegalPage({ kind }: { kind: "privacy" | "terms" }) {
  const session = await readSession();
  const email = webServerConfig().supportEmail ?? "support@ntumie.link";
  const privacy = kind === "privacy";
  return (
    <div className="lg">
      <article className="lg-doc" aria-labelledby="lg-h">
        <p className="lg-draft">
          <b>Draft.</b> Written from what Ntumie does. Before launch, Ntumie's owner checks it
          against how the service works, a lawyer reviews it under Tanzanian law, including the
          Personal Data Protection Act, and the parts marked <ToConfirm>to confirm</ToConfirm> need
          a decision.
        </p>
        <h1 id="lg-h">{privacy ? privacyTitle : termsTitle}</h1>
        <p className="lg-meta">
          Shikome Technology Limited · Effective <ToConfirm>date to confirm</ToConfirm> ·{" "}
          <a href={privacy ? "/terms" : "/privacy"}>{privacy ? termsTitle : privacyTitle}</a>
        </p>
        {privacy ? <PrivacyBody email={email} /> : <TermsBody email={email} />}
      </article>
      {!session && <PublicFooter />}
    </div>
  );
}
