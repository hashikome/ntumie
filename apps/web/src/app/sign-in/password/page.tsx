import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthCard, FieldError, SigningInAs } from "../../../components/auth-card";
import { NativeForm } from "../../../components/native-form";
import { DraftSummary } from "../../../components/start-steps";
import { readDraft } from "../../../lib/capture-server";
import { readFlow } from "../../../lib/form-server";
import { signInError } from "../../../lib/sign-in-errors";
import { draftId } from "../../../lib/validation";

export const metadata: Metadata = { title: "Enter your password" };
export const dynamic = "force-dynamic";

/** The password; a wrong one and an unknown address read the same. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, flow] = await Promise.all([searchParams, readFlow()]);
  if (!flow) redirect("/sign-in?error=flow-expired");
  const draft = draftId(flow.returnTo) ? await readDraft(draftId(flow.returnTo) ?? "") : null;
  const error = signInError(query)?.message ?? null;
  return (
    <AuthCard
      kind={draft?.start ? "start" : "signin"}
      back="/sign-in/how"
      step={draft?.start ? [3, 3] : undefined}
    >
      {draft?.start && <DraftSummary draft={draft} />}
      <h1 id="au-h">Enter your password</h1>
      <SigningInAs
        email={flow.email}
        change={flow.invited ? undefined : `/sign-in?returnTo=${encodeURIComponent(flow.returnTo)}`}
      />
      <NativeForm action="/forms/sign-in-password" className="au-form">
        <input
          type="email"
          name="username"
          autoComplete="username"
          defaultValue={flow.email}
          hidden
        />
        <label className="au-lbl" htmlFor="au-pw">
          Password
        </label>
        <input
          className="au-in"
          id="au-pw"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          {...(error ? { "aria-invalid": true, "aria-describedby": "au-pw-err" } : {})}
        />
        <FieldError id="au-pw-err" message={error} />
        <button type="submit" className="btn primary au-wide">
          {draft?.start ? "Sign in and create" : "Sign in"}
        </button>
      </NativeForm>
      <p className="au-small au-rule">
        <a href="/sign-in/reset">Forgot your password?</a> We'll email you a link to set a new one.
      </p>
    </AuthCard>
  );
}
