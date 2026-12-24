import type { Metadata } from "next";
import { cookies } from "next/headers";
import { HelpFramed } from "../../../components/help";
import { HelpContactForm } from "../../../components/help-contact-form";
import { queryValue } from "../../../lib/http";
import { readSession } from "../../../lib/session";
import { supportSentCookie } from "../../../lib/support";

export const metadata: Metadata = { title: "Contact support" };
export const dynamic = "force-dynamic";

const failures: Record<string, string> = {
  limited: "You've sent three messages today. Try again tomorrow.",
  busy: "Contact support has had a lot of messages today. Try again tomorrow.",
  unavailable: "We couldn't send your message just now. Try again in a few minutes.",
};

/** Messages a page writes for someone it sends here, by the page's `about` (never free text). */
const written: Record<string, string> = {
  "lost-authenticator":
    "I lost the phone with my authenticator app and can't replace it. Please help me remove it from my account.",
};

// Contact support: one message to the people who run Ntumie, in one step, no subject. Signed in,
// the reply goes to the account's address; signed out, the address to reply to comes first.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const session = await readSession();
  // Sent: where the reply goes rides in a short-lived cookie, never in the address (Next decodes it).
  const sentTo = queryValue(query.sent)
    ? (session?.email ?? (await cookies()).get(supportSentCookie)?.value)
    : undefined;
  const error = queryValue(query.error);
  return (
    <HelpFramed current="contact">
      <article className="lg-doc" aria-labelledby="lg-h">
        {sentTo ? (
          <>
            <h1 id="lg-h">Your message is on its way</h1>
            <p>
              We'll reply to <b>{sentTo}</b>. We usually reply within two working days.
            </p>
            <p>
              <a href="/help">Back to Help</a>
            </p>
          </>
        ) : (
          <>
            <h1 id="lg-h">Contact support</h1>
            <p className="sp-lead">
              Tell us what's happening. We'll reply{" "}
              {session ? (
                <>
                  to <b>{session.email}</b>
                </>
              ) : (
                "by email"
              )}
              , usually within two working days.
            </p>
            {error && failures[error] && (
              <p className="sp-fail" role="alert">
                {failures[error]}
              </p>
            )}
            <HelpContactForm
              signedIn={Boolean(session)}
              error={error}
              written={written[queryValue(query.about) ?? ""]}
            />
          </>
        )}
      </article>
    </HelpFramed>
  );
}
