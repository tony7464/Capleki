// Estimate visits: free visits (Job.kind "estimate") to look at the work and quote it.
import { formatMoney } from "./format.js";

// The quote's total on the visit card, written as money is everywhere else ("$12,500.00"),
// or "" when there is none to show: a draft, or someone who does not see prices (the
// server leaves the total out for them).
export function visitQuoteTotal(quote) {
  if (!quote || quote.status === "draft" || !Number.isInteger(quote.total_cents)) return "";
  return formatMoney(quote.total_cents);
}

export function isEstimate(job) {
  return job?.kind === "estimate";
}

function minutesOf(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

// The jobs on the same day that overlap [time, time + minutes), among those with any of
// the people in crewIds (or every job when crewIds is empty). Cancelled jobs never count.
export function overlaps(jobs, { date, time, minutes, crewIds = [], skipId = null }) {
  if (!date || !time) return [];
  const start = minutesOf(time);
  const end = start + minutes;
  const crew = new Set(crewIds);
  return jobs.filter((job) => {
    if (job.id === skipId || job.status === "cancelled" || job.date !== date) return false;
    if (crew.size && !job.assignees.some((person) => crew.has(person.id))) return false;
    const jobStart = minutesOf(job.time);
    const jobEnd = jobStart + (job.duration_minutes ?? 60);
    return jobStart < end && start < jobEnd;
  });
}

// What to send to cancel a visit. tell: whether the customer gets the cancellation text
// and email (the tick box in the confirmation). The server sends nothing with notify false.
export function cancelVisitBody(tell) {
  return { status: "cancelled", notify: Boolean(tell) };
}

// How this customer can be told about a cancelled visit, from the channels the server
// reports ({ sms, email }, each "ok" or why not): "by text and email", "by text",
// "by email", or null when there is no way to reach them. Not known yet: undefined.
export function tellWays(channels) {
  if (!channels) return undefined;
  const text = channels.sms === "ok";
  const email = channels.email === "ok";
  if (text && email) return "by text and email";
  if (text) return "by text";
  return email ? "by email" : null;
}

// The line under "Cancel this visit?". It only promises what can really be sent.
export function cancelQuestion(channels, tell) {
  const ways = tellWays(channels);
  if (ways === null) return "We have no way to reach this customer. Let them know yourself.";
  if (!tell) return "The customer will not be told. Let them know yourself.";
  if (ways === undefined) return "We will text or email the customer if we can.";
  return `The customer will be told ${ways} that it is cancelled.`;
}

// What to say once the visit is cancelled, from what the server says it sent
// ({ sms, email }, each "queued" or why it was left out). Nothing given: nothing was sent.
export function cancelledNotice(messages) {
  const text = messages?.sms === "queued";
  const email = messages?.email === "queued";
  if (text && email) return "The visit is cancelled. The customer was told by text and email.";
  if (text) return "The visit is cancelled. The customer was told by text.";
  if (email) return "The visit is cancelled. The customer was told by email.";
  return "The visit is cancelled. Nothing was sent to the customer. Let them know yourself.";
}
