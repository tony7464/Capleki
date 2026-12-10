// Business details for the website (Settings, "Business details"): trade, towns served,
// city and state, opening hours, emergency calls and a license line. Saved with
// PATCH /api/business. The server checks the same rules (server/business_profile.py).

import { minutesOf } from "./format.js";

// Same keys as the server's TRADES, in the same order. The labels are what owners see.
export const TRADES = [
  ["plumbing", "Plumbing"],
  ["electrical", "Electrical"],
  ["hvac", "Heating and cooling"],
  ["roofing", "Roofing"],
  ["landscaping", "Landscaping and lawn"],
  ["cleaning", "Cleaning"],
  ["painting", "Painting"],
  ["handyman", "Handyman"],
  ["pressure_washing", "Pressure washing"],
  ["windows_gutters", "Windows and gutters"],
  ["other", "Something else"],
];

// Monday first, as people read a week.
export const DAYS = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
];
const WEEKDAYS = ["tue", "wed", "thu", "fri"];

// Same limits as the server.
export const MAX_TOWNS = 40;
export const MAX_TOWN = 60;
export const MAX_CITY = 80;
export const MAX_REGION = 40;
export const MAX_LICENSE = 200;
export const MAX_RANGES = 2;

export const HOURS_ERROR = "Hours must look like 08:00 to 17:00, and close after they open.";
export const OVERLAP_ERROR = "The two sets of hours on one day cannot overlap.";
export const TOWNS_ERROR = "Add up to 40 towns.";
export const TOWN_ERROR = "Town names only, no street addresses.";

// A number and then a street word reads as an address ("12 Oak St"). Same list as the server.
const STREET_WORDS =
  "st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|way|pl|place|" +
  "hwy|highway|pkwy|parkway|cir|circle|ter|terrace|trl|trail|apt|suite|ste|unit";
const STREET_ADDRESS = new RegExp(`\\d.*\\b(${STREET_WORDS})\\b`, "i");
// A flat or suite number reads as an address too ("Apt 4", "Suite 200", "#12"). Same as the server.
const UNIT_NUMBER = /\b(apt|suite|ste|unit)\b\.?\s*#?\s*\d|#\s*\d/i;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// Hours a day starts with when the owner unticks Closed. Only shown, never saved on its own.
const FIRST_HOURS = { open: "08:00", close: "17:00" };
const SECOND_HOURS = { open: "13:00", close: "17:00" };

function oneLine(text) {
  return String(text ?? "").split(/\s+/).filter(Boolean).join(" ");
}

export function tradeLabel(key) {
  return TRADES.find(([value]) => value === key)?.[1] || "";
}

// Why a town cannot be added, or "" when it can. towns: the list so far.
export function townProblem(name, towns) {
  const town = oneLine(name);
  if (!town) return "";
  if (town.length > MAX_TOWN || STREET_ADDRESS.test(town) || UNIT_NUMBER.test(town)) return TOWN_ERROR;
  if (towns.some((item) => item.toLowerCase() === town.toLowerCase())) return `${town} is already on the list.`;
  if (towns.length >= MAX_TOWNS) return TOWNS_ERROR;
  return "";
}

// The hours as the form holds them: every day, with a Closed tick and its sets of hours.
// A business with no hours saved starts closed every day, so nothing is made up.
export function hoursDraft(saved) {
  const draft = {};
  for (const [day] of DAYS) {
    const ranges = Array.isArray(saved?.[day]) ? saved[day] : [];
    draft[day] = ranges.length
      ? { closed: false, ranges: ranges.map(({ open, close }) => ({ open, close })) }
      : { closed: true, ranges: [{ ...FIRST_HOURS }] };
  }
  return draft;
}

// The hours to send, or null when every day is closed (no hours set).
export function hoursBody(draft) {
  const week = {};
  let open = false;
  for (const [day] of DAYS) {
    const { closed, ranges } = draft[day];
    week[day] = closed ? [] : ranges.map(({ open: from, close }) => ({ open: from, close }));
    if (week[day].length) open = true;
  }
  return open ? week : null;
}

