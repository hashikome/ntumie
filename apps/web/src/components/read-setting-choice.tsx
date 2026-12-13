import type { Visibility } from "@ntumie/types";
import { readSettings, visibilityOrder } from "../lib/read-settings";

// Who can read a new collection: the three read settings, as the prototype words them.
export function ReadSettingChoice({
  value,
  legend = "Who can read it?",
  children,
}: {
  value: Visibility;
  legend?: string;
  children?: React.ReactNode;
}) {
  return (
    <fieldset className="visibility-choice">
      <legend>{legend}</legend>
      {visibilityOrder.map((setting) => (
        <label key={setting} className="choice-card">
          <input
            type="radio"
            name="visibility"
            value={setting}
            defaultChecked={value === setting}
          />
          <span>
            <b>{readSettings[setting].label}</b>
            <small>{readSettings[setting].line}</small>
          </span>
        </label>
      ))}
      {children}
    </fieldset>
  );
}
