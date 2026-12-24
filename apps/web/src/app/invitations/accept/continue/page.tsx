import type { InvitationPreview } from "@ntumie/types";
import type { Metadata } from "next";
import { AuthCard, FieldError } from "../../../../components/auth-card";
import { FormNotice } from "../../../../components/form-notice";
import { NativeForm } from "../../../../components/native-form";
import { queryValue } from "../../../../lib/http";
import { waitingInvitation } from "../../../../lib/invitation-forms";
import { invitationCard } from "../../../../lib/invitation-path";
import { readSession } from "../../../../lib/session";
import { signInError } from "../../../../lib/sign-in-errors";

export const metadata: Metadata = { title: "Your invitation" };
export const dynamic = "force-dynamic";

/** What the invitation asks, in the prototype's words. */
function asks(preview: InvitationPreview) {
  if (preview.kind === "team")
    return (
      <>
        to be {preview.role === "admin" ? "Ntumie's" : "a"} <b>{preview.role}</b>
      </>
    );
  return preview.role === "editor" ? "to edit its collections" : "to manage it";
}

/**
 * The one light card every team, hub and transfer invitation opens (prototype auth.js `inviteCard`):
 * who invited which address to do what, both names if the address is new, and Accept. A new address
 * then gets a code and chooses how it signs in; an account signs in as usual. The role is given only
 * once the invited address is in.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, waiting, session] = await Promise.all([
    searchParams,
    waitingInvitation(),
    readSession(),
  ]);
  const home = session ? "/home" : "/";
  const preview = waiting?.preview;
  if (!waiting)
    return (
      <AuthCard kind="signin" back={home}>
        <h1 id="au-h">This invitation no longer works</h1>
        <p className="au-lead">
          It expired, or was withdrawn, replaced by a newer one or already accepted. Ask the person
          who invited you for another.
        </p>
        <a className="btn au-wide" href={home}>
          {session ? "Go to your home" : "Go to Ntumie"}
        </a>
      </AuthCard>
    );
  // Opened while the service couldn't say what it is: the same step again.
  if (!preview)
    return (
      <AuthCard kind="signin" back={home}>
        <h1 id="au-h">Open your invitation</h1>
        <FormNotice code={queryValue(query.notice)} />
        <NativeForm action="/forms/invitation-open" className="au-form">
          <button type="submit" className="btn primary au-wide">
            Try again
          </button>
        </NativeForm>
      </AuthCard>
    );
  const email = <b>{preview.email}</b>;
  if (session && session.email.toLowerCase() !== preview.email)
    return (
      <AuthCard kind="signin" back={home}>
        <h1 id="au-h">This invitation is for another account</h1>
        <p className="au-lead">
          It was sent to {email}. You're signed in as <b>{session.email}</b>.
        </p>
        <NativeForm action="/forms/sign-out" className="au-form">
          <input type="hidden" name="returnTo" value={invitationCard} />
          <button type="submit" className="btn primary au-wide">
            Sign out and continue
          </button>
        </NativeForm>
      </AuthCard>
    );
  const by = <b>{preview.invitedBy ?? "ntumie."}</b>;
  const ignore = (
    <p className="au-small au-rule">
      Not you, or not expecting this? Ignore it:{" "}
      {preview.kind === "transfer"
        ? "you stay a manager and nothing changes."
        : "the invitation expires on its own."}
    </p>
  );
  const notice = <FormNotice code={queryValue(query.notice)} />;
  // Accepting signed out starts signing in; a refusal of that comes back here to be told.
  const refusal =
    queryValue(query.error) === "names" ? null : (signInError(query)?.message ?? null);
  const refused = <FieldError id="au-accept-err" message={refusal} />;
  if (preview.kind === "transfer")
    return (
      <AuthCard kind="signin" back={home}>
        <h1 id="au-h">Own {preview.hub}</h1>
        {notice}
        <p className="au-lead">
          {by} asked {email} to become its owner, and stays on as a manager.
        </p>
        <NativeForm action="/forms/invitation-accept" className="au-form">
          {refused}
          <button type="submit" className="btn primary au-wide">
            Accept ownership
          </button>
        </NativeForm>
        {preview.locksPrivate && (
          <p className="au-small">On the free plan, its private collections become read-only.</p>
        )}
        {ignore}
      </AuthCard>
    );
  const nameError = queryValue(query.error) === "names" ? "Enter your first and last name." : null;
  const invalid = nameError ? { "aria-invalid": true, "aria-describedby": "au-names-err" } : {};
  return (
    <AuthCard kind="signin" back={home}>
      <h1 id="au-h">{preview.kind === "team" ? "Join the Ntumie team" : `Join ${preview.hub}`}</h1>
      {notice}
      <p className="au-lead">
        {by} invited {email} {asks(preview)}.
      </p>
      <NativeForm action="/forms/invitation-accept" className="au-form">
        {!preview.account && (
          <>
            <div className="acct-pair">
              <div>
                <label className="au-lbl" htmlFor="au-given">
                  First name
                </label>
                <input
                  className="au-in"
                  id="au-given"
                  name="givenName"
                  autoComplete="given-name"
                  maxLength={200}
                  {...invalid}
                />
              </div>
              <div>
                <label className="au-lbl" htmlFor="au-family">
                  Last name
                </label>
                <input
                  className="au-in"
                  id="au-family"
                  name="familyName"
                  autoComplete="family-name"
                  maxLength={200}
                  {...invalid}
                />
              </div>
            </div>
            <FieldError id="au-names-err" message={nameError} />
          </>
        )}
        {refused}
        <button type="submit" className="btn primary au-wide">
          Continue to Ntumie
        </button>
      </NativeForm>
      {!preview.account ? (
        <p className="au-small">Then we email you a code, and you choose how you'll sign in.</p>
      ) : (
        !session && <p className="au-small">Then sign in as usual.</p>
      )}
      {ignore}
    </AuthCard>
  );
}
