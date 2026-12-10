export const STATUSES = ["scheduled", "completed", "cancelled"];

export const DEFAULT_DURATION = 60;
// Choices for the job form, in minutes.
export const DURATION_PRESETS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];

export function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function parseDay(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

// "Mon, Dec 8". A day in another year also says the year ("Mon, Dec 8, 2025"), so last
// year's job never reads like this year's.
export function formatDay(value, weekday = "short", now = new Date(), locale = undefined) {
  const day = parseDay(value);
  return day.toLocaleDateString(locale, {
    weekday,
    month: "short",
    day: "numeric",
    ...(day.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

// "13:30" as minutes after midnight (810).
export function minutesOf(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function clockLabel(totalMinutes) {
  const minutes = ((totalMinutes % 1440) + 1440) % 1440;
  return new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

// "9:00 AM" (or the reader's locale style) from "09:00:00".
export function formatTime(value) {
  return value ? clockLabel(minutesOf(value)) : "";
}

// "09:00" for <input type="time">.
export function inputTime(value) {
  return value ? value.slice(0, 5) : "";
}

// "9:00 AM – 10:30 AM" from a start time and a length in minutes.
export function formatTimeRange(time, minutes = DEFAULT_DURATION) {
  if (!time) return "";
  const start = minutesOf(time);
  return `${clockLabel(start)} – ${clockLabel(start + minutes)}`;
}

// "12:00 PM – 12:30 PM" from two times.
export function formatClockRange(start, end) {
  return start && end ? `${formatTime(start)} – ${formatTime(end)}` : "";
}

// "1 h 30 min", "45 min", "2 h".
export function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

const MONEY = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });

// Whole cents (an integer) to an exact "123.45" string, with integer math only.
export function centsToDecimal(cents) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const rest = abs % 100;
  return `${sign}${(abs - rest) / 100}.${String(rest).padStart(2, "0")}`;
}

// "$1,234.50" from whole cents. Intl formats the exact decimal string, so money
// never goes through floating-point division.
export function formatMoney(cents) {
  return MONEY.format(centsToDecimal(Number.isInteger(cents) ? cents : 0));
}

export function sumCents(jobs) {
  return jobs.reduce((total, job) => total + job.price_cents, 0);
}

// Owed money: work that is done (completed) and not paid. Same rule as the server.
// Estimate visits are free, so they are never owed.
export function isOwed(job) {
  return job.kind !== "estimate" && job.status === "completed" && !job.paid;
}

// Whole days from one "YYYY-MM-DD" date to a later one (0 if later is not after).
export function daysBetween(from, to) {
  const utc = (value) => {
    const [year, month, day] = value.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.max(0, Math.round((utc(to) - utc(from)) / 86400000));
}

// "Due today", "1 day overdue", "12 days overdue".
export function overdueLabel(days) {
  if (!days) return "Due today";
  return `${days} ${days === 1 ? "day" : "days"} overdue`;
}

export function prettyTimeZone(zone) {
  return (zone || "").replace(/_/g, " ");
}

// ---- Dates and times from the API --------------------------------------------------
// One way to show a date, and a date with a time, everywhere in the app. Times are shown
// in the business time zone (set once the signed-in person is known, see AuthContext), so
// an owner away from home reads the same times as their crew. A date in another year
// says the year ("Dec 8, 2025"); this year's does not ("Dec 8").

let businessZone;

// Called with the signed-in person's business time zone (or nothing when signed out).
export function setBusinessTimeZone(zone) {
  businessZone = zone || undefined;
}

function zoned(options, timeZone, locale) {
  const zone = timeZone === undefined ? businessZone : timeZone;
  try {
    return new Intl.DateTimeFormat(locale, { ...options, ...(zone ? { timeZone: zone } : {}) });
  } catch {
    // An unknown zone name: fall back to this device's zone rather than failing.
    return new Intl.DateTimeFormat(locale, options);
  }
}

function asMoment(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sameYear(date, now, timeZone, locale) {
  const year = zoned({ year: "numeric" }, timeZone, locale);
  return year.format(date) === year.format(now);
}

// "Dec 8", or "Dec 8, 2025" in another year. Takes a timestamp ("2026-12-08T15:30:00Z")
// or a calendar day ("2026-12-08", read as that day, with no time zone shift). "" for none.
export function formatDate(value, { timeZone, now = new Date(), locale } = {}) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) {
    const [year, month, day] = value.split("-").map(Number);
    const calendar = new Date(Date.UTC(year, month - 1, day, 12));
    const shape = { month: "short", day: "numeric", timeZone: "UTC" };
    if (year !== Number(zoned({ year: "numeric" }, timeZone, "en-US").format(now))) shape.year = "numeric";
    return new Intl.DateTimeFormat(locale, shape).format(calendar);
  }
  const date = asMoment(value);
  if (!date) return "";
  const shape = { month: "short", day: "numeric" };
  if (!sameYear(date, now, timeZone, locale)) shape.year = "numeric";
  return zoned(shape, timeZone, locale).format(date);
}

// "Dec 8, 9:30 AM", or "Dec 8, 2025, 9:30 AM" in another year. "" for none.
export function formatDateTime(value, { timeZone, now = new Date(), locale } = {}) {
  const date = asMoment(value);
  if (!date) return "";
  const shape = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  if (!sameYear(date, now, timeZone, locale)) shape.year = "numeric";
  return zoned(shape, timeZone, locale).format(date);
}

// "1 day", "3 days".
export function dayCount(days) {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

// Ends with one period, even when the text already ends with one (business names like "Co.").
export function sentence(text) {
  return text.endsWith(".") ? text : `${text}.`;
}
