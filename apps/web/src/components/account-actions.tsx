"use client";
import type { AccountOperationAction, OperatorAccount } from "@ntumie/types";
import { maxReasonLength } from "@ntumie/types";
import { type FormEvent, useEffect, useState } from "react";
import { submitForm } from "../lib/http";
import { navigateInApp } from "../lib/navigation";
import { BlockedPopup, ConfirmPopup, sayInPopup } from "./confirm-popup";

const failures: Partial<Record<string, string>> = {
  forbidden: "Only someone above them on the team can do that.",
  hand_over_required: "They first hand over or delete the hubs they own.",
  conflict: "That changed since you opened the account. Reload the page.",
  not_found: "That changed since you opened the account. Reload the page.",
  version_conflict: "That changed since you opened the account. Reload the page.",
};
const failure = (code = "") => failures[code] ?? "That didn't work. Try again in a moment.";

const notices: Record<AccountOperationAction, string> = {
  "sessions.revoke": "account-signed-out",
  "account.suspend": "account-suspended",
  "account.unsuspend": "account-unsuspended",
  "account.deactivate": "account-deactivated",
  "account.reactivate": "account-reactivated",
};

/** The day a deactivation made now is deleted on, as the popup says it. */
const inThirtyDays = () =>
  new Date(Date.now() + 30 * 86_400_000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/**
 * An account's one row of actions (prototype service.js ACTIONS), least to most severe: Sign out,
 * Suspend or Lift the suspension, Deactivate or Reactivate. Each asks first, with a required reason
 * kept in the Audit log; it's a plain form to /forms/operation, so it works without a script, and
 * with one it answers in place. A write that needs a recent sign-in goes as the plain form, so the
 * person confirms it's them and the action continues.
 */
export function AccountActions({ account, href }: { account: OperatorAccount; href: string }) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const who = account.username;
  const blocked = account.handOver.length > 0;

  const act = (action: AccountOperationAction) => async (event: FormEvent<HTMLFormElement>) => {
    if (!enhanced) return;
    event.preventDefault();
    const form = event.currentTarget;
    const reason = new FormData(form).get("reason");
    if (typeof reason !== "string" || !reason.trim())
      return sayInPopup(form, "Write the reason: it's kept with the action in the Audit log.");
    const result = await submitForm<unknown>(
      "/forms/operation",
      new URLSearchParams({ ...fields(action), reason }),
    );
    if (result.ok) return navigateInApp(`${href}?notice=${notices[action]}`, true);
    if (result.code === "recent_auth_required" || result.status === 401) return form.submit();
    sayInPopup(form, failure(result.code));
  };
  const fields = (action: AccountOperationAction) => ({
    action,
    targetId: account.id,
    version: String(account.version),
    returnTo: href,
  });
  const popup = (
    action: AccountOperationAction,
    opener: string,
    openerClass: string,
    question: string,
    text: string,
    danger = false,
  ) => (
    <ConfirmPopup
      key={action}
      id={`op-${action.replace(".", "-")}-${account.id}`}
      opener={opener}
      openerClass={openerClass}
      action="/forms/operation"
      question={question}
      text={text}
      verb={opener}
      danger={danger}
      fields={fields(action)}
      focus="textarea[name=reason]"
      onSubmit={act(action)}
    >
      <label className="act-field">
        <span>
          Reason <small>(kept in the Audit log)</small>
        </span>
        <textarea name="reason" rows={3} required maxLength={maxReasonLength} />
      </label>
    </ConfirmPopup>
  );

  const offered = new Set(account.availableActions);
  const sessions = account.sessions === 1 ? "session" : `${account.sessions} sessions`;
  return (
    <div className="op-acts">
      {offered.has("sessions.revoke") &&
        popup(
          "sessions.revoke",
          "Sign out",
          "btn sm",
          `Sign ${who} out of Ntumie?`,
          `Ends their ${sessions} on Ntumie; other products aren't touched. They can sign in again at once.`,
        )}
      {offered.has("account.suspend") &&
        popup(
          "account.suspend",
          "Suspend",
          "btn sm mg-danger",
          `Suspend ${who} from Ntumie?`,
          "They're signed out of Ntumie and can't use it. Their hubs and collections are hidden from everyone; nothing is deleted, and other products aren't touched.",
          true,
        )}
      {offered.has("account.unsuspend") &&
        popup(
          "account.unsuspend",
          "Lift the suspension",
          "btn sm primary",
          `Let ${who} use Ntumie again?`,
          "Their public collections, shares and links work again, except any that are held. They sign in fresh.",
        )}
      {offered.has("account.deactivate") &&
        (blocked ? (
          <BlockedPopup
            id={`op-account-deactivate-${account.id}`}
            opener="Deactivate"
            openerClass="btn sm mg-danger"
            question={`${who} owns hubs`}
            text={`To deactivate the account, they first hand over or delete the hubs they own: ${account.handOver.map((h) => h.name).join(", ")}.`}
          />
        ) : (
          popup(
            "account.deactivate",
            "Deactivate",
            "btn sm mg-danger",
            `Deactivate ${who}?`,
            `${account.state === "suspended" ? "Suspended people can't sign in to leave: if they asked support to delete their account, verify it's them first. " : ""}They're signed out and can't sign in. What they wrote in others' hubs stays under their name, marked Deactivated. You can reactivate them until ${inThirtyDays()}; then their data on Ntumie and their account in the sign-in service are deleted.`,
            true,
          )
        ))}
      {offered.has("account.reactivate") &&
        popup(
          "account.reactivate",
          "Reactivate",
          "btn sm primary",
          `Reactivate ${who}?`,
          "Their deletion is cancelled and the Deactivated mark goes. They sign in fresh.",
        )}
    </div>
  );
}
