"use client";

import { useEffect, useState } from "react";
import { AppForm } from "./app-form";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Send another code, after the wait auth sets, counting down in place (not the code's expiry). */
export function ResendCode({ retryAt }: { retryAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((retryAt - now) / 1000));
  if (left > 0) return <span className="au-mute">Send another code in {clock(left)}</span>;
  return (
    <AppForm action="/forms/sign-up-resend" method="post">
      <button className="linkish" type="submit">
        Send another code
      </button>
    </AppForm>
  );
}
