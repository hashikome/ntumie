import type { Metadata } from "next";
import { AuthCard, EmailField } from "../../../components/auth-card";
import { NativeForm } from "../../../components/native-form";
import { readFlow } from "../../../lib/form-server";
import { queryValue } from "../../../lib/http";
import { signInError } from "../../../lib/sign-in-errors";

export const metadata: Metadata = { title: "Reset your password" };
export const dynamic = "force-dynamic";

/** Reset a password: auth emails a link to the address, if it has an account. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, flow] = await Promise.all([searchParams, readFlow()]);
  if (queryValue(query.sent) === "1" && flow)
    return (
      <AuthCard kind="signin" back="/sign-in/reset">
        <h1 id="au-h">Check your email</h1>
        <p className="au-lead">
          If <b>{flow.email}</b> has an account, a link to set a new password is on its way.{" "}
          <a className="au-change" href="/sign-in/reset">
            Change
          </a>
        </p>
        <p className="au-small">It works for one hour.</p>
        <a className="btn au-wide" href="/sign-in">
          Back to sign in
        </a>
        <p className="au-small au-rule">No email? Check your spam folder.</p>
      </AuthCard>
    );
  return (
    <AuthCard kind="signin" back="/sign-in">
      <h1 id="au-h">Reset your password</h1>
      <p className="au-lead">We'll email a link to set a new password.</p>
      <NativeForm action="/forms/reset-request" className="au-form">
        <EmailField
          error={signInError(query)?.message ?? null}
          autoComplete="username"
          value={flow?.email}
        />
        <button type="submit" className="btn primary au-wide">
          Email me a link
        </button>
      </NativeForm>
      <p className="au-small au-rule">
        <a href="/sign-in">Back to sign in</a>
      </p>
    </AuthCard>
  );
}
