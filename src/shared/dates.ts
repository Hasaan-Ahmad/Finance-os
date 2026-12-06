// Calendar-date helpers. Business dates (invoice date, due date, expense date)
// are calendar dates without a time zone (ADR-009). They are represented as
// "YYYY-MM-DD" strings in the domain and as UTC-midnight Date objects in Prisma.

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** "YYYY-MM-DD" → Date at UTC midnight (for Prisma @db.Date columns). */
export function toDbDate(value: string): Date {
  if (!isValidCalendarDate(value)) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return new Date(`${value}T00:00:00.000Z`);
}

/** Prisma @db.Date value → "YYYY-MM-DD". */
export function fromDbDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Today's calendar date in an IANA time zone. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(value: string, days: number): string {
  const date = toDbDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return fromDbDate(date);
}

/** First day of the month containing `value`. */
export function monthStart(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

/** First day of the following month. */
export function nextMonthStart(value: string): string {
  const date = toDbDate(monthStart(value));
  date.setUTCMonth(date.getUTCMonth() + 1);
  return fromDbDate(date);
}

export function yearOf(value: string): number {
  return Number(value.slice(0, 4));
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}
