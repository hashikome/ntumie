"use client";
import { type FormEvent, useState } from "react";
import { submitForm } from "../lib/http";
import { navigateInApp } from "../lib/navigation";

/**
 * Show it again or Restore it, on the hub's own page or Your home, for its owner: sent at once, then
 * the page again with what was done.
 */
export function HubStateButton({
  hubId,
  op,
  label,
  page,
}: {
  hubId: string;
  op: "show" | "restore";
  label: string;
  /** Where the answer is shown: the hub's page or Your home. */
  page: string;
}) {
  const [failed, setFailed] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailed(false);
    const result = await submitForm("/forms/hub-state", new URLSearchParams({ hubId, op }));
    if (result.ok)
      return navigateInApp(`${page}?notice=${op === "show" ? "hub-shown" : "hub-restored"}`, true);
    if (result.status === 401)
      return navigateInApp(`/sign-in?returnTo=${encodeURIComponent(page)}`);
    setFailed(true);
  };
  return (
    <form action="/forms/hub-state" method="post" className="inline-form" onSubmit={submit}>
      <button className="linkish" type="submit">
        {label}
      </button>
      {failed && <span role="alert"> That didn't work. Try again in a moment.</span>}
    </form>
  );
}
