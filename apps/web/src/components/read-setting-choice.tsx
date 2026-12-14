import type { Visibility } from "@ntumie/types";
import { premiumSetting, premiumTag, readSettings, visibilityOrder } from "../lib/read-settings";

// Who can read a new collection: the three read settings, as the prototype words them. On the free
// plan, Only people with access is marked Premium (choosing it is the Upgrade fake door).
export function ReadSettingChoice({
  value,
  legend = "Who can read it?",
  free = false,
  children,
}: {
  value: Visibility;
  legend?: string;
  free?: boolean;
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
            <b>
              {readSettings[setting].label}
              {free && premiumSetting(setting) && <span className="premium-tag">{premiumTag}</span>}
            </b>
            <small>{readSettings[setting].line}</small>
          </span>
        </label>
      ))}
      {children}
    </fieldset>
  );
}
