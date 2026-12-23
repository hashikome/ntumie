/**
 * The IANA zone's canonical name, or null when it isn't one. Names and aliases only, never a fixed
 * numeric offset that ignores daylight saving.
 */
export function ianaZone(zone: string): string | null {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)*$/.test(zone)) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** The calendar day of `at` in the zone, as "2026-12-23". */
export function calendarDay(at: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
