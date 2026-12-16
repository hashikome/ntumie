import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, Consent, EmailField, SignInHelp } from "../../components/auth-card";
import { NativeForm } from "../../components/native-form";
import { queryValue, safeReturn } from "../../lib/http";
import { readSession } from "../../lib/session";
import { signInError } from "../../lib/sign-in-errors";

export const metadata: Metadata = { title: "Create your account" };
export const dynamic = "force-dynamic";

/** Create an account, step one: the address, which then confirms itself with an emailed code. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const returnTo = safeReturn(queryValue(query.returnTo) ?? "/home");
  if (await readSession()) redirect(returnTo);
  return (
    <AuthCard kind="signup" back="/">
      <h1 id="au-h">Create your Ntumie account</h1>
      <p className="au-lead">Collections are free to make and share.</p>
      <NativeForm action="/forms/sign-up-email" className="au-form">
        <input type="hidden" name="returnTo" value={returnTo} />
        <EmailField error={signInError(query)?.message ?? null} />
        <button type="submit" className="btn primary au-wide">
          Continue
        </button>
      </NativeForm>
      <Consent />
      <p className="au-small">
        Already have an account?{" "}
        <a
          href={`/sign-in${queryValue(query.returnTo) ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
        >
          Sign in
        </a>
      </p>
      <SignInHelp />
    </AuthCard>
  );
}
