// Words for the admin pages (Capleki's own staff) and for the owner's
// Support access card in Settings.
import { formatDateTime, formatMoney } from "./format.js";

const PLAN_NAMES = { solo: "Solo", crew: "Crew", pro: "Pro" };

// For the plan picker: [value, label]. "" is no plan.
export const PLAN_OPTIONS = [["", "No plan"], ...Object.entries(PLAN_NAMES)];

export function planName(plan) {
  return PLAN_NAMES[plan] || "No plan";
}

// "Crew · $19.00 a month (list $59.00)", "Pro · $99.00 a month", or "No plan".
// An agreed price replaces the plan's list price.
export function planLabel(business) {
  const name = planName(business.plan);
  const agreed = business.plan_price_cents;
  const list = business.list_price_cents;
  if (agreed !== null && agreed !== undefined) {
    const beside = Number.isInteger(list) && list !== agreed ? ` (list ${formatMoney(list)})` : "";
    return `${name} · ${formatMoney(agreed)} a month${beside}`;
  }
  return Number.isInteger(list) ? `${name} · ${formatMoney(list)} a month` : name;
}

// How many days support access is allowed for, from its hours: 24 -> "1 day", 168 -> "7 days".
export function accessLength(hours) {
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

// A time from the API (UTC, ISO): "Nov 13, 3:05 PM", with the year when not this year.
// The app's one date-and-time format (utils/format.js). "" for none.
export function formatWhen(iso) {
  return formatDateTime(iso);
}

// A calendar day from the API ("2026-12-31") with its year: "Dec 31, 2026". "" for none.
export function formatDate(day) {
  const [year, month, date] = String(day || "").split("-").map(Number);
  if (!year || !month || !date) return "";
  return new Date(year, month - 1, date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// How long ago a time from the API was: "Today", "Yesterday", "5 days ago", "3 months ago".
// "Never" for none. now: milliseconds, for tests.
export function ago(iso, now = Date.now()) {
  if (!iso) return "Never";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "Never";
  const days = Math.floor((now - then) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 60) return `${days} days ago`;
  if (days < 730) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}

// Whether what was typed is the business's name, capitals and extra spaces aside. For the
// first step of deleting a business; the server checks the same before it deletes.
export function sameName(typed, name) {
  const plain = (value) => String(value ?? "").trim().split(/\s+/).join(" ").toLowerCase();
  return plain(name) !== "" && plain(typed) === plain(name);
}

// What deleting a business removes, one line each, from the server's count of it.
export function deletedThings(summary) {
  const some = (count, one, many) => (count > 0 ? `${count} ${count === 1 ? one : many}` : null);
  return [
    summary.people === 1 ? "1 person (the owner)" : `${summary.people} people (the owner and the crew)`,
    some(summary.clients, "client", "clients"),
    some(summary.jobs, "job, with its notes and hours", "jobs, with their notes and hours"),
    some(summary.quotes, "quote", "quotes"),
    some(summary.invoices, "invoice, with its payments", "invoices, with their payments"),
    some(summary.photos, "photo", "photos"),
    summary.website ? "Its website" : null,
  ].filter(Boolean);
}

// "For 3 days" -> " for 3 days"; nothing -> "".
function trailing(detail) {
  return detail ? ` ${detail.charAt(0).toLowerCase()}${detail.slice(1)}` : "";
}

// Something support gave for free (a comp), from the server's "Comp: Pro plan until
// 2027-01-31" or "Comp: Website permanently": "Support gave you the Pro plan free until
// Jan 31, 2027". Its end, from "Comp ended: Pro plan": "Support ended your free Pro plan".
function compText(event, who, forOwner) {
  const detail = String(event.detail || "");
  if (event.action === "entitlement_ended") {
    const what = detail.replace(/^Comp ended:\s*/, "");
    if (!what) return `${who} ended something given for free`;
    return forOwner ? `${who} ended your free ${what}` : `${who} ended the free ${what}`;
  }
  const match = detail.match(/^Comp:\s*(.+?)\s+(?:until (\d{4}-\d{2}-\d{2})|permanently)$/);
  if (!match) return `${who} gave ${forOwner ? "you " : ""}something for free${detail ? ` (${detail})` : ""}`;
  const [, what, until] = match;
  const how = until ? `until ${formatDate(until)}` : "for good";
  return `${who} gave ${forOwner ? "you " : ""}the ${what} free ${how}`;
}

// One line of the record, in words. forOwner: as the business's owner reads it in
// Settings, where the admin is only ever "Support".
export function eventText(event, forOwner = false) {
  const who = forOwner ? "Support" : event.admin_name || "An admin";
  const owner = forOwner ? "You" : "The owner";
  const account = forOwner ? "your account" : "this business";
  switch (event.action) {
    case "support_access_on":
      return `${owner} turned on support access${trailing(event.detail)}`;
    case "support_access_off":
      return `${owner} turned off support access`;
    case "support_view_started":
      return `${who} started looking at ${account}`;
    case "support_view_ended":
      return `${who} stopped looking at ${account}`;
    case "password_reset_sent":
      return `${who} sent a password reset email${trailing(event.detail)}`;
    case "plan_changed":
      return `${who} changed the plan${event.detail ? `: ${event.detail.replace(" -> ", " to ")}` : ""}`;
    case "site_unpublished":
      return `${who} took ${forOwner ? "your website" : "the website"} down${event.detail ? ` (${event.detail})` : ""}`;
    case "site_allowed":
      return `${who} allowed ${forOwner ? "your website" : "the website"} to be published again${event.detail ? ` (${event.detail})` : ""}`;
    case "site_domain_connected":
      return `${who} connected ${forOwner ? "your website" : "the website"} to its own address${event.detail ? ` (${event.detail})` : ""}`;
    case "site_domain_disconnected":
      return `${who} disconnected ${forOwner ? "your website" : "the website"} from its own address${event.detail ? ` (${event.detail})` : ""}`;
    case "site_domain_released":
      return forOwner
        ? `Your website stopped using its own address${event.detail ? ` (${event.detail})` : ""}`
        : `The owner gave up the website's own address${event.detail ? ` (${event.detail})` : ""}. Remove it at the host`;
    case "business_renamed":
      return `${who} set the business name${event.detail ? `: ${event.detail.replace(" -> ", " to ")}` : ""}`;
    case "entitlement_granted":
    case "entitlement_ended":
      return compText(event, who, forOwner);
    case "business_deleted":
      return `${who} deleted a business for good${event.detail ? `: ${event.detail}` : ""}`;
    case "admin_granted":
      return `Admin rights given${event.detail ? ` to ${event.detail}` : ""}`;
    case "admin_revoked":
      return `Admin rights taken away${event.detail ? ` from ${event.detail}` : ""}`;
    default:
      return event.detail || event.action;
  }
}

// The longest business name (server/schemas.py MAX_BUSINESS_NAME, the owner's own Settings limit).
export const MAX_BUSINESS_NAME = 80;

// Why a business name cannot be saved, or "" when it can. Spaces at either end do not count.
export function businessNameError(name) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return "Enter the business's name.";
  if (trimmed.length > MAX_BUSINESS_NAME) return `Use at most ${MAX_BUSINESS_NAME} characters.`;
  return "";
}

// Where something a business may use came from, in words.
const SOURCE_WORDS = {
  stripe: "paid through Stripe",
  admin_comp: "given free by support",
  trial: "free trial",
  launch_grace: "free while plans launch",
  plan: "part of its plan",
};

const FEATURE_WORDS = { plan_solo: "Solo plan", plan_crew: "Crew plan", plan_pro: "Pro plan", website: "Website" };

const STATE_WORDS = {
  trialing: "On a free trial",
  active: "Active",
  grace: "Payment failed: still open while Stripe tries again",
  read_only: "No plan: read only",
};

// A time from the API as a day with its year: "Jan 31, 2027". "" for none.
function dayOf(iso) {
  return iso ? formatDate(String(iso).slice(0, 10)) : "";
}

// The admin page's read-only Billing card: what the business may use now and why, from
// the server's billing state (routes/admin.py dump_billing). One line each.
export function billingLines(billing) {
  if (!billing) return [];
  const source = SOURCE_WORDS[billing.plan_source];
  const plan = billing.plan ? ` ${planName(billing.plan)} plan${source ? `, ${source}` : ""}.` : "";
  const lines = [`${STATE_WORDS[billing.state] || billing.state}.${plan}`];
  if (billing.state === "trialing" && billing.trial_ends_at) lines.push(`Trial ends ${dayOf(billing.trial_ends_at)}.`);
  if (billing.state === "grace" && billing.grace_ends_at) lines.push(`Grace ends ${dayOf(billing.grace_ends_at)}.`);
  const limit = billing.crew_limit === null || billing.crew_limit === undefined ? "no limit" : `up to ${billing.crew_limit}`;
  lines.push(`Crew: ${billing.active_crew} active, ${limit}.`);
  lines.push(
    billing.website
      ? `Website: yes, ${SOURCE_WORDS[billing.website_source] || billing.website_source}.`
      : "Website: no.",
  );
  if (!billing.billing_enforced) lines.push("Plan limits are not switched on yet, so nothing above is enforced.");
  else if (!billing.website_addon_enforced) lines.push("The Website add-on is not switched on yet, so the website is not enforced.");
  return lines;
}

// One thing the business has or had (a trial, a subscription, a free plan from support).
export function entitlementLine(row) {
  const what = FEATURE_WORDS[row.feature] || row.feature;
  const from = SOURCE_WORDS[row.source] || row.source;
  const parts = [`${what}, ${from}`, `from ${dayOf(row.starts_at)}`];
  if (row.ended_at) parts.push(`ended ${dayOf(row.ended_at)}`);
  else parts.push(row.ends_at ? `until ${dayOf(row.ends_at)}` : "for good");
  if (row.granted_by) parts.push(`by ${row.granted_by}`);
  return parts.join(" · ");
}
