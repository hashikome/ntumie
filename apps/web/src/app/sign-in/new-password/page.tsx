import type { Metadata } from "next";
import { AuthCard, FieldError } from "../../../components/auth-card";
import { NativeForm } from "../../../components/native-form";
import { queryValue } from "../../../lib/http";
import { serverSend } from "../../../lib/server-transport";
import { signInError } from "../../../lib/sign-in-errors";

export const metadata: Metadata = { title: "Choose a new password" };
export const dynamic = "force-dynamic";

/** From the reset email's link: the address it is for, and its new password. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const token = queryValue(query.token) ?? "";
  const checked = token
    ? await serverSend<{ email: string }>(
        "/api/v1/auth/reset/check",
        { token },
        {
          headers: new Headers({ Accept: "application/json", "Content-Type": "application/json" }),
        },
      )
    : null;
  if (!checked?.ok)
    return (
      <AuthCard kind="signin" back="/sign-in">
        <h1 id="au-h">This link no longer works</h1>
        <p className="au-lead">
          A reset link works once, for one hour. Ask for another and use the newest email.
        </p>
        <a className="btn primary au-wide" href="/sign-in/reset">
          Email me a new link
        </a>
      </AuthCard>
    );
  const error = signInError(query)?.message ?? null;
  return (
    <AuthCard kind="signin" back="/sign-in">
      <h1 id="au-h">Choose a new password</h1>
      <p className="au-lead">
        For <b>{checked.data.email}</b>.
      </p>
      <NativeForm action="/forms/reset-complete" className="au-form">
        <input type="hidden" name="token" value={token} />
        <input
          type="email"
          name="username"
          autoComplete="username"
          defaultValue={checked.data.email}
          hidden
        />
        <label className="au-lbl" htmlFor="au-newpw">
          New password
        </label>
        <input
          className="au-in"
          id="au-newpw"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          aria-describedby="au-newpw-hint"
          {...(error ? { "aria-invalid": true } : {})}
        />
        {error ? (
          <FieldError id="au-newpw-hint" message={error} />
        ) : (
          <p className="au-hint" id="au-newpw-hint">
            At least 12 characters. A few words together is easiest to remember.
          </p>
        )}
        <button type="submit" className="btn primary au-wide">
          Save and sign in
        </button>
      </NativeForm>
      <p className="au-small au-rule">We'll email you to say your password was changed.</p>
    </AuthCard>
  );
}
