"use client";

import type { ReactNode } from "react";
import { useActionState, useId } from "react";
import { AppForm } from "./app-form";
import { SharePopup } from "./share-popup";
export type CollectionOperationState = { error?: string; link?: string; token?: string };
export function CollectionOperationFields({
  id,
  title,
  action,
  label,
  children,
  userId,
  returnTo,
  submitAction,
}: {
  id: string;
  /** The collection's title, for Share's heading and its email subject. */
  title: string;
  action: string;
  label: string;
  children?: ReactNode;
  userId?: string;
  returnTo?: string;
  submitAction: (
    previous: CollectionOperationState,
    data: FormData,
  ) => Promise<CollectionOperationState>;
}) {
  const [state, submit, pending] = useActionState(submitAction, {} as CollectionOperationState);
  const linkId = useId();
  return (
    <>
      <AppForm action={submit} className="action-form" aria-busy={pending}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="action" value={action} />
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
        {userId && <input type="hidden" name="userId" value={userId} />}
        {children}
        {state.error && (
          <p role="alert" className="form-notice error">
            {state.error}
          </p>
        )}
        <button
          type="submit"
          className={`button ${action === "delete" ? "danger" : "primary"}`}
          disabled={pending}
        >
          {pending ? "Working…" : label}
        </button>
      </AppForm>
      {state.link && (
        <>
          <p>Anyone with this link can read the collection. Save it now; it is shown only once.</p>
          <label className="sr-only" htmlFor={linkId}>
            The collection's link
          </label>
          <input
            id={linkId}
            className="link-once"
            value={state.link}
            readOnly
            onFocus={(event) => event.target.select()}
          />
          <SharePopup
            key={state.link}
            title={title}
            url={state.link}
            text={`${title}, a collection on ntumie.`}
            target={{ kind: "collection", id }}
            token={state.token}
            note="Anyone with this link can read it."
            className="btn"
          />
        </>
      )}
    </>
  );
}
