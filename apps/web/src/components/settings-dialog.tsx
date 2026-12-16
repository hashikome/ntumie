"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { Icon } from "./icon";

/**
 * A Sign-in and security dialog (prototype H_APP.dialog with a sheet, and settings.js changeFlow): the
 * steps view at the top when there are several ("Step 2 of 3", the back arrow where going back makes
 * sense), its title, then the step. It is drawn open by the server, so it works without a script;
 * the script makes it modal. ×, Cancel and Escape return to the page underneath.
 */
export function SettingsDialog({
  title,
  step,
  close,
  children,
}: {
  title: string;
  step?: { at: number; of: number; back?: string };
  close: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // Opened as a plain dialog by the server: shown again as a modal, focus inside it.
    dialog.close();
    dialog.showModal();
    (
      dialog.querySelector<HTMLElement>(
        ".sheet-body input:not([type=hidden]):not([hidden]), .sheet-body button[type=submit], .sheet-body .btn.primary",
      ) ?? dialog
    ).focus();
  }, []);
  return (
    <dialog
      ref={ref}
      open
      className="sec-flow shelled"
      aria-labelledby="sec-flow-h"
      onCancel={(event) => {
        event.preventDefault();
        window.location.assign(close);
      }}
    >
      <div className="card">
        <a className="btn quiet icon pop-x" href={close} aria-label="Close" title="Close">
          <Icon name="x" />
        </a>
        {step && step.of > 1 && (
          <div className="au-top flow-top">
            {step.back && (
              <a
                className="btn quiet icon au-back flow-back"
                href={step.back}
                aria-label={`Back to step ${step.at - 1}`}
                title="Back"
              >
                <Icon name="back" />
              </a>
            )}
            <p className="au-stepof">
              Step {step.at} of {step.of}
            </p>
          </div>
        )}
        <h2 className="pop-title" id="sec-flow-h">
          {title}
        </h2>
        <div className="sheet-body">{children}</div>
      </div>
    </dialog>
  );
}

/** A dialog's foot: Cancel back to the page, then the step's own verb. */
export function FlowFoot({
  close,
  verb,
  danger = false,
}: {
  close: string;
  verb: ReactNode;
  danger?: boolean;
}) {
  return (
    <div className="sec-acts flow-foot">
      <a className="btn sm quiet" href={close}>
        Cancel
      </a>
      <button className={`btn sm ${danger ? "danger" : "primary"}`} type="submit">
        {verb}
      </button>
    </div>
  );
}
