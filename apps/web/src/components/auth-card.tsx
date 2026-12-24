import type { ReactNode } from "react";
import { Icon } from "./icon";

/**
 * Signing in, creating an account and Start a collection signed out (prototype auth.js): one card
 * centred in the page, no site header, the wordmark large and faint at the foot. Its top line is
 * the way back (a later step to the one before, the first to where the person came from) and,
 * through Start, "Step n of m".
 */
export function AuthCard({
  kind,
  back,
  step,
  children,
}: {
  kind: "signin" | "signup" | "start";
  back: string;
  step?: [number, number];
  children: ReactNode;
}) {
  return (
    <div className={`au au-${kind}`}>
      <div className="au-col">
        <div className="au-top">
          <a className="btn quiet icon au-back" href={back} aria-label="Back" title="Back">
            <Icon name="back" />
          </a>
          {step && (
            <p className="au-stepof">
              Step {step[0]} of {step[1]}
            </p>
          )}
        </div>
        {children}
      </div>
      <div className="au-mark" aria-hidden="true">
        ntumie.
      </div>
    </div>
  );
}

/** The consent line under a first step. */
export function Consent() {
  return (
    <p className="au-small">
      By continuing, you agree to the <a href="/terms">Terms</a> and confirm you have read the{" "}
      <a href="/privacy">Privacy notice</a>.
    </p>
  );
}

/** Help behind a rule: reset a password, or what to do without a passkey or authenticator. */
export function SignInHelp() {
  return (
    <details className="au-help">
      <summary>Need help signing in?</summary>
      <p>
        Forgot your password? <a href="/sign-in/reset">Reset it</a>. Lost your passkey or
        authenticator? <a href="/help/recovery">See what to do</a>, or{" "}
        <a href="/help/contact">contact support</a>.
      </p>
    </details>
  );
}

/** "Signing in as …" with its Change link, under a later step's heading. */
export function SigningInAs({
  email,
  change,
  verb = "Signing in as",
}: {
  email: string;
  /** Where Change goes; none for an invitation's fixed address. */
  change?: string;
  verb?: string;
}) {
  return (
    <p className="au-lead">
      {verb} <b>{email}</b>.
      {change && (
        <>
          {" "}
          <a className="au-change" href={change}>
            Change
          </a>
        </>
      )}
    </p>
  );
}

/** A field's error under it, tied to the field by `id`. */
export function FieldError({ id, message }: { id: string; message: string | null }) {
  return message ? (
    <p className="au-err" id={id} role="alert">
      {message}
    </p>
  ) : null;
}

/** The email field of a first step, with its error. */
export function EmailField({
  error,
  autoComplete = "email",
  value,
}: {
  error: string | null;
  autoComplete?: string;
  value?: string;
}) {
  return (
    <>
      <label className="au-lbl" htmlFor="au-email">
        Email
      </label>
      <input
        className="au-in"
        id="au-email"
        name="email"
        type="email"
        autoComplete={autoComplete}
        maxLength={254}
        required
        defaultValue={value}
        {...(error ? { "aria-invalid": true, "aria-describedby": "au-email-err" } : {})}
      />
      <FieldError id="au-email-err" message={error} />
    </>
  );
}
