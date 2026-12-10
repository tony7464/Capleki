// Small rules for the Jobs list, a job's page and the schedule, kept as plain functions so
// they can be tested without a browser.
import { STATUSES, formatDay, formatTime, statusLabel } from "./format.js";

// ---- The Jobs list: which dates it shows ----

// [value, label] for the When picker. The list opens on Upcoming: today's jobs first.
export const WHEN_OPTIONS = [
  ["upcoming", "Upcoming"],
  ["past", "Past"],
  ["", "All dates"],
];
export const DEFAULT_WHEN = "upcoming";

// The query for GET /api/jobs from the three pickers and the search box. "" means "any".
export function jobsQuery({ when = DEFAULT_WHEN, status = "", paid = "", q = "" } = {}) {
  const search = q.trim();
  return [
    when && `when=${when}`,
    status && `status=${status}`,
    paid && `paid=${paid}`,
    search && `q=${encodeURIComponent(search)}`,
  ]
    .filter(Boolean)
    .join("&");
}

// [value, label] for the Status pills.
export const JOB_STATUS_FILTERS = [["", "All"], ...STATUSES.map((status) => [status, statusLabel(status)])];

// What the page says about the order it is in.
export function jobsOrderNote(when) {
  if (when === "upcoming") return "Today and later, soonest first.";
  if (when === "past") return "Before today, most recent first.";
  return "Every job in your business, oldest first.";
}

// What an empty list says. filtered: a Status or Paid filter, or a search, is on.
export function jobsEmptyNote(when, filtered) {
  if (filtered) return "No jobs match these filters.";
  if (when === "upcoming") return "No upcoming jobs. Any earlier jobs are under Past.";
  if (when === "past") return "No past jobs yet.";
  return "No jobs yet.";
}

// ---- A job that was added but could not be set to repeat ----

// createJob (utils/series.js) throws this: the job exists, so the form must close and never
// be sent again. job: the job that was made.
export function repeatFailedError(job, cause) {
  const error = new Error(`The job was added, but it could not be set to repeat: ${cause?.message || "something went wrong."}`);
  error.status = cause?.status;
  error.job = job;
  return error;
}

// The job such an error carries, or null for any other failure (nothing was made).
export function madeWithoutRepeat(error) {
  return error?.job?.id ? error.job : null;
}

// The message for the page: the job is there, it does not repeat, and where to fix that.
export function repeatFailedNote(error) {
  return `${error.message} It is on the schedule once. Open the job to make it repeat.`;
}

// ---- Ticks on a checklist or a materials list ----

// The list with one item's tick set, and its count worked out again from the items.
// field: "done" or "got" (the item's tick, and also the list's count of ticked items).
export function withTick(list, id, field, value) {
  if (!list) return list;
  const items = list.items.map((item) => (item.id === id ? { ...item, [field]: value } : item));
  return { ...list, items, [field]: items.filter((item) => item[field]).length };
}

// ---- The Edit job form ----

// The form is made again whenever one of these changes on the job, so it never shows (and
// then saves) values from before a change made elsewhere, such as an edit to the series.
export function jobFormKey(job) {
  return [
    job.id,
    job.status,
    job.paid,
    job.invoice?.status,
    job.date,
    job.time,
    job.duration_minutes,
    (job.assignees || []).map((person) => person.id).join(","),
    job.price_cents,
    job.service_type,
    job.notes ?? "",
    job.client_id,
  ].join("|");
}

// ---- Where "back" from a job goes ----

// Links to a job pass state={{ back: { to, label } }} so its back link returns there.
export function backState(to, label) {
  return { back: { to, label } };
}

// The back link for a job page: where the person came from when that was said (and is a
// page of this app), or the list this page belongs to.
export function jobBack(state, fallback) {
  const back = state?.back;
  const ok =
    back &&
    typeof back.to === "string" &&
    /^\/(?!\/)/.test(back.to) &&
    typeof back.label === "string" &&
    back.label.trim() !== "";
  return ok ? { to: back.to, label: back.label } : fallback;
}

// ---- The schedule ----

