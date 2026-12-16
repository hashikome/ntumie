"use client";

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { Icon } from "./icon";
import { deviceName } from "./passkey-step";

type Options = Parameters<typeof startAuthentication>[0]["optionsJSON"];
const cancelled = (error: unknown) =>
  error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError");

async function step<T>(action: string, fields: Record<string, string> = {}) {
  const result = await submitForm<T>(`/forms/${action}`, new URLSearchParams(fields));
  if (!result.ok) throw Object.assign(new Error(result.code), { code: result.code });
  return result.data;
}

/** Confirm it's you with a passkey: start, the device's answer, then auth's `confirmed`. */
async function confirmWithPasskey() {
  await step("settings-confirm-start");
  const begun = await step<{ passkey: Options }>("settings-confirm-passkey-options");
  const credential = await startAuthentication({ optionsJSON: begun.passkey });
  await step("settings-confirm-passkey", { credential: JSON.stringify(credential) });
}

const sayFailure = (failure: unknown, fallback: string) => {
  const code = (failure as { code?: string }).code;
  if (cancelled(failure)) return "";
  if (code === "confirm_required" || code === "sign_in_flow_expired")
    return "That took too long. Close this and start again.";
  if (code === "sign_in_not_recognised") return "That passkey isn't one of yours. Try another.";
  if (code === "sign_in_too_many_passkeys")
    return "You have ten passkeys, the most an account can have.";
  return fallback;
};

/**
 * One passkey step of Sign-in and security, each a button the device answers: Confirm it's you with
 * a passkey, add a passkey, try the new one, or turn the authenticator off (a passkey confirms it).
 * Done, the page moves to `next`.
 */
export function PasskeyButton({
  kind,
  label,
  next,
  className = "btn sm primary",
}: {
  kind: "confirm" | "add" | "try" | "totp-off";
  label: string;
  next: string;
  className?: string;
}) {
  const [supported, setSupported] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => setSupported(typeof window.PublicKeyCredential === "function"), []);
  async function run() {
    setError("");
    setBusy(true);
    try {
      let to = next;
      if (kind === "confirm" || kind === "try") await confirmWithPasskey();
      if (kind === "totp-off") {
        await confirmWithPasskey();
        await step("settings-authenticator-off");
      }
      if (kind === "add") {
        const begun = await step<{
          passkey: Parameters<typeof startRegistration>[0]["optionsJSON"];
        }>("settings-passkey-options");
        const credential = await startRegistration({ optionsJSON: begun.passkey });
        const name = deviceName();
        await step("settings-passkey-add", { credential: JSON.stringify(credential), name });
        to = `${next}&${new URLSearchParams({ name })}`;
      }
      window.location.assign(to);
    } catch (failure) {
      // Signed out meanwhile: sign in again, back to this page.
      if ((failure as { code?: string }).code === "unauthorized")
        return window.location.assign(
          `/sign-in?returnTo=${encodeURIComponent(window.location.pathname)}`,
        );
      setError(sayFailure(failure, "We couldn't use a passkey just now. Try again."));
      setBusy(false);
    }
  }
  return (
    <>
      <button className={className} type="button" disabled={!supported || busy} onClick={run}>
        {kind !== "add" && <Icon name="lock" />}
        {label}
      </button>
      {!supported && (
        <p className="set-err" role="alert">
          This browser can't use passkeys.
        </p>
      )}
      {error && (
        <p className="set-err" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
