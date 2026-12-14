import type { Visibility } from "@ntumie/types";

// The three read settings, as the prototype words them (its READ): a label, one line, an icon.
export const readSettings: Record<
  Visibility,
  { label: string; line: string; icon: "globe" | "link" | "lock" }
> = {
  public: {
    label: "Public",
    line: "Anyone can find and read it, on Discover and your hub.",
    icon: "globe",
  },
  link: {
    label: "Anyone with the link",
    line: "Anyone with the link can read it. It isn't listed anywhere.",
    icon: "link",
  },
  private: {
    label: "Only people with access",
    line: "Only you and the people you add.",
    icon: "lock",
  },
};

export const visibilityOrder: Visibility[] = ["public", "link", "private"];

// Only people with access is premium (no free allowance); the choice stays visible, marked.
export const premiumSetting = (setting: Visibility) => setting === "private";
export const premiumTag = "Premium";
export const premiumLine = "Plans are coming. We noted that you asked.";
export const readOnlyLine =
  "This private collection is read-only on the free plan. Make it public or link-only to change it, or upgrade.";
// A native option can't hold a tag: its label carries the word instead.
export const settingOption = (setting: Visibility, free: boolean) =>
  free && premiumSetting(setting)
    ? `${readSettings[setting].label} (${premiumTag})`
    : readSettings[setting].label;

// A read setting from a form, Public unless it names another.
export function visibilityFrom(value: FormDataEntryValue | null): Visibility {
  return value === "link" || value === "private" ? value : "public";
}
