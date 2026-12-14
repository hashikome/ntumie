"use client";
import type { Profile, UsernameAvailability } from "@ntumie/types";
import { createContext, type RefObject, useContext } from "react";
export type Draft = {
  username: string;
  displayName: string;
  timeZone: string;
};
export type HandleState = UsernameAvailability["status"] | "checking" | "error";
export const handleMessages: Record<HandleState, string> = {
  current: "",
  available: "Available",
  invalid: "Use 3–60 lowercase letters, numbers and single hyphens between words.",
  reserved: "This handle is reserved. Choose another.",
  taken: "This handle is already in use. Choose another.",
  checking: "Checking availability…",
  error: "We couldn't check availability. You can still try saving your profile.",
};

export type SettingsFieldState = {
  profile: Profile;
  saved: Profile;
  draft: Draft;
  section: "profile" | "notifications" | "device";
  enhanced: boolean;
  saving: boolean;
  usernameState: HandleState;
  suggestion?: string;
  form: RefObject<HTMLFormElement | null>;
  edit: () => void;
};
export const SettingsFieldContext = createContext<SettingsFieldState | null>(null);
export function useSettingsFields() {
  const value = useContext(SettingsFieldContext);
  if (!value) throw new Error("Settings fields require their editor");
  return value;
}
