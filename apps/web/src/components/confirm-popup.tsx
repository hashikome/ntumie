"use client";
import type { FormEvent, ReactNode } from "react";
import { type Confirmed, popupName, useConfirm } from "./confirm-step";
import { FocusOnOpen } from "./focus-on-open";
import { Icon } from "./icon";

/**
 * A popup that asks first (prototype popup with a question): no title band, the question is its
 * heading, then what happens, any fields, Cancel and the verb (red when it takes something away).
 * `onSubmit` answers in place, sending through `confirmed`: an action that asks Confirm it's you first draws that step in the same popup, then
 * runs once.
 */
export function ConfirmPopup({
  id,
  opener,
  openerClass,
  openerProps,
  action,
  question,
  text,
  verb,
  danger = false,
  fields,
  children,
  focus = ".act-foot [type=submit]",
  onSubmit,
}: {
  id: string;
  opener: ReactNode;
  openerClass: string;
  /** An icon-only opener's name and tooltip. */
  openerProps?: { "aria-label": string; title: string };
  action: string;
  question: string;
  text: ReactNode;
  verb: string;
  danger?: boolean;
  /** Hidden fields the form sends. */
  fields: Record<string, string>;
  /** Fields the person fills in, after the text. */
  children?: ReactNode;
  /** What takes focus when it opens: the verb, or the first field to fill. */
  focus?: string;
  onSubmit: (event: FormEvent<HTMLFormElement>, confirmed: Confirmed) => void;
}) {
  const confirm = useConfirm();
  return (
    <>
      <button className={openerClass} type="button" popoverTarget={id} {...openerProps}>
        {opener}
      </button>
      <div
        id={id}
        className="share-pop access-pop"
        popover="auto"
        role="dialog"
        {...popupName(confirm.asking, `${id}-h`)}
        onToggle={(event) => {
          // Opened afresh: no refusal left from before. Closed: a Confirm it's you under way ends.
          if ((event.nativeEvent as ToggleEvent).newState === "open")
            for (const line of event.currentTarget.querySelectorAll<HTMLElement>(".act-err"))
              line.hidden = true;
          else confirm.cancel();
        }}
      >
        <form
          className={children ? "act-form" : undefined}
          action={action}
          method="post"
          hidden={confirm.asking}
          onSubmit={(event) => onSubmit(event, confirm.confirmed)}
        >
          {Object.entries(fields).map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <div className="share-head act-head">
            <h2 id={`${id}-h`} className="act-q">
              {question}
            </h2>
            <button
              className="btn quiet icon"
              type="button"
              popoverTarget={id}
              popoverTargetAction="hide"
              aria-label="Close"
            >
              <Icon name="x" />
            </button>
          </div>
          <p className="act-t">{text}</p>
          {children}
          <p className="share-error act-err" role="alert" hidden />
          <div className="share-foot act-foot">
            <span />
            <span className="foot-end">
              <button
                className="btn quiet"
                type="button"
                popoverTarget={id}
                popoverTargetAction="hide"
              >
                Cancel
              </button>
              <button className={`btn ${danger ? "danger" : "primary"}`} type="submit">
                {verb}
              </button>
            </span>
          </div>
        </form>
        {confirm.step}
      </div>
      <FocusOnOpen popover={id} target={focus} />
    </>
  );
}

/**
 * An action that can't be taken yet: the button looks as it always does, and pressing it says why
 * and what to do first, with one OK. Never greyed out, never a hint under the row.
 */
export function BlockedPopup({
  id,
  opener,
  openerClass,
  question,
  text,
}: {
  id: string;
  opener: ReactNode;
  openerClass: string;
  question: string;
  text: ReactNode;
}) {
  return (
    <>
      <button className={openerClass} type="button" popoverTarget={id}>
        {opener}
      </button>
      <div
        id={id}
        className="share-pop access-pop"
        popover="auto"
        role="dialog"
        aria-labelledby={`${id}-h`}
      >
        <div className="share-head act-head">
          <h2 id={`${id}-h`} className="act-q">
            {question}
          </h2>
          <button
            className="btn quiet icon"
            type="button"
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-label="Close"
          >
            <Icon name="x" />
          </button>
        </div>
        <p className="act-t">{text}</p>
        <div className="share-foot act-foot">
          <span />
          <span className="foot-end">
            <button
              className="btn primary"
              type="button"
              popoverTarget={id}
              popoverTargetAction="hide"
            >
              OK
            </button>
          </span>
        </div>
      </div>
      <FocusOnOpen popover={id} target=".act-foot button" />
    </>
  );
}

/** Show a refusal in the form (a popup's, or a plain one), where its error line waits. */
/**
 * Close the popup a form's action has finished in. The page refreshes in place, so an open popup would
 * otherwise stay open over whatever is drawn where its row was.
 */
export function closePopup(form: HTMLFormElement) {
  form.closest<HTMLElement>("[popover]")?.hidePopover();
}

export function sayInPopup(form: HTMLFormElement, text: string) {
  const error = form.querySelector<HTMLElement>(".act-err");
  if (!error) return;
  error.textContent = text;
  error.hidden = false;
}
