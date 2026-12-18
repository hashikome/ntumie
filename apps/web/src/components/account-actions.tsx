"use client";
import type { AccountOperationAction, OperatorAccountDetail } from "@ntumie/types";
import { longDate } from "../lib/time";
import { BlockedPopup } from "./confirm-popup";
import { IdentityCheckPopup } from "./identity-check-popup";
import { OperationPopup } from "./operation-popup";

const notices: Record<AccountOperationAction, string> = {
  "sessions.revoke": "account-signed-out",
  "account.suspend": "account-suspended",
  "account.unsuspend": "account-unsuspended",
  "account.deactivate": "account-deactivated",
  "account.reactivate": "account-reactivated",
};

/**
 * An account's one row of actions (prototype service.js ACTIONS), least to most severe: Sign out,
 * Verify identity, Suspend or Lift the suspension, Deactivate or Reactivate.
 */
export function AccountActions({
  account,
  href,
}: {
  account: OperatorAccountDetail;
  href: string;
}) {
  const who = account.username;
  const blocked = account.handOver.length > 0;
  const popup = (
    action: AccountOperationAction,
    opener: string,
    openerClass: string,
    question: string,
    text: string,
    danger = false,
  ) => (
    <OperationPopup
      key={action}
      action={action}
      targetId={account.id}
      version={account.version}
      href={href}
      notice={notices[action]}
      opener={opener}
      openerClass={openerClass}
      question={question}
      text={text}
      danger={danger}
    />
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
      {account.identity && (
        <IdentityCheckPopup account={account} identity={account.identity} href={href} />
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
            `${account.state === "suspended" ? "Suspended people can't sign in to leave: if they asked support to delete their account, verify it's them first. " : ""}They're signed out and can't sign in. What they wrote in others' hubs stays under their name, marked Deactivated. You can reactivate them until ${longDate(Date.now() + 30 * 86_400_000)}; then their data on Ntumie and their account in the sign-in service are deleted.`,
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
