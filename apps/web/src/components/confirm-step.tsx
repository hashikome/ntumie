"use client";

import type { ConfirmAnswer, ConfirmWay } from "@ntumie/types";
import type { startAuthentication } from "@simplewebauthn/browser";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { failure, type Result, submitForm } from "../lib/http";
import { Icon } from "./icon";

type Options = Parameters<typeof startAuthentication>[0]["optionsJSON"];
type Started = ConfirmAnswer & { email: string };
/** The step drawn: one way to confirm, or the code emailed once the password was right. */
type Step = "passkey" | "totp" | "pw" | "pw-code";

/** The browser's passkey prompt was dismissed or timed out: nothing to say. */
export const cancelled = (error: unknown) =>
  error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError");

/** One step of a scripted flow: its data, or a thrown error carrying the answer's code. */
export async function post<T>(action: string, fields: Record<string, string> = {}) {
  const result = await submitForm<T>(`/forms/${action}`, new URLSearchParams(fields));
  if (!result.ok) throw Object.assign(new Error(result.code), { code: result.code });
  return result.data;
}

/** Confirm it's you with a passkey: start, the device's answer, then auth's answer. */
export async function confirmWithPasskey() {
  await post("confirm-start");
  const begun = await post<{ passkey: Options }>("confirm-passkey-options");
  // Loaded only for a passkey, so every page with a popup doesn't carry it.
  const webauthn = await import("@simplewebauthn/browser");
  const credential = await webauthn.startAuthentication({ optionsJSON: begun.passkey });
  return post<ConfirmAnswer>("confirm-passkey", { credential: JSON.stringify(credential) });
}

const words: Record<string, string> = {
  sign_in_wrong_code: "That code isn't right. Try again.",
  sign_in_expired: "That code has expired. Start again.",
  sign_in_too_many: "Too many tries. Wait a few minutes, then try again.",
  sign_in_flow_expired: "That took too long. Start again.",
  confirm_required: "That took too long. Start again.",
};
const sayFailure = (error: unknown, step: Step) => {
  if (cancelled(error)) return "";
  const code = (error as { code?: string }).code ?? "";
  if (code === "sign_in_not_recognised")
    return step === "passkey"
      ? "That passkey isn't one of yours. Try another."
      : "That password doesn't match. Try again.";
  return words[code] ?? "Something went wrong on our side. Try again.";
};

/**
 * Confirm it's you, as the second step of the popup that asked (prototype popup(): "Confirm it's
 * you"): the person's strongest way first, a passkey, else the authenticator's code, else the
 * password and then a code emailed once it's right; never the password for someone with an
 * authenticator. `onDone` says how it ended; Cancel and × close the popup.
 */
/** How a Confirm it's you ended: confirmed, closed, or the session ended meanwhile. */
type Outcome = "confirmed" | "closed" | "signed-out";

function ConfirmStep({ onDone }: { onDone: (outcome: Outcome) => void }) {
  const [started, setStarted] = useState<Started | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  const close = () => root.current?.closest<HTMLElement>("[popover]")?.hidePopover();
  const begin = useCallback(async () => {
    try {
      const answer = await post<Started>("confirm-start");
      const ways = (answer.ways ?? []) as ConfirmWay[];
      setStarted(answer);
      setStep(ways.includes("passkey") ? "passkey" : ways.includes("totp") ? "totp" : "pw");
    } catch (failed) {
      if ((failed as { code?: string }).code === "unauthorized") return onDone("signed-out");
      setError(sayFailure(failed, "pw"));
    }
  }, [onDone]);
  useEffect(() => {
    void begin();
  }, [begin]);
  // Each step takes focus as it's drawn: its field, else its button.
  useEffect(() => {
    if (!step) return;
    const form = root.current;
    (
      form?.querySelector<HTMLElement>("input:not([hidden])") ??
      form?.querySelector<HTMLElement>("[type=submit]")
    )?.focus();
  }, [step]);
  if (!started || !step)
    return (
      <form ref={root} className="act-form" onSubmit={(event) => event.preventDefault()}>
        <Head close={close} />
        <p className="share-error act-err" role="alert" hidden={!error}>
          {error}
        </p>
      </form>
    );
  const ways = started.ways ?? [];
  const authenticator = ways.includes("totp");
  const answered = (answer: ConfirmAnswer) => {
    if (answer.step === "confirmed") return onDone("confirmed");
    if (answer.step === "email-code") return setStep("pw-code");
    setError(words.confirm_required);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const code = String(data.get("code") ?? "").replace(/\s/g, "");
    if ((step === "totp" || step === "pw-code") && !/^\d{6}$/.test(code))
      return setError("Enter the six-digit code.");
    const password = String(data.get("password") ?? "");
    if (step === "pw" && !password) return setError("Enter your password.");
    setError("");
    setBusy(true);
    try {
      if (step === "passkey") answered(await confirmWithPasskey());
      else if (step === "pw-code") answered(await post<ConfirmAnswer>("confirm-code", { code }));
      else {
        await post("confirm-start");
        answered(
          step === "totp"
            ? await post<ConfirmAnswer>("confirm-totp", { code })
            : await post<ConfirmAnswer>("confirm-password", { password }),
        );
      }
    } catch (failed) {
      if ((failed as { code?: string }).code === "unauthorized") return onDone("signed-out");
      const code = (failed as { code?: string }).code;
      // The emailed code's flow ran out: back to the password, which sends another.
      if (step === "pw-code" && (code === "sign_in_flow_expired" || code === "confirm_required"))
        setStep("pw");
      setError(sayFailure(failed, step));
    } finally {
      setBusy(false);
    }
  };
  const alt = (to: Step, label: string) => (
    <button
      className="linkish"
      type="button"
      onClick={() => {
        setError("");
        setStep(to);
      }}
    >
      {label}
    </button>
  );
  const alts = [
    ways.includes("passkey") && step !== "passkey" && step !== "pw-code"
      ? alt("passkey", "Use your passkey instead")
      : null,
    authenticator && step !== "totp" ? alt("totp", "Use your authenticator app instead") : null,
    !authenticator && step === "passkey" ? alt("pw", "Use my password instead") : null,
  ].filter(Boolean);
  const why = "You signed in a while ago.";
  return (
    <form ref={root} className="act-form" onSubmit={submit} noValidate>
      <Head close={close} />
      {step === "passkey" && <p className="act-t">{why} Use your passkey to carry on.</p>}
      {step === "totp" && (
        <>
          <p className="act-t">{why} Enter the code your authenticator app shows.</p>
          <CodeField label="Code from your authenticator app" />
        </>
      )}
      {step === "pw" && (
        <>
          <p className="act-t">{why} Enter your password. We'll then email you a code.</p>
          <input
            type="email"
            name="username"
            autoComplete="username"
            value={started.email}
            hidden
            readOnly
          />
          <label className="act-field">
            <span>Password</span>
            <input name="password" type="password" autoComplete="current-password" />
          </label>
        </>
      )}
      {step === "pw-code" && (
        <>
          <p className="act-t">
            Enter the code we've just emailed to {started.email}. It works for 10 minutes.
          </p>
          <CodeField label="Code" />
        </>
      )}
      {alts.length > 0 && (
        <p className="act-alts">
          {alts.map((a, i) => (
            <span key={String(i)}>
              {i > 0 && " · "}
              {a}
            </span>
          ))}
        </p>
      )}
      <p className="share-error act-err" role="alert" hidden={!error}>
        {error}
      </p>
      <div className="share-foot act-foot">
        <span />
        <span className="foot-end">
          <button className="btn quiet" type="button" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" type="submit" disabled={busy}>
            {step === "passkey" ? (
              <>
                <Icon name="lock" />
                Use passkey
              </>
            ) : step === "pw" ? (
              "Continue"
            ) : (
              "Confirm"
            )}
          </button>
        </span>
      </div>
    </form>
  );
}

