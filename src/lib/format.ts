const TZ = "Asia/Bahrain";

export function formatDate(iso: string | Date, tz = TZ): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric" }).format(new Date(iso));
}

export function formatTime(iso: string | Date, tz = TZ): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(iso));
}

export function formatDateTime(iso: string | Date, tz = TZ): string {
  return `${formatDate(iso, tz)}, ${formatTime(iso, tz)}`;
}

/** YYYY-MM-DD in the business time zone. */
export function localDateString(d: Date = new Date(), tz = TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
