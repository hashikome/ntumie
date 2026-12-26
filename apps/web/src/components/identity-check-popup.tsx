"use client";
import type { IdentityCheckResult, IdentityCheckState, OperatorAccount } from "@ntumie/types";
import {
  identityChecksADay,
  identityChecksAWeek,
  identityMatchesNeeded,
  maxReasonLength,
} from "@ntumie/types";
import { type FormEvent, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { navigateInApp } from "../lib/navigation";
import { BlockedPopup, ConfirmPopup, sayInPopup } from "./confirm-popup";
import type { Confirmed } from "./confirm-step";

const failures: Partial<Record<string, string>> = {
  forbidden: "Only the admin can check someone's answers.",
  too_many_requests: "No checks left for this account: try again later.",
  not_found: "That changed since you opened it. Reload the page.",
};

/** The last check, as Verify identity's popup says it (prototype service.js lastCheck). */
function lastCheck(identity: IdentityCheckState) {
  const { last, left, weekly } = identity;
  if (!last) return "";
  const enough =
    last.matched >= identityMatchesNeeded
      ? ", enough to reset their sign-in in auth's console"
      : ", not enough";
  const when = weekly ? "this week" : "today";
  const remaining = left
    ? `${left} check${left === 1 ? "" : "s"} left ${when}.`
    : `No checks left ${when}.`;
  return `Last check: ${last.matched} of 3 matched${enough}. ${remaining}`;
}

/**
 * Verify identity: support types the three answers someone wrote from the account's address, and
 * sees only how many matched (the API's count; never the account's records or which was wrong).
 * Three checks an account a day and five a week; with none left it says so, as a blocked action does. A plain form to
 * /forms/identity without a script; with one it answers in place.
 */
export function IdentityCheckPopup({
  account,
  identity,
  href,
}: {
  account: Pick<OperatorAccount, "id" | "username" | "state">;
  identity: IdentityCheckState;
  href: string;
}) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const id = `op-identity-${account.id}`;
  const last = lastCheck(identity);
  if (!identity.left)
    return (
      <BlockedPopup
        id={id}
        opener="Verify identity"
        openerClass="btn sm"
        question={`No checks left ${identity.weekly ? "this week" : "today"}`}
        text={`${last} Each account has ${identityChecksADay} checks a day and ${identityChecksAWeek} a week: try again ${identity.weekly ? "next week" : "tomorrow"}.`}
      />
    );
  const fields = { targetId: account.id, returnTo: href };
  const submit = async (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => {
    if (!enhanced) return;
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    if (!value("privateCollection") && !value("sharedWith") && !value("link"))
      return sayInPopup(form, "Type at least one answer.");
    if (!value("reason"))
      return sayInPopup(form, "Write the reason: it's kept with the check in the Audit log.");
    const body = new URLSearchParams({
      ...fields,
      privateCollection: value("privateCollection"),
      sharedWith: value("sharedWith"),
      link: value("link"),
      reason: value("reason"),
    });
    const result = await confirmed(() => submitForm<IdentityCheckResult>("/forms/identity", body));
    if (result.ok)
      return navigateInApp(
        `${href}${href.includes("?") ? "&" : "?"}notice=identity-${result.data.matched}`,
        true,
      );
    // Signed out meanwhile: sign in again, back to this page.
    if (result.status === 401)
      return navigateInApp(
        `/sign-in?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`,
      );
    if (result.code === "confirm_cancelled") return;
    sayInPopup(form, failures[result.code ?? ""] ?? "That didn't work. Try again in a moment.");
  };
  return (
    <ConfirmPopup
      id={id}
      opener="Verify identity"
      openerClass="btn sm"
      action="/forms/identity"
      question={`Is this ${account.username}?`}
      text={
        <>
          Type what they wrote to support, from this account's address. You'll see only how many
          matched, never the account's records. Two must match, and one of them must be the
          collection's title.
          {account.state === "suspended" && (
            <>
              <br />
              <br />
              Suspended people can't sign in to leave: if they asked to delete their account, check
              it's them here, then the admin deactivates it.
            </>
          )}
          {last && (
            <>
              <br />
              <br />
              {last}
            </>
          )}
        </>
      }
      verb="Check the answers"
      fields={fields}
      focus="input[name=privateCollection]"
      onSubmit={submit}
    >
      <label className="act-field">
        <span>The title of one of their private collections</span>
        <input name="privateCollection" autoComplete="off" maxLength={200} />
      </label>
      <label className="act-field">
        <span>An email address they shared a collection with or invited</span>
        <input name="sharedWith" type="email" autoComplete="off" maxLength={254} />
      </label>
      <label className="act-field">
        <span>
          A link they saved in the last 30 days <small>(the site is enough)</small>
        </span>
        <input name="link" autoComplete="off" maxLength={2048} />
      </label>
      <label className="act-field">
        <span>
          Reason <small>(kept in the Audit log)</small>
        </span>
        <textarea name="reason" rows={3} required maxLength={maxReasonLength} />
      </label>
    </ConfirmPopup>
  );
}
