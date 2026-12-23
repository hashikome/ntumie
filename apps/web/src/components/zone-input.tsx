"use client";
import { useTimeZone } from "./time-zone";

// The zone a download's file name is dated in, sent with its form: the person's setting, or with
// Automatic the browser's. Without a script nothing is sent and the API dates it in UTC.
export function ZoneInput() {
  const { timeZone } = useTimeZone();
  return timeZone ? <input type="hidden" name="timeZone" value={timeZone} /> : null;
}
