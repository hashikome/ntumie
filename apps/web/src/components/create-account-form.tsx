"use client";
import { useState } from "react";
import { AppForm } from "./app-form";
import { FieldError } from "./auth-card";
import { NamePair } from "./name-pair";
import { PasskeyStep } from "./passkey-step";

// Create your account's fields (prototype auth.js namePair): both names, each with its own error,
// then a passkey or, switched in place so the names stay, a password.
export function CreateAccountForm({
  email,
  named,
  passwordError,
  startWithPassword,
}: {
  email: string;
  /** After an invitation's card, which took both names: only how it signs in. */
  named: boolean;
  passwordError: string | null;
  startWithPassword: boolean;
}) {
  const [usePassword, setUsePassword] = useState(startWithPassword);
  return (
    <>
      <AppForm
        action="/forms/sign-up-password"
        method="post"
        className="action-form au-form"
        id="au-create"
      >
        {!named && (
          <>
            <NamePair />
            <p className="au-hint">
              Shown to people you share collections with. You can change how you're shown in
              Settings.
            </p>
          </>
        )}
        {usePassword && (
          <>
            <input
              type="email"
              name="username"
              autoComplete="username"
              defaultValue={email}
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
                {!named && " You can add a passkey later in Settings."}
              </p>
            )}
            <button type="submit" className="btn primary au-wide">
              Create account
            </button>
          </>
        )}
      </AppForm>
      {!usePassword && (
        <>
          <PasskeyStep
            mode="set-up"
            label="Create a passkey"
            namesForm={named ? undefined : "au-create"}
          />
          {/* Switched in place, so the names typed stay; the address is the plain-form path's. */}
          <a
            className="btn au-wide"
            href="/sign-up/create?password=1"
            onClick={(event) => {
              event.preventDefault();
              setUsePassword(true);
              setTimeout(() => document.getElementById("au-newpw")?.focus());
            }}
          >
            Use a password instead
          </a>
          {passwordError && (
            <p className="au-err" role="alert">
              {passwordError}
            </p>
          )}
        </>
      )}
    </>
  );
}
