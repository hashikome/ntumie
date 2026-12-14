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

// A read setting from a form, Public unless it names another.
export function visibilityFrom(value: FormDataEntryValue | null): Visibility {
  return value === "link" || value === "private" ? value : "public";
}