function Head({ close }: { close: () => void }) {
  return (
    <div className="share-head act-head">
      <h2 className="act-q">Confirm it's you</h2>
      <button className="btn quiet icon" type="button" onClick={close} aria-label="Close">
        <Icon name="x" />
      </button>
    </div>
  );
}

function CodeField({ label }: { label: string }) {
  return (
    <label className="act-field">
      <span>{label}</span>
      <input
        name="code"
        inputMode="numeric"
        maxLength={6}
        autoComplete="one-time-code"
        spellCheck={false}
      />
    </label>
  );
}

/**
 * Sends an action that may ask Confirm it's you first. `confirmed(attempt)` sends it; refused with
 * `confirm_required`, `step` (drawn by the popup in place of its own contents while `asking`)
 * confirms, and the same action is sent once more. `cancel()` when the popup closes.
 */
export function useConfirm() {
  const resolver = useRef<((outcome: Outcome) => void) | null>(null);
  const [asking, setAsking] = useState(false);
  const done = useCallback((outcome: Outcome) => {
    resolver.current?.(outcome);
    resolver.current = null;
    setAsking(false);
  }, []);
  const confirmed = useCallback(async <T,>(attempt: () => Promise<Result<T>>) => {
    const first = await attempt();
    if (first.ok || first.code !== "confirm_required") return first;
    const outcome = await new Promise<Outcome>((resolve) => {
      resolver.current = resolve;
      setAsking(true);
    });
    if (outcome === "confirmed") return attempt();
    return outcome === "signed-out"
      ? failure("unauthorized", 401)
      : failure("confirm_cancelled", 403);
  }, []);
  const cancel = useCallback(() => done("closed"), [done]);
  return { confirmed, asking, cancel, step: asking ? <ConfirmStep onDone={done} /> : null };
}
export type Confirmed = ReturnType<typeof useConfirm>["confirmed"];

/**
 * Confirm it's you on its own (prototype popup with codeOnly), for an action without a popup of its
 * own, such as a role chosen from a menu: it opens while `confirm` asks, and closes once it's done.
 */
export function ConfirmOnly({
  id,
  confirm,
}: {
  id: string;
  confirm: ReturnType<typeof useConfirm>;
}) {
  const popover = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = popover.current;
    if (!element) return;
    if (confirm.asking) element.showPopover();
    else if (element.matches(":popover-open")) element.hidePopover();
  }, [confirm.asking]);
  return (
    <div
      ref={popover}
      id={id}
      className="share-pop access-pop"
      popover="auto"
      role="dialog"
      aria-label="Confirm it's you"
      onToggle={(event) => {
        if ((event.nativeEvent as ToggleEvent).newState === "closed") confirm.cancel();
      }}
    >
      {confirm.step}
    </div>
  );
}

/** A popup's name: its own heading's, or "Confirm it's you" while that step shows. */
export const popupName = (asking: boolean, labelledBy: string) =>
  asking ? { "aria-label": "Confirm it's you" } : { "aria-labelledby": labelledBy };
