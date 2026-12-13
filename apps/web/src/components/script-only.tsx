"use client";
import { type ReactNode, useSyncExternalStore } from "react";

const noop = () => () => {};

// What works only with a script (Editing): drawn once the page runs one, never in the first HTML.
export function ScriptOnly({ children }: { children: ReactNode }) {
  const scripted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return scripted ? children : null;
}
