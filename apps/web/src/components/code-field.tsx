"use client";
import { useEffect, useRef, useState } from "react";
import { FieldError } from "./auth-card";

/**
 * A six-digit code's field on a sign-in card (an emailed code, the authenticator's): sent short,
 * it says "Enter all six digits." under itself and nothing is sent (prototype auth.js).
 */
export function CodeField({ label, error }: { label: string; error: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [short, setShort] = useState(false);
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    form.noValidate = true;
    // On the form itself, so it runs before the form's own (React's) submit handler.
    const check = (event: SubmitEvent) => {
      const tooShort = (input.current?.value ?? "").replace(/\s/g, "").length < 6;
      setShort(tooShort);
      if (!tooShort) return;
      event.preventDefault();
      input.current?.focus();
    };
    form.addEventListener("submit", check);
    return () => form.removeEventListener("submit", check);
  }, []);
  const shown = short ? "Enter all six digits." : error;
  return (
    <>
      <label className="au-lbl" htmlFor="au-code">
        {label}
      </label>
      <input
        ref={input}
        className="au-in au-code-in"
        id="au-code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        spellCheck={false}
        // Native checks only without a script; with one, the form shows its own message.
        required
        onInput={() => setShort(false)}
        {...(shown ? { "aria-invalid": true, "aria-describedby": "au-code-err" } : {})}
      />
      <FieldError id="au-code-err" message={shown} />
    </>
  );
}
