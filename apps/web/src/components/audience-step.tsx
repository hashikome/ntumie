"use client";

import type { Visibility } from "@ntumie/types";
import { useState } from "react";
import { submitForm } from "../lib/http";
import { premiumSetting, premiumTag, readSettings, visibilityOrder } from "../lib/read-settings";
import { Icon } from "./icon";

// A new collection's audience pill (save.js; Start a hub's first collection): the read setting
// chosen, its one line, and a press opens the audience step in place.
export function AudiencePill({
  id,
  value,
  onOpen,
}: {
  id: string;
  value: Visibility;
  onOpen: () => void;
}) {
  const read = readSettings[value];
  return (
    <p className="sv-audline">
      <button
        type="button"
        className="btn sv-aud"
        id={id}
        aria-haspopup="dialog"
        aria-label={`Who can read it: ${read.label}`}
        onClick={onOpen}
      >
        <Icon name={read.icon} />
        {read.label}
        <Icon name="down" />
      </button>
      <span className="sv-hint">{read.line}</span>
    </p>
  );
}

// The audience step: the three read settings, then Done. On the free plan, choosing Only people
// with access is the Upgrade fake door: the interest is recorded, the page says plans are coming
// (`onUpgrade`) and the choice stays as it was.
export function AudienceStep({
  value,
  free,
  headingId,
  heading: Heading = "h3",
  onBack,
  onDone,
  onUpgrade,
  wide = false,
}: {
  value: Visibility;
  free: boolean;
  headingId: string;
  heading?: "h1" | "h3";
  /** The step's own back arrow (Save a link's); without it, the page's frame leads back. */
  onBack?: () => void;
  onDone: (setting: Visibility) => void;
  onUpgrade: () => void;
  /** Done across the card (a single-task page's), not at the foot's end (a panel's). */
  wide?: boolean;
}) {
  const [pick, setPick] = useState(value);
  return (
    <div className="sv-audstep">
      <div className="sv-audhead">
        {onBack && (
          <button
            className="btn quiet icon"
            type="button"
            aria-label="Back"
            title="Back"
            onClick={onBack}
          >
            <Icon name="back" />
          </button>
        )}
        <Heading id={headingId} tabIndex={-1}>
          Who can read it?
        </Heading>
      </div>
      <p className="sv-hint sv-audlead">Your new collection's readers. You can change it later.</p>
      <fieldset className="sv-audlist">
        <legend className="sr-only">Who can read it</legend>
        {visibilityOrder.map((setting) => (
          <label key={setting} className="sv-audrow">
            <span className="sv-aud-ic" aria-hidden="true">
              <Icon name={readSettings[setting].icon} />
            </span>
            <span className="sv-audtxt">
              <b>
                {readSettings[setting].label}
                {free && premiumSetting(setting) && (
                  <span className="premium-tag">{premiumTag}</span>
                )}
              </b>
              <small>{readSettings[setting].line}</small>
            </span>
            <input
              type="radio"
              name="sv-aud"
              value={setting}
              checked={pick === setting}
              onChange={() => {
                if (free && premiumSetting(setting)) {
                  const body = new URLSearchParams({
                    feature: "private_collections",
                    returnTo: window.location.pathname,
                  });
                  void submitForm("/forms/interest", body);
                  onUpgrade();
                  return;
                }
                setPick(setting);
              }}
            />
          </label>
        ))}
      </fieldset>
      {wide ? (
        <button className="btn primary au-wide" type="button" onClick={() => onDone(pick)}>
          Done
        </button>
      ) : (
        <div className="share-foot">
          <span />
          <span className="foot-end">
            <button className="btn primary" type="button" onClick={() => onDone(pick)}>
              Done
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