// A lead (an employee with client access) may open any estimate visit in the business, as
// well as the jobs they are on. Mirrors job_visible_to on the server.
export function scheduleJobPath(job, { owner, lead, selfId }) {
  if (owner) return `/jobs/${job.id}`;
  const mine = (job.assignees || []).some((person) => person.id === selfId);
  return mine || (lead && job.kind === "estimate") ? `/my-jobs/${job.id}` : null;
}

// A tap on a touch screen. A mouse click on the calendar is already handled as a selection.
export function isTouchTap(jsEvent) {
  return typeof jsEvent?.type === "string" && jsEvent.type.startsWith("touch");
}

// A press-and-hold on a phone reports both a selection and a tap. Lets one through and
// drops any other within gapMs.
export function oncePerMoment(gapMs = 500, now = () => Date.now()) {
  let last = -Infinity;
  return () => {
    const time = now();
    if (time - last < gapMs) return false;
    last = time;
    return true;
  };
}

// The line under the calendar. touch: the screen is used with a finger.
export function scheduleHint({ owner, page, phone, touch }) {
  if (!owner) return "Read-only. Only the owner adds or moves jobs. Prices are not shown.";
  const add = touch ? "Tap an empty time to schedule a job" : "Click an empty time to schedule a job";
  const open = touch ? "Tap a job to open or delete it." : "Click a job to open or delete it.";
  if (page) {
    const drag = touch ? "Press and hold a job" : "Drag a job";
    return `${add}; in Team, the column picks who does it. ${drag} in ${phone ? "Day" : "Day or Week"} to move it. ${open}`;
  }
  const move = touch
    ? "Press and hold a job to move it."
    : "Drag a job to move it, or drag its bottom edge to change its length.";
  return `${add}. ${move} ${open}`;
}

// ---- On my way ----

// Shown when the business has not turned that channel on, so nothing reached the client.
export const NOT_DELIVERED = {
  sms: "Texting is not turned on for this business yet, so the client did not get this. Call them instead.",
  email: "Email is not turned on for this business yet, so the client did not get this. Call them instead.",
};

// "2:15 PM", or "Dec 8, 2:15 PM" when that was not today (with the year when it differs).
export function lastToldStamp(iso, now = new Date(), locale = undefined) {
  const at = new Date(iso);
  const time = at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const sameDay =
    at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate();
  if (sameDay) return time;
  const day = at.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `${day}, ${time}`;
}

// ---- The shopping list ----

// The list as text to share. got: { itemId: true } for items ticked on this screen; they
// are left out, and so is a job with nothing left to pick up.
export function shoppingListText(body, got = {}) {
  const lines = ["Shopping list"];
  for (const group of body.jobs) {
    const items = group.items.filter((item) => !got[item.id]);
    if (!items.length) continue;
    const { job } = group;
    lines.push("", `${job.client_name}: ${job.service_type}, ${formatDay(job.date)} ${formatTime(job.time)}`);
    for (const item of items) {
      const extra = [item.quantity, item.note, item.kind === "tool" && "tool"].filter(Boolean).join(", ");
      lines.push(`- ${item.name}${extra ? ` (${extra})` : ""}`);
    }
  }
  if (lines.length === 1) lines.push("", "Everything is picked up.");
  return lines.join("\n");
}

// ---- A recurring series ----

// What the series card says about one-off changes. A series edit copies each thing it
// changes onto every upcoming visit nobody has started, over any one-off change there.
export const SERIES_RULE =
  "A change to one visit changes only that visit. Editing the series changes every upcoming visit nobody has started, " +
  "and what you change there replaces a one-off change to the same thing on those visits.";

// The Jobs list's status and search, kept in the address (?status= and ?q=) like Invoices,
// so a reload, Back from a job, or a shared link keeps them. A status that is not one of
// the list's choices is ignored.
export function jobsListFilter(params) {
  const raw = params.get("status") || "";
  const status = JOB_STATUS_FILTERS.some(([value]) => value === raw) ? raw : "";
  return { status, q: (params.get("q") || "").trim() };
}

// params with name set to value, or taken out when value is empty. The rest (?new, ?client)
// are kept as they are.
export function withParam(params, name, value) {
  const next = new URLSearchParams(params);
  if (value) next.set(name, value);
  else next.delete(name);
  return next;
}

// params without the new-job form's ?new and ?client: what is left once the form closes.
export function withoutNewJob(params) {
  return withParam(withParam(params, "new", ""), "client", "");
}
