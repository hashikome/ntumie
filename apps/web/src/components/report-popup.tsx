"use client";
import {
  maxReportDetails,
  type ReportKind,
  reportReasonLabels,
  reportReasons,
} from "@ntumie/types";
import { useSearchParams } from "next/navigation";
import { ConfirmPopup } from "./confirm-popup";
import { Icon } from "./icon";
import { Toast } from "./toast";

const what: Record<ReportKind, string> = {
  collection: "this collection",
  hub: "this hub",
  comment: "this comment",
};

/**
 * Report (prototype service.js V.report), from wherever a reader meets something: the reason and a
 * few words, a plain form to /forms/report that comes back here with a notice (ReportNotice says
 * it). Signed out, it's a link to sign in and come back.
 */
export function ReportPopup({
  kind,
  targetId,
  returnTo,
  signedIn,
  openerClass,
  opener,
}: {
  kind: ReportKind;
  targetId: string;
  returnTo: string;
  signedIn: boolean;
  openerClass: string;
  /** A labelled opener (a comment menu's item); without one, the flag icon. */
  opener?: React.ReactNode;
}) {
  const label = kind === "collection" ? "Report" : `Report ${what[kind]}`;
  const icon = { "aria-label": label, title: "Report" };
  if (!signedIn)
    return (
      <a
        className={openerClass}
        href={`/sign-in?${new URLSearchParams({ returnTo })}`}
        {...(opener ? {} : { ...icon, "aria-label": `${label} (sign in first)` })}
      >
        {opener ?? <Icon name="flag" />}
      </a>
    );
  return (
    <ConfirmPopup
      id={`report-${kind}-${targetId}`}
      opener={opener ?? <Icon name="flag" />}
      openerProps={opener ? undefined : icon}
      openerClass={openerClass}
      action="/forms/report"
      question={`Report ${what[kind]}?`}
      text="The Ntumie team looks at every report and tells you what happened. Whoever you report isn't told it was you."
      verb="Report"
      fields={{ kind, targetId, returnTo }}
      focus="input[name=reason]:checked"
      onSubmit={() => undefined}
    >
      <fieldset className="tf-radios rp-reasons">
        <legend>What's wrong</legend>
        {reportReasons.map((reason, i) => (
          <label key={reason}>
            <input type="radio" name="reason" value={reason} defaultChecked={i === 0} />
            <span>{reportReasonLabels[reason]}</span>
          </label>
        ))}
      </fieldset>
      <label className="act-field">
        <span>
          More about it <small>(optional)</small>
        </span>
        <textarea name="details" rows={3} maxLength={maxReportDetails} />
      </label>
    </ConfirmPopup>
  );
}

const notices: Record<string, { message: string; tone?: "info" }> = {
  "report-sent": { message: "Report sent. Thank you: the team will look at it." },
  "report-waiting": {
    message: "You've reported this already. The team will look at it and tell you what happened.",
    tone: "info",
  },
  "report-failed": { message: "That can't be reported now. Reload the page.", tone: "info" },
};

/** What a report's return says, on whichever page it returned to (the root layout holds it). */
export function ReportNotice() {
  const notice = useSearchParams().get("notice");
  const found = notice ? notices[notice] : undefined;
  return found ? <Toast message={found.message} tone={found.tone} /> : null;
}
