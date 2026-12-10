// Time entries (clocking in and out). The API sends UTC timestamps; these show them in
// the business time zone, and turn them into the wall-clock "YYYY-MM-DDTHH:MM" strings
// that <input type="datetime-local"> uses and the API accepts for owner edits.

const FALLBACK_ZONE = "America/Chicago";

function format(timeZone, options) {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone, ...options });
  } catch {
    return new Intl.DateTimeFormat(undefined, { timeZone: FALLBACK_ZONE, ...options });
  }
}

// "9:02 AM"
export function formatClockTime(iso, timeZone) {
  return format(timeZone, { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

// "Fri, Nov 6"
export function formatEntryDay(iso, timeZone) {
  return format(timeZone, { weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
}

function partsIn(timeZone, date) {
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return partsIn(FALLBACK_ZONE, date);
  }
  return Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
}

// A UTC timestamp as "YYYY-MM-DDTHH:MM" in the business time zone.
export function toWallInput(iso, timeZone) {
  const p = partsIn(timeZone, new Date(iso));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// The business-local day ("YYYY-MM-DD") a UTC timestamp falls on.
export function entryDayKey(iso, timeZone) {
  return toWallInput(iso, timeZone).slice(0, 10);
}

// "2 h 5 min", or "0 min".
export function formatMinutes(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

// Decimal hours for timesheets: 95 minutes is "1.58".
export function formatHours(minutes) {
  return (minutes / 60).toFixed(2);
}

// Minutes on the clock for an open entry, counted from now.
export function liveMinutes(entry, now = Date.now()) {
  if (!entry.open) return entry.minutes;
  return Math.max(0, Math.floor((now - new Date(entry.clock_in_at).getTime()) / 60000));
}

// Monday to Sunday around a "YYYY-MM-DD" day: { start, end }.
export function weekOf(day) {
  const date = new Date(`${day}T00:00:00Z`);
  const offset = (date.getUTCDay() + 6) % 7;
  const monday = new Date(date.getTime() - offset * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);
  return { start: monday.toISOString().slice(0, 10), end: sunday.toISOString().slice(0, 10) };
}

export function shiftDays(day, days) {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);
}

// Pages tell each other when someone clocks in or out, so the "on the clock" bar catches up.
const CLOCK_CHANGED = "cjt:clock-changed";

export function notifyClockChanged() {
  window.dispatchEvent(new Event(CLOCK_CHANGED));
}

export function onClockChanged(handler) {
  window.addEventListener(CLOCK_CHANGED, handler);
  return () => window.removeEventListener(CLOCK_CHANGED, handler);
}

// What to say when "Clock out" in the top bar did not work, or null when the server says
// the person is not on the clock any more (so the bar should just go away).
// No status means the request never got an answer: no signal, or the server was down.
export function clockOutProblem(error) {
  if (error?.status === 409 && error.data?.code === "not_clocked_in") return null;
  // The person switched jobs somewhere else since the bar was drawn; nothing was stopped.
  if (error?.status === 409 && error.data?.code === "clock_changed") {
    return "You are on a different job now. Tap Clock out again to stop it.";
  }
  if (!error?.status) return "No connection. You are still clocked in. Try again.";
  return "Could not clock out. You are still clocked in. Try again.";
}

// The line above, kept with the entry it is about: { entryId, text }, or null. After a
// "clock_changed" answer it is about the entry the person is on now.
export function clockProblemFor(entry, error) {
  const text = clockOutProblem(error);
  if (!text) return null;
  const now = error?.data?.code === "clock_changed" ? error.data.entry : null;
  return { entryId: now?.id ?? entry?.id, text };
}

// The line to show in the bar: only while the bar still shows the entry it was about, so
// an old "Could not clock out" never comes back on a later shift.
export function problemShown(problem, entry) {
  return problem && entry && problem.entryId === entry.id ? problem.text : null;
}

// "this week" only when the week on screen is the current one; an older week is "that week".
export function weekWords(isThisWeek) {
  return isThisWeek ? "this week" : "that week";
}

// How many of these entries were probably never clocked out (open for more than 16 hours,
// as the server marks them). Their hours are still growing, so totals with them are wrong.
export function forgottenClockOuts(entries) {
  return (entries || []).filter((entry) => entry.open && entry.long_open).length;
}

// The line in Totals when the week has forgotten clock-outs, or null. mine: an employee
// looking at their own hours, who cannot edit entries, so they are told what they can do.
export function forgottenClockOutNote(count, mine = false) {
  if (!count) return null;
  if (mine) {
    return "You have been on the clock for more than 16 hours. If you forgot to clock out, clock out now and ask your boss to fix the time.";
  }
  return count === 1
    ? "1 entry was never clocked out and is still counting. Fix it before payroll."
    : `${count} entries were never clocked out and are still counting. Fix them before payroll.`;
}

// "Times are in Central Time (America/Chicago)." for forms that take wall-clock times in
// the business time zone, so an owner somewhere else knows which clock is meant.
export function zoneHint(timeZone) {
  const zone = timeZone || FALLBACK_ZONE;
  let name = "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" }).formatToParts(new Date());
    name = parts.find((part) => part.type === "timeZoneName")?.value || "";
  } catch {
    // An unknown zone or an old browser: the zone's own name still says it.
  }
  return name && name !== zone ? `Times are in ${name} (${zone}).` : `Times are in ${zone}.`;
}

// What the clock button on a job does for the person looking, from GET /api/jobs/:id/time:
// "out" (on the clock here), "switch" (on the clock on another job), "in", or null when
// the job cannot be clocked in to (completed or cancelled).
export function clockChoice(data, jobId) {
  const open = data?.my_open_entry;
  if (open && open.job_id === jobId) return "out";
  if (!data?.can_clock_in) return null;
  return open ? "switch" : "in";
}

// Who time can be added for: the job's crew first, then everyone else who is active (by
// name), then the owner. crew may be empty (Timesheets has no job yet).
export function addTimePeople(crew, employees, owner) {
  const onJob = crew || [];
  const taken = new Set(onJob.map((person) => person.id));
  const others = (employees || [])
    .filter((person) => person.is_active !== false && !taken.has(person.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const all = [...onJob, ...others];
  if (owner && !all.some((person) => person.id === owner.id)) all.push({ id: owner.id, username: owner.username, name: owner.name });
  return all;
}

// The jobs on one business day ("YYYY-MM-DD"), as choices for adding time from Timesheets.
// schedule: the answer of GET /api/schedule for that day (which also holds the day before).
export function jobChoices(schedule, day) {
  return (schedule?.jobs || [])
    .filter((job) => job.date === day)
    .map((job) => ({ id: job.id, label: [job.service_type, job.client_name].filter(Boolean).join(" · ") }));
}
