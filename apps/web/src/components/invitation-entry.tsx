"use client";

import { useEffect, useRef } from "react";
import { AppForm } from "./app-form";
// Only a read-only preview is submitted automatically; email scanners/GETs
// never accept an invitation. The fragment never reaches HTTP access logs.
export function InvitationEntry() {
  const form = useRef<HTMLFormElement>(null),
    token = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value) || !form.current || !token.current) return;
    token.current.value = value;
    window.history.replaceState(null, "", window.location.pathname);
    form.current.requestSubmit();
  }, []);
  return (
    <>
      <p className="au-lead">
        One moment. If nothing happens, open the link in your invitation email again.
      </p>
      <AppForm ref={form} action="/forms/invitation-open" method="post" hidden>
        <input ref={token} type="hidden" name="token" />
      </AppForm>
    </>
  );
}
