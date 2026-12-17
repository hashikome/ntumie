"use client";
import type { OperationAction } from "@ntumie/types";
import { maxReasonLength } from "@ntumie/types";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { navigateInApp } from "../lib/navigation";
import { ConfirmPopup, sayInPopup } from "./confirm-popup";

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
 * needs (`choice`, such as Hand over's new owner) and a required reason kept in the Audit log. A plain form to /forms/operation, so it works without a script; with one it
 * answers in place. A write that needs a recent sign-in goes as the plain form, so the person
 * confirms it's them and the action continues.
 */
export function OperationPopup({
  action,
  targetId,
  version,
  href,
  notice,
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
  /** Where the action returns, with `notice`. */
  href: string;
  notice: string;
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
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    if (!enhanced) return;
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const reason = data.get("reason");
    if (typeof reason !== "string" || !reason.trim())
      return sayInPopup(form, "Write the reason: it's kept with the action in the Audit log.");
    const to = data.get("toUserId");
    const result = await submitForm<unknown>(
      "/forms/operation",
      new URLSearchParams({
        ...fields,
        reason,
        ...(typeof to === "string" ? { toUserId: to } : {}),
      }),
    );
    if (result.ok)
      return navigateInApp(`${href}${href.includes("?") ? "&" : "?"}notice=${notice}`, true);
    if (result.code === "recent_auth_required" || result.status === 401) return form.submit();
    sayInPopup(form, failure(result.code));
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
