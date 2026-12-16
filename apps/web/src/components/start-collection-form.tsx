"use client";

import type { Visibility } from "@ntumie/types";
import { useEffect, useRef, useState } from "react";
import { premiumLine } from "../lib/read-settings";
import { captureUrl, withScheme } from "../lib/validation";
import { AppForm } from "./app-form";
import { AudiencePill, AudienceStep } from "./audience-step";
import { FormNotice } from "./form-notice";
import { Icon } from "./icon";
import { LinkField } from "./link-field";
import { ReadSettingChoice } from "./read-setting-choice";
import { Toast } from "./toast";

// Start a collection signed out, step 1 (prototype auth.js collForm, as Start a hub's second step):
// the first link, what it's about (optional), and the audience pill, which opens its own step in
// the card; then Continue to the email. Without a script the read setting is three radios.
export function StartCollectionForm({
  draftId,
  title,
  url,
  visibility,
  notice,
  linkError,
  origin,
}: {
  draftId: string;
  title: string;
  url?: string;
  visibility: Visibility;
  notice?: string;
  linkError?: string;
  origin: string;
}) {
  const [enhanced, setEnhanced] = useState(false);
  const [vis, setVis] = useState(visibility);
  const [aud, setAud] = useState(false);
  const [error, setError] = useState(linkError ?? "");
  const [door, setDoor] = useState(0);
  const focusAfter = useRef<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => setEnhanced(true), []);
  useEffect(() => {
    if (!focusAfter.current) return;
    card.current?.querySelector<HTMLElement>(focusAfter.current)?.focus();
    focusAfter.current = null;
  });
  return (
    <div ref={card} className="au-step">
      <div className="au-top">
        {!aud && (
          <a className="btn quiet icon au-back" href="/" aria-label="Back" title="Back">
            <Icon name="back" />
          </a>
        )}
        <p className="au-stepof">Step 1 of 3</p>
      </div>
      {aud && (
        <AudienceStep
          value={vis}
          free
          heading="h1"
          headingId="au-aud-h"
          wide
          onDone={(setting) => {
            setVis(setting);
            setAud(false);
            focusAfter.current = "#st-aud";
          }}
          onUpgrade={() => setDoor((n) => n + 1)}
        />
      )}
      <div hidden={aud}>
        <h1 id="au-h" tabIndex={-1}>
          Start a collection
        </h1>
        <p className="au-lead">
          Add the first link that explains your idea. Name it now or later; notes, more links and
          sections come next.
        </p>
        <FormNotice code={notice && !linkError ? notice : undefined} />
        <AppForm
          className="au-form"
          action="/forms/start-collection"
          method="post"
          noValidate={enhanced}
          onSubmit={(event) => {
            if (!enhanced) return;
            const typed =
              card.current?.querySelector<HTMLInputElement>("#st-link")?.value.trim() ?? "";
            const problem = !typed
              ? "Add the first link: the one that best explains this idea."
              : !captureUrl(withScheme(typed))
                ? "That isn't a web address. Paste a link that starts with https://"
                : "";
            if (!problem) return;
            event.preventDefault();
            setError(problem);
            focusAfter.current = "#st-link";
          }}
        >
          <input type="hidden" name="draftId" value={draftId} />
          <LinkField
            id="st-link"
            label="First link"
            initial={url}
            origin={origin}
            error={error}
            onEdit={() => setError("")}
          />
          <label className="au-lbl" htmlFor="st-name">
            What is it about? <span className="au-opt">(optional)</span>
          </label>
          <input
            className="au-in"
            id="st-name"
            name="collectionTitle"
            maxLength={255}
            defaultValue={title}
            placeholder="For example: Starting a kitchen garden"
            aria-describedby="st-name-hint"
          />
          <p className="au-hint" id="st-name-hint">
            Left blank, it's named with today's date.
          </p>
          {enhanced ? (
            <>
              <input type="hidden" name="visibility" value={vis} />
              <AudiencePill
                id="st-aud"
                value={vis}
                onOpen={() => {
                  setAud(true);
                  focusAfter.current = "#au-aud-h";
                }}
              />
            </>
          ) : (
            <ReadSettingChoice value={vis} free />
          )}
          <button className="btn primary au-wide" type="submit">
            Continue
          </button>
        </AppForm>
        <p className="au-small">Have an account already? You sign in on the next step.</p>
      </div>
      {door > 0 && <Toast key={door} message={premiumLine} tone="info" />}
    </div>
  );
}
