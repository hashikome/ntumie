"use client";
import type { OperationAction } from "@ntumie/types";
import { maxReasonLength } from "@ntumie/types";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { navigateInApp } from "../lib/navigation";
import { ConfirmPopup, closePopup, sayInPopup } from "./confirm-popup";
import type { Confirmed } from "./confirm-step";
import { flashSay } from "./flash-toast";

const failures: Partial<Record<string, string>> = {
  forbidden: "Only someone above them on the team can do that.",
  bad_request: "Choose who it goes to.",
  hand_over_required: "They first hand over or delete the hubs they own.",
  conflict: "That changed since you opened it. Reload the page.",
  not_found: "That changed since you opened it. Reload the page.",
  version_conflict: "That changed since you opened it. Reload the page.",
};
const failure = (code = "") => failures[code] ?? "That didn't work. Try again in a moment.";

/**
 * One of the team's actions (an account's, a hub's or a hold's): it asks first, with any choice it
 * needs (`choice`, such as Hand over's new owner) and a required reason kept in the Audit log, and
 * Confirm it's you first when the sign-in is older than 10 minutes; it answers in place.
 */
export function OperationPopup({
  action,
  targetId,
  version,
  href,
  done,
  opener,
  openerClass,
  question,
  text,
  danger = false,
  choice,
}: {
  action: OperationAction;
  targetId: string;
  version: number;
  /** Where the action returns. */
  href: string;
  /** Said to screen readers when it's done, naming who or what (and whom `choice` chose). */
  done: string | ((toUserId: string) => string);
  opener: string;
  openerClass: string;
  question: string;
  text: ReactNode;
  danger?: boolean;
  /** Fields asked before the reason; a `toUserId` among them goes with the command. */
  choice?: ReactNode;
}) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const fields = { action, targetId, version: String(version), returnTo: href };
  const submit = async (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => {
    if (!enhanced) return;
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const reason = data.get("reason");
    if (typeof reason !== "string" || !reason.trim())
      return sayInPopup(form, "Write the reason: it's kept with the action in the Audit log.");
    const to = data.get("toUserId");
    // One operation ID for the action and its one resend after Confirm it's you.
    const body = new URLSearchParams({
      ...fields,
      reason,
      operationId: crypto.randomUUID(),
      ...(typeof to === "string" ? { toUserId: to } : {}),
    });
    const result = await confirmed(() => submitForm<unknown>("/forms/operation", body));
    if (result.ok) {
      flashSay(typeof done === "string" ? done : done(typeof to === "string" ? to : ""));
      closePopup(form);
      return navigateInApp(href, true);
    }
    // Signed out meanwhile: sign in again, back to this page.
    if (result.status === 401)
      return navigateInApp(
        `/sign-in?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`,
      );
    if (result.code !== "confirm_cancelled") sayInPopup(form, failure(result.code));
  };
  return (
    <ConfirmPopup
      id={`op-${action.replace(".", "-")}-${targetId}`}
      opener={opener}
      openerClass={openerClass}
      action="/forms/operation"
      question={question}
      text={text}
      verb={opener}
      danger={danger}
      fields={fields}
      focus="textarea[name=reason]"
      onSubmit={submit}
    >
      {choice}
      <label className="act-field">
        <span>
          Reason <small>(kept in the Audit log)</small>
        </span>
        <textarea name="reason" rows={3} required maxLength={maxReasonLength} />
      </label>
    </ConfirmPopup>
  );
}
