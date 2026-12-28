/** Calendar date (YYYY-MM-DD) of an instant in the given timezone. */
export function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(instant);
}

/** True when the timestamp is too old, or cannot be read. */
export function isOlderThan(timestamp: string, hours: number, now: Date): boolean {
  const age = now.getTime() - Date.parse(timestamp);
  return !(age <= hours * 3_600_000);
}
