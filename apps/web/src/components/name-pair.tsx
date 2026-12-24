"use client";
import { useEffect, useRef, useState } from "react";
import { FieldError } from "./auth-card";

type Missing = { givenName?: string; familyName?: string };

/**
 * First and last name, required wherever an account is made (prototype auth.js namePair): when
 * its form is sent with one empty, each empty name says so under itself, the first is focused, and
 * nothing is sent; what was typed stays.
 */
export function NamePair() {
  const pair = useRef<HTMLDivElement>(null);
  const [missing, setMissing] = useState<Missing>({});
  useEffect(() => {
    const form = pair.current?.closest("form");
    if (!form) return;
    form.noValidate = true;
    // On the form itself, so it runs before the form's own (React's) submit handler.
    const check = (event: SubmitEvent) => {
      const fields = new FormData(form);
      const errors: Missing = {
        ...(String(fields.get("givenName") ?? "").trim()
          ? {}
          : { givenName: "Enter your first name." }),
        ...(String(fields.get("familyName") ?? "").trim()
          ? {}
          : { familyName: "Enter your last name." }),
      };
      setMissing(errors);
      const first = errors.givenName ? "au-given" : errors.familyName ? "au-family" : null;
      if (!first) return;
      event.preventDefault();
      document.getElementById(first)?.focus();
    };
    form.addEventListener("submit", check);
    return () => form.removeEventListener("submit", check);
  }, []);
  const nameIn = (key: keyof Missing, id: string, label: string, autoComplete: string) => (
    <div>
      <label className="au-lbl" htmlFor={id}>
        {label}
      </label>
      <input
        className="au-in"
        id={id}
        name={key}
        autoComplete={autoComplete}
        maxLength={200}
        // Native checks only without a script; with one, the form shows its own messages.
        required
        {...(missing[key] ? { "aria-invalid": true, "aria-describedby": `${id}-err` } : {})}
      />
      <FieldError id={`${id}-err`} message={missing[key] ?? null} />
    </div>
  );
  return (
    <div className="acct-pair" ref={pair}>
      {nameIn("givenName", "au-given", "First name", "given-name")}
      {nameIn("familyName", "au-family", "Last name", "family-name")}
    </div>
  );
}
