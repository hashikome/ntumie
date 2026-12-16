"use client";

import type { SignInAnswer } from "@ntumie/types";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useEffect, useRef, useState } from "react";
import { type PasskeyPath, submitPasskey } from "../lib/http";
import { AppForm } from "./app-form";
import { Icon } from "./icon";

const cancelled = (error: unknown) =>
  error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError");

async function call(path: PasskeyPath, body: unknown = {}) {
  // The API answers in its envelope, `{ data }`.
  const result = await submitPasskey<{ data: SignInAnswer }>(path, body);
  if (!result.ok) throw Object.assign(new Error(result.code), { code: result.code });
  return result.data.data;
}

/** "Chrome on macOS", from the browser's own description of itself: a new passkey's name. */
export function deviceName() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const system = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad/.test(ua)
      ? "iOS"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "this device";
  return `${browser} on ${system}`;
}

/**
 * Sign in with a passkey, or create one for a new account: the browser asks the API for auth's
 * options, the device answers, and the API signs the person in; then the page's form finishes the
 * sign-in on the web (a first link saved, an interrupted action run).
 */
export function PasskeyStep({
  mode,
  label,
  namesForm,
}: {
  mode: "sign-in" | "set-up";
  label: string;
  /** Set-up only: the form whose first and last name go with the new passkey. */
  namesForm?: string;
}) {
  const [supported, setSupported] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const finish = useRef<HTMLFormElement>(null);
  useEffect(() => setSupported(typeof window.PublicKeyCredential === "function"), []);
  async function run() {
    setError("");
    setBusy(true);
    try {
      if (mode === "sign-in") {
        const begun = await call("/passkey/options");
        const credential = await startAuthentication({
          optionsJSON: begun.passkey as unknown as Parameters<
            typeof startAuthentication
          >[0]["optionsJSON"],
        });
        await call("/passkey", { credential });
      } else {
        // Without both names, the names form shows its own errors instead. Without a names form
        // (after an invitation's card), the names are already given.
        const form = namesForm
          ? (document.getElementById(namesForm) as HTMLFormElement | null)
          : null;
        const fields = form ? new FormData(form) : null;
        const givenName = String(fields?.get("givenName") ?? "").trim();
        const familyName = String(fields?.get("familyName") ?? "").trim();
        if (namesForm && (!givenName || !familyName)) {
          form?.requestSubmit();
          return;
        }
        const begun = await call(
          "/setup/passkey/options",
          namesForm ? { givenName, familyName } : {},
        );
        const credential = await startRegistration({
          optionsJSON: begun.passkey as unknown as Parameters<
            typeof startRegistration
          >[0]["optionsJSON"],
        });
        await call("/setup/passkey", { credential, name: deviceName() });
      }
      finish.current?.requestSubmit();
    } catch (failure) {
      const code = (failure as { code?: string }).code;
      setError(
        cancelled(failure)
          ? ""
          : code === "sign_in_not_recognised"
            ? "No passkey for this email on this device. Use your password instead."
            : code === "sign_in_flow_expired"
              ? "That took too long. Start again."
              : "We couldn't use a passkey just now. Try again, or use a password.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="btn primary au-wide"
        type="button"
        disabled={!supported || busy}
        onClick={run}
      >
        <Icon name="lock" />
        {label}
      </button>
      {!supported && (
        <p className="au-err" role="alert">
          This browser can't use passkeys. Use a password instead.
        </p>
      )}
      {error && (
        <p className="au-err" role="alert">
          {error}
        </p>
      )}
      <AppForm ref={finish} action="/forms/sign-in-finish" method="post" hidden>
        <span />
      </AppForm>
    </>
  );
}
