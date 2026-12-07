// Quiet hours: the hours of the day when nobody gets a notification. Messages still
// arrive; they are there when the app is opened. The owner sets them for the business,
// and the person who runs a group can add hours for that group. Times are on the
// business's clock, as 24-hour "HH:MM"; an end earlier than the start runs past midnight.

// What the two time boxes start with when nothing is saved yet.
export const DEFAULT_QUIET_START = "20:00";
export const DEFAULT_QUIET_END = "06:00";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// One sentence for every place quiet hours are explained.
export const QUIET_HOURS_MEANING = "No notifications during these hours. Messages still arrive and are there when you open the app.";

// What the form starts with, from what the server has: { enabled, start, end }.
export function quietHoursDraft(saved) {
  return {
    enabled: Boolean(saved?.enabled),
    start: HHMM.test(saved?.start || "") ? saved.start : DEFAULT_QUIET_START,
    end: HHMM.test(saved?.end || "") ? saved.end : DEFAULT_QUIET_END,
  };
}

// Check the form before it is sent. Returns { body } to send, or { error } in the same
// words the server uses. Turned off, the saved hours are kept as they are.
export function checkQuietHours(draft) {
  if (!draft?.enabled) return { body: { enabled: false } };
  const { start, end } = draft;
  if (!start || !end) return { error: "Choose when quiet hours start and end." };
  if (!HHMM.test(start) || !HHMM.test(end)) return { error: "Use 24-hour times such as 20:00." };
  if (start === end) return { error: "Quiet hours cannot start and end at the same time." };
  return { body: { enabled: true, start, end } };
}

// Whether the form differs from what is saved, so Save has something to do.
export function quietHoursChanged(draft, saved) {
  const was = quietHoursDraft(saved);
  if (draft.enabled !== was.enabled) return true;
  return draft.enabled && (draft.start !== was.start || draft.end !== was.end);
}

// "20:00" as people say it: "8:00 PM". "" for anything that is not a time.
export function clockWords(hhmm) {
  if (!HHMM.test(hhmm || "")) return "";
  const hour = Number(hhmm.slice(0, 2));
  return `${hour % 12 || 12}:${hhmm.slice(3)} ${hour < 12 ? "AM" : "PM"}`;
}

// Saved quiet hours in words: "8:00 PM to 6:00 AM the next day", or "" when they are off.
export function quietHoursWords(saved) {
  if (!saved?.enabled) return "";
  const [start, end] = [clockWords(saved.start), clockWords(saved.end)];
  if (!start || !end) return "";
  return `${start} to ${end}${saved.end < saved.start ? " the next day" : ""}`;
}
