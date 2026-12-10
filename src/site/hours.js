// Opening hours and towns served, for the Hours and ServiceArea blocks of a business's website.
//
// Hours come as the server keeps them (Settings, Business details; see
// server/business_profile.py): { mon: [{ open: "08:00", close: "17:00" }], ..., sun: [] },
// 24-hour times on the business's own clock, at most two sets a day, an empty list for a
// closed day. "Open now" is worked out here, in the visitor's browser, with the business's
// time zone (Intl), so a page can be cached and still say the right thing.

import { minutesOf } from "../utils/format.js";

// Where Settings, Business details is, for the editor's hints and help. Links to it open in
// a new tab, so the page being edited stays as it is.
export const BUSINESS_DETAILS = "/settings#business-details";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_NAMES = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const DAY_SHORT = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// A week as the server keeps it, tidied, or null when it holds no hours at all. Anything
// that is not a set of hours is left out, so a page never shows made-up or broken times.
export function readWeek(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const week = {};
  let any = false;
  for (const day of DAYS) {
    const ranges = Array.isArray(value[day]) ? value[day] : [];
    week[day] = ranges
      .filter((range) => range && HHMM.test(range.open) && HHMM.test(range.close) && range.close > range.open)
      .map((range) => ({ open: range.open, close: range.close }))
      .sort((a, b) => (a.open < b.open ? -1 : 1));
    if (week[day].length) any = true;
  }
  return any ? week : null;
}

// "08:00" -> "8:00 AM", "12:30" -> "12:30 PM", "00:00" -> "12:00 AM".
export function timeText(time) {
  const hours = Number(time.slice(0, 2));
  const half = hours < 12 ? "AM" : "PM";
  return `${hours % 12 || 12}:${time.slice(3)} ${half}`;
}

function dayTimes(ranges) {
  return ranges.length ? ranges.map((range) => `${timeText(range.open)} to ${timeText(range.close)}`).join(", ") : "Closed";
}

// The week as lines to show, Monday first. Days next to each other with the same hours
// share a line: [{ days: "Monday to Friday", times: "8:00 AM to 5:00 PM" }, ...].
export function weekRows(week) {
  const rows = [];
  for (const day of DAYS) {
    const times = dayTimes(week[day]);
    const last = rows[rows.length - 1];
    if (last && last.times === times) last.to = day;
    else rows.push({ from: day, to: day, times });
  }
  return rows.map(({ from, to, times }) => {
    const span = DAYS.indexOf(to) - DAYS.indexOf(from);
    const days = span === 0 ? DAY_NAMES[from] : `${DAY_NAMES[from]} ${span === 1 ? "and" : "to"} ${DAY_NAMES[to]}`;
    return { days, times };
  });
}

const clocks = new Map();

// The day ("mon"...) and the minute of that day it is now on the clock of timeZone, or null
// when timeZone is not one the browser knows.
export function clockIn(timeZone, now = new Date()) {
  let clock = clocks.get(timeZone);
  if (!clock) {
    try {
      clock = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    } catch {
      return null;
    }
    clocks.set(timeZone, clock);
  }
  const parts = Object.fromEntries(clock.formatToParts(now).map((part) => [part.type, part.value]));
  const day = DAYS.find((key) => DAY_SHORT[key] === parts.weekday);
  if (!day) return null;
  return { day, minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute) };
}

// Whether the business is open now, by its own clock: { open: true }, or { open: false,
// day, time, inDays } for when it next opens (inDays 0 is later today), or { open: false }
// when it never opens. null when that cannot be known (no hours, or an unknown time zone).
export function openState(week, timeZone, now = new Date()) {
  if (!week) return null;
  const clock = clockIn(timeZone, now);
  if (!clock) return null;
  const today = week[clock.day] || [];
  if (today.some((range) => minutesOf(range.open) <= clock.minutes && clock.minutes < minutesOf(range.close))) {
    return { open: true };
  }
  const later = today.find((range) => minutesOf(range.open) > clock.minutes);
  if (later) return { open: false, day: clock.day, time: later.open, inDays: 0 };
  const start = DAYS.indexOf(clock.day);
  for (let inDays = 1; inDays <= 7; inDays += 1) {
    const day = DAYS[(start + inDays) % 7];
    if (week[day]?.length) return { open: false, day, time: week[day][0].open, inDays };
  }
  return { open: false };
}

// The words for openState: "Open now", "Closed now. Opens Tue at 8:00 AM".
export function openWords(state) {
  if (!state) return "";
  if (state.open) return "Open now";
  if (!state.time) return "Closed now";
  const when = state.inDays === 0 ? "today" : state.inDays === 7 ? `next ${DAY_SHORT[state.day]}` : DAY_SHORT[state.day];
  return `Closed now. Opens ${when} at ${timeText(state.time)}`;
}

// The time zone's everyday name, such as "Central Time". "" when it has none here.
export function zoneName(timeZone, now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longGeneric" }).formatToParts(now);
    return parts.find((part) => part.type === "timeZoneName")?.value || "";
  } catch {
    return "";
  }
}

// The visitor's own time zone, or "" when the browser does not say.
export function visitorZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

// --- What the two blocks show -----------------------------------------------------------

// What an Hours block shows: { week } from Business details, { text } typed in the block,
// or null for nothing. site.business is there only when the page reads it (the server
// sends it then).
export function hoursShown({ source, custom }, site) {
  if (source === "custom") {
    return typeof custom === "string" && custom.trim() ? { text: custom } : null;
  }
  const week = readWeek(site?.business?.hours);
  return week ? { week } : null;
}

// The town names a ServiceArea block shows, from Business details or typed in the block.
export function townsShown({ source, towns }, site) {
  const names =
    source === "custom"
      ? (Array.isArray(towns) ? towns : []).map((town) => (town && typeof town.name === "string" ? town.name : ""))
      : Array.isArray(site?.business?.towns)
        ? site.business.towns
        : [];
  return names.filter((name) => typeof name === "string" && name.trim()).map((name) => name.trim());
}

// A web map's search for a town: a plain link, so no map code loads on the page.
export function mapLink(town, region) {
  const place = [town, region].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

function isBlocks(value) {
  return Array.isArray(value) && value.length > 0 && value.every((entry) => entry && typeof entry === "object" && "type" in entry);
}

// The Hours and ServiceArea blocks of a page, columns included, as { type, props }.
export function businessBlocks(content, found = []) {
  for (const block of Array.isArray(content) ? content : []) {
    if (!block || typeof block !== "object") continue;
    const props = block.props && typeof block.props === "object" ? block.props : {};
    if (block.type === "Hours" || block.type === "ServiceArea") found.push({ type: block.type, props });
    for (const value of Object.values(props)) if (isBlocks(value)) businessBlocks(value, found);
  }
  return found;
}

// Which of the Contact block's lines another block on the page already shows: { hours, area }.
// Only a block that shows something counts, so the Contact block's words never go missing
// for a block that shows nothing.
export function pageCovers(blocks, site) {
  const list = Array.isArray(blocks) ? blocks : [];
  return {
    hours: list.some((block) => block.type === "Hours" && hoursShown(block.props, site)),
    area: list.some((block) => block.type === "ServiceArea" && townsShown(block.props, site).length > 0),
  };
}