// What is wrong with the hours: { day, message } for the first day with a problem, or null
// when they can be saved. The form shows the message under that day.
export function hoursIssue(draft) {
  for (const [day] of DAYS) {
    const { closed, ranges } = draft[day];
    if (closed) continue;
    for (const { open, close } of ranges) {
      if (!HHMM.test(open || "") || !HHMM.test(close || "") || close <= open) return { day, message: HOURS_ERROR };
    }
    const sorted = [...ranges].sort((a, b) => (a.open < b.open ? -1 : 1));
    if (sorted.length > 1 && sorted[1].open < sorted[0].close) return { day, message: OVERLAP_ERROR };
  }
  return null;
}

// The message alone, or "" when the hours can be saved.
export function hoursProblem(draft) {
  return hoursIssue(draft)?.message || "";
}

// Monday's hours on Tuesday to Friday. Only while Monday is open (the button is off
// otherwise), so one tap never closes the whole week.
export function copyMonday(draft) {
  if (draft.mon.closed) return draft;
  const next = { ...draft };
  for (const day of WEEKDAYS) {
    next[day] = { closed: false, ranges: draft.mon.ranges.map((range) => ({ ...range })) };
  }
  return next;
}

function clock(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

const LATEST = minutesOf("23:59");

// Where a second set of hours fits around the first, never on top of it: after it until
// 22:00 (or midnight), or else in the hour before it opens. null when the day is full.
function secondHours(first) {
  if (!first || !HHMM.test(first.open || "") || !HHMM.test(first.close || "")) return { ...SECOND_HOURS };
  const opens = minutesOf(first.open);
  const closes = minutesOf(first.close);
  if (closes < minutesOf("22:00")) return { open: first.close, close: "22:00" };
  if (opens > 0) return { open: clock(Math.max(0, opens - 60)), close: first.open };
  if (closes < LATEST) return { open: first.close, close: "23:59" };
  return null;
}

// Whether a day has room for one more set of hours.
export function canAddHours(day) {
  return day.ranges.length < MAX_RANGES && (day.ranges.length === 0 || secondHours(day.ranges[0]) !== null);
}

export function addSecondHours(day) {
  if (!canAddHours(day)) return day;
  const [first] = day.ranges;
  // The usual reason is a lunch break: 08:00 to 17:00 becomes 08:00 to 12:00 and 13:00 to 17:00.
  if (first?.open === FIRST_HOURS.open && first?.close === FIRST_HOURS.close) {
    return { ...day, ranges: [{ open: "08:00", close: "12:00" }, { ...SECOND_HOURS }] };
  }
  // Otherwise the new set sits next to the first, for the owner to change. The day reads
  // in time order, so a set before the first goes first.
  const second = secondHours(first);
  return { ...day, ranges: second.open < (first?.open || "") ? [second, ...day.ranges] : [...day.ranges, second] };
}

// A town still in the box when Save is pressed: it is saved too, so nothing typed is lost.
// { name, problem }: name is "" when there is nothing new to add (empty, or already on the
// list); problem says why it cannot be saved.
export function pendingTown(text, towns) {
  const name = oneLine(text);
  if (!name || towns.some((item) => item.toLowerCase() === name.toLowerCase())) return { name: "", problem: "" };
  const problem = townProblem(name, towns);
  return problem ? { name: "", problem } : { name, problem: "" };
}

// The whole form from what GET /api/business gave.
export function detailsDraft(saved) {
  return {
    trade: saved?.trade || "",
    towns: Array.isArray(saved?.service_towns) ? [...saved.service_towns] : [],
    city: saved?.business_city || "",
    region: saved?.business_region || "",
    hours: hoursDraft(saved?.business_hours),
    emergency: Boolean(saved?.emergency_calls),
    license: saved?.license_text || "",
    townText: "",
  };
}

function withPending(draft) {
  const { name } = pendingTown(draft.townText, draft.towns);
  return name ? [...draft.towns, name] : draft.towns;
}

// What PATCH /api/business is sent for the form. Empty values clear a detail.
export function detailsBody(draft) {
  return {
    trade: draft.trade || null,
    service_towns: withPending(draft),
    business_city: oneLine(draft.city),
    business_region: oneLine(draft.region),
    business_hours: hoursBody(draft.hours),
    emergency_calls: draft.emergency,
    license_text: oneLine(draft.license),
  };
}

// Whether the form differs from what is saved. A town typed that cannot be saved counts
// too, so Save stays on and pressing it says why.
export function detailsChanged(draft, saved) {
  if (pendingTown(draft.townText, draft.towns).problem) return true;
  return JSON.stringify(detailsBody(draft)) !== JSON.stringify(detailsBody(detailsDraft(saved)));
}
