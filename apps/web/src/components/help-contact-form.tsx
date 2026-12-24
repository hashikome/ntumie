"use client";
import { type FormEvent, useState } from "react";
import { looksLikeEmail, maxSupportMessage } from "../lib/support";

type Field = "email" | "message";
const messages: Record<string, [Field, string]> = {
  "email-missing": ["email", "Enter your email, so we can reply."],
  "email-invalid": ["email", "Enter an email address like name@example.com."],
  message: ["message", "Write what you need help with."],
};

// The contact form posts as a plain form; with script, an empty or mistyped field says so beside
// it before anything is sent, the same words the server answers with.
export function HelpContactForm({
  signedIn,
  error,
  written,
}: {
  signedIn: boolean;
  error?: string;
  /** The message already written, when a page sends someone here about one thing. */
  written?: string;
}) {
  const [shown, setShown] = useState<[Field, string] | undefined>(
    error ? messages[error] : undefined,
  );
  const check = (event: FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const email = (form.elements.namedItem("email") as HTMLInputElement | null)?.value.trim();
    const message = (form.elements.namedItem("message") as HTMLTextAreaElement).value.trim();
    const found =
      !signedIn && !email
        ? messages["email-missing"]
        : !signedIn && !looksLikeEmail(email ?? "")
          ? messages["email-invalid"]
          : !message
            ? messages.message
            : undefined;
    setShown(found);
    if (!found) return;
    event.preventDefault();
    (form.elements.namedItem(found[0]) as HTMLElement).focus();
  };
  const invalid = (field: Field) => shown?.[0] === field;
  return (
    <form
      className="sp-form au-form"
      action="/forms/support-contact"
      method="post"
      noValidate
      onSubmit={check}
    >
      {!signedIn && (
        <>
          <label className="au-lbl" htmlFor="sp-email">
            Your email
          </label>
          <input
            className="au-in"
            id="sp-email"
            name="email"
            type="email"
            autoComplete="email"
            spellCheck={false}
            maxLength={254}
            aria-invalid={invalid("email") || undefined}
            aria-describedby={invalid("email") ? "sp-email-err" : "sp-email-hint"}
          />
          <p className="sp-hint" id="sp-email-hint">
            We'll reply here. If you have an account, use its address.
          </p>
          {invalid("email") && (
            <p className="set-err" id="sp-email-err" role="alert">
              {shown?.[1]}
            </p>
          )}
        </>
      )}
      <label className="au-lbl" htmlFor="sp-msg">
        How can we help?
      </label>
      <textarea
        className="au-in"
        id="sp-msg"
        name="message"
        defaultValue={written}
        rows={6}
        maxLength={maxSupportMessage}
        aria-invalid={invalid("message") || undefined}
        aria-describedby={invalid("message") ? "sp-msg-err" : "sp-msg-hint"}
      />
      <p className="sp-hint" id="sp-msg-hint">
        Say what you were doing and what you saw. We will never ask for your password or a code.
      </p>
      {invalid("message") && (
        <p className="set-err" id="sp-msg-err" role="alert">
          {shown?.[1]}
        </p>
      )}
      <p>
        <button className="btn primary" type="submit">
          Send
        </button>
      </p>
    </form>
  );
}
