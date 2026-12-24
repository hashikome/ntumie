"use client";
import { useEffect, useRef } from "react";
import { AppForm } from "./app-form";

/** A step with nothing left to ask (the authenticator's set-up, or an action already answered,
 * once Confirm it's you is done): its form posts as soon as it's shown, without a second click. */
export function AutoSubmit({
  action,
  fields = {},
}: {
  action: string;
  fields?: Record<string, string>;
}) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.requestSubmit(), []);
  return (
    <AppForm ref={form} action={action} method="post" hidden>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </AppForm>
  );
}
