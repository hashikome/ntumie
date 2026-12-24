import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, Consent, FieldError, SigningInAs } from "../../../components/auth-card";
import { NativeForm } from "../../../components/native-form";
import { PasskeyStep } from "../../../components/passkey-step";
import { DraftSummary } from "../../../components/start-steps";
import { readDraft } from "../../../lib/capture-server";
import { readFlow } from "../../../lib/form-server";
import { queryValue } from "../../../lib/http";
import { invitationCard } from "../../../lib/invitation-path";
import { signInError } from "../../../lib/sign-in-errors";
import { draftId } from "../../../lib/validation";

export const metadata: Metadata = { title: "Create your account" };
export const dynamic = "force-dynamic";

/**
 * A new account: both names (required wherever an account is made), then how it signs in: a
 * passkey first, a password if not.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, flow] = await Promise.all([searchParams, readFlow()]);
  if (!flow) redirect("/sign-up?error=flow-expired");
  const draft = draftId(flow.returnTo) ? await readDraft(draftId(flow.returnTo) ?? "") : null;
  const usePassword = queryValue(query.password) === "1";
  const error = signInError(query);
  const nameError = error?.name === "name-required" ? error.message : null;
  const passwordError = error && error.name !== "name-required" ? error.message : null;
  const change = flow.named
    ? invitationCard
    : draft?.start
      ? `/sign-in?returnTo=${encodeURIComponent(flow.returnTo)}`
      : `/sign-up?returnTo=${encodeURIComponent(flow.returnTo)}`;
  return (
    <AuthCard
      kind={draft?.start ? "start" : "signup"}
      back={change}
      step={draft?.start ? [3, 3] : undefined}
    >
      {draft?.start && <DraftSummary draft={draft} />}
      {flow.named ? (
        // After an invitation's card, which took both names: only how it signs in.
        <>
          <h1 id="au-h">Choose how you'll sign in</h1>
          <p className="au-lead">
            For <b>{flow.email}</b>.
          </p>
        </>
      ) : (
        <>
          <h1 id="au-h">Create your account</h1>
          <SigningInAs email={flow.email} change={change} verb="Creating an account as" />
        </>
      )}
      <NativeForm action="/forms/sign-up-password" className="au-form" id="au-create">
        {!flow.named && (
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
                  required
                  {...(nameError
                    ? { "aria-invalid": true, "aria-describedby": "au-names-err" }
                    : {})}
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
                  required
                  {...(nameError
                    ? { "aria-invalid": true, "aria-describedby": "au-names-err" }
                    : {})}
                />
              </div>
            </div>
            <FieldError id="au-names-err" message={nameError} />
            <p className="au-hint">
              Shown to people you share collections with. You can change how you're shown in
              Settings.
            </p>
          </>
        )}
        {usePassword ? (
          <>
            <input
              type="email"
              name="username"
              autoComplete="username"
              defaultValue={flow.email}
              hidden
            />
            <label className="au-lbl" htmlFor="au-newpw">
              Choose a password
            </label>
            <input
              className="au-in"
              id="au-newpw"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              aria-describedby="au-newpw-hint"
              {...(passwordError ? { "aria-invalid": true } : {})}
            />
            {passwordError ? (
              <FieldError id="au-newpw-hint" message={passwordError} />
            ) : (
              <p className="au-hint" id="au-newpw-hint">
                At least 12 characters. A few words together is easiest to remember.
                {/* An invitation's set-up leaves it out, as the prototype does. */}
                {!flow.named && " You can add a passkey later in Settings."}
              </p>
            )}
            <button type="submit" className="btn primary au-wide">
              Create account
            </button>
          </>
        ) : null}
      </NativeForm>
      {!usePassword && (
        <>
          <PasskeyStep
            mode="set-up"
            label="Create a passkey"
            namesForm={flow.named ? undefined : "au-create"}
          />
          <a className="btn au-wide" href="/sign-up/create?password=1">
            Use a password instead
          </a>
          {passwordError && (
            <p className="au-err" role="alert">
              {passwordError}
            </p>
          )}
        </>
      )}
      {flow.named ? (
        <Consent />
      ) : (
        <p className="au-small au-rule">
          {draft?.start
            ? "Next: your collection is created. Your hub comes with it."
            : "Next: start your first collection. Your hub comes with it."}
        </p>
      )}
    </AuthCard>
  );
}
