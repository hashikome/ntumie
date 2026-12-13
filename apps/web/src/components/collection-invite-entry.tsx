"use client";

import { useEffect, useRef } from "react";
import { AppForm } from "./app-form";

// The collection invitation's link (`/c/invite#token=…`). The fragment never reaches HTTP logs; the
// token is posted, never fetched, and only the invited address's own session can accept it.
export function CollectionInviteEntry() {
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
      <p>
        Open the collection from your invitation email. Sign in, or make an account, with the
        address it was sent to.
      </p>
      <AppForm ref={form} action="/forms/collection-invite-open" method="post" hidden>
        <input ref={token} type="hidden" name="token" />
      </AppForm>
      <noscript>
        <p>JavaScript is off. Paste the full link from your invitation email to open it here.</p>
        <AppForm action="/forms/collection-invite-open" method="post" className="action-form">
          <label htmlFor="collection-invitation">Invitation link</label>
          <input
            id="collection-invitation"
            name="token"
            required
            autoComplete="off"
            maxLength={2048}
          />
          <button type="submit" className="button">
            Open the collection
          </button>
        </AppForm>
      </noscript>
    </>
  );
}
