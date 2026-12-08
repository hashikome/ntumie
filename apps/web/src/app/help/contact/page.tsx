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
  limited: "You've sent several messages just now. Wait a minute, then send it again.",
  unavailable: "We couldn't send your message just now. Try again in a few minutes.",
};

const decoded = (value?: string) => {
  try {
    return value ? decodeURIComponent(value) : undefined;
  } catch {
    return undefined;
  }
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
  // Sent: where the reply goes rides in a short-lived cookie, never in the address.
  const sentTo = queryValue(query.sent)
    ? (session?.email ?? decoded((await cookies()).get(supportSentCookie)?.value))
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
            <HelpContactForm signedIn={Boolean(session)} error={error} />
          </>
        )}
      </article>
    </HelpFramed>
  );
}
