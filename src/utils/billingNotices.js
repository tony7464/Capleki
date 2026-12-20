// What the upgrade prompts and reminders say (Phase B of the upgrade plan): the trial, crew
// usage, the website, and a failed or ending payment. Plain functions, so they can be tested
// without a browser. billing: GET /api/billing. Each answers null when there is nothing to say.
//
// BILLING_ENFORCED and WEBSITE_ADDON_ENFORCED are still off, so nothing here says a business
// cannot do something. The words are nudges, and stay true while the flags are off.

import { billingDate, isSubscribed, upgradeLink } from "./billing.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// Whole days from now until a date, rounded up: 0 once it has passed. null without a date.
export function daysUntil(iso, now = Date.now()) {
  if (!iso) return null;
  const left = new Date(iso).getTime() - now;
  if (Number.isNaN(left)) return null;
  return Math.max(0, Math.ceil(left / DAY_MS));
}

function daysWord(days) {
  return days === 1 ? "1 day" : `${days} days`;
}

function planName(id) {
  return id ? id.charAt(0).toUpperCase() + id.slice(1) : "";
}

function comped(access) {
  return access?.plan_source === "admin_comp" || access?.plan_source === "launch_grace";
}

// The trial, or a trial that ended with no plan. place: "shell" (a slim banner) or "dashboard".
// In the shell it only shows in the last 7 days of the trial, so it does not nag from day one.
export function trialNotice(billing, { place = "dashboard", now = Date.now(), formatDate = billingDate } = {}) {
  if (!billing) return null;
  const { access, account } = billing;
  if (isSubscribed(account) || comped(access)) return null;
  const link = upgradeLink();
  if (access.state === "trialing") {
    const days = daysUntil(access.trial_ends_at, now);
    if (place === "shell" && (days === null || days > 7)) return null;
    const end = formatDate(access.trial_ends_at);
    const soon = days !== null && days <= 3;
    const text = end
      ? `Your free trial runs until ${end}${days !== null ? ` (${days === 0 ? "today" : `${daysWord(days)} left`})` : ""}. Pick a plan to keep everything running without a break.`
      : "You are in your free trial. Pick a plan whenever you are ready.";
    return { key: `trial:${access.trial_ends_at || ""}:${soon ? "soon" : "week"}`, tone: soon ? "warning" : "info", text, action: "See plans", to: link, dismissible: true };
  }
  if (access.state === "read_only" || account?.status === "canceled") {
    return {
      key: "trial:ended",
      tone: "warning",
      text: "Your free trial has ended and you have no plan yet. Choose a plan to keep your subscription up to date.",
      action: "Choose a plan",
      to: link,
      dismissible: true,
    };
  }
  return null;
}

// A failed payment or a subscription set to end. These lead to Settings, where Manage billing
// opens Stripe for the card or to keep the subscription going.
export function paymentNotice(billing, { formatDate = billingDate } = {}) {
  if (!billing) return null;
  const { access, account } = billing;
  if (!isSubscribed(account)) return null;
  if (account.status === "past_due" || account.status === "unpaid") {
    const until = formatDate(access.grace_ends_at);
    return {
      key: `payment-failed:${access.grace_ends_at || ""}`,
      tone: "danger",
      text: `Your last payment did not go through. Update your card in Manage billing${until ? ` by ${until}` : ""}.`,
      action: "Go to billing",
      to: "/settings#plan",
      dismissible: false,
    };
  }
  if (account.cancel_at_period_end) {
    const end = formatDate(account.current_period_end);
    return {
      key: `ending:${account.current_period_end || ""}`,
      tone: "warning",
      text: `Your subscription is set to end${end ? ` on ${end}` : " when the time you paid for runs out"}. You can keep it going in Manage billing.`,
      action: "Go to billing",
      to: "/settings#plan",
      dismissible: true,
    };
  }
  return null;
}

// The plan whose crew limit applies, or null when none does (the trial, no plan, unlimited).
function crewPlan(billing) {
  const { access } = billing;
  if (!access?.plan || access.crew_limit === null || access.crew_limit === undefined) return null;
  if (!["active", "grace"].includes(access.state)) return null;
  return access;
}

// Crew usage: "You have 2 of 2 crew on Solo." With a prompt when close to or at the limit.
// always: show the usage line even when far from the limit (the Crew page and Settings).
export function crewNotice(billing, { always = false } = {}) {
  if (!billing) return null;
  const access = crewPlan(billing);
  if (!access) return null;
  const used = billing.active_crew ?? 0;
  const limit = access.crew_limit;
  const plan = planName(access.plan);
  const usage = `You have ${used} of ${limit} crew on ${plan}.`;
  const next = access.plan === "solo" ? "crew" : access.plan === "crew" ? "pro" : null;
  const close = used >= limit - 1;
  if (!close || !next) {
    return always ? { key: "crew", tone: "neutral", text: usage, action: null, to: null } : null;
  }
  const nextName = planName(next);
  const room = next === "crew" ? "Crew lets you add up to 10." : "Pro has no crew limit.";
  const text =
    used >= limit
      ? `${usage} ${nextName} gives you room for more crew.`
      : `${usage} ${room}`;
  return { key: "crew", tone: used >= limit ? "warning" : "info", text, action: `See ${nextName}`, to: upgradeLink({ plan: next }) };
}

// The website, in the builder. site: GET /api/site's site, or null before there is one.
export function websiteNotice(billing, site, { now = Date.now(), formatDate = billingDate } = {}) {
  if (!billing) return null;
  const { access } = billing;
  const end = formatDate(access.website_trial_ends_at);
  if (access.website && access.website_source === "trial") {
    const days = daysUntil(access.website_trial_ends_at, now);
    return {
      key: "website-trial",
      tone: days !== null && days <= 3 ? "warning" : "info",
      text: `Your free website trial runs until ${end || "its end"}${days !== null ? ` (${days === 0 ? "ends today" : `${daysWord(days)} left`})` : ""}. Add the Website or upgrade to Pro to keep your site live after that.`,
      action: "See website options",
      to: upgradeLink({ website: true }),
    };
  }
  if (access.website) return null;
  // No website: the signup trial is over, or the website trial ran out.
  if (access.website_trial_ends_at && end) {
    return {
      key: "website-trial-ended",
      tone: "info",
      text: `Your free website trial ended on ${end}. Your site stays built. Add the Website ($15 a month) or upgrade to Pro to keep it live.`,
      action: "See website options",
      to: upgradeLink({ website: true }),
    };
  }
  if (site?.published) {
    return {
      key: "website-offer",
      tone: "info",
      text: "Your own business website is $15 a month, or included in Pro.",
      action: "See website options",
      to: upgradeLink({ website: true }),
    };
  }
  return {
    key: "website-offer",
    tone: "info",
    text: "Publishing your site starts a free 14-day website trial. After that, your own business website is $15 a month, or included in Pro.",
    action: "See website options",
    to: upgradeLink({ plan: "pro", website: true }),
  };
}

// Whether a dismissible notice was dismissed on this device. storage: localStorage.
export function isDismissed(storage, key) {
  try {
    return storage?.getItem(`capleki:notice:${key}`) === "1";
  } catch {
    return false;
  }
}

export function dismiss(storage, key) {
  try {
    storage?.setItem(`capleki:notice:${key}`, "1");
  } catch {
    // Storage is off; it is hidden until the next visit.
  }
}

// The plan above this one, which has a higher daily text cap. Pro has the highest, and the
// signup trial already has Pro's, so neither gets a link. null when there is none.
export function nextTextPlan(billing) {
  if (!billing) return null;
  const { access, account } = billing;
  if (access?.state === "trialing" && !isSubscribed(account)) return null;
  const plan = isSubscribed(account) ? account.plan : access?.plan;
  if (plan === "solo") return "crew";
  if (plan === "crew") return "pro";
  return null;
}

// Texts used in the last 24 hours, for the Settings summary.
export function textsUsageLine(billing) {
  if (!billing || billing.texts_daily_limit === undefined || billing.texts_daily_limit === null) return null;
  return `${billing.texts_today ?? 0} of ${billing.texts_daily_limit} customer texts used in the last 24 hours.`;
}

// At confirm time, when a change waiting for the period end moves to a plan with a lower
// daily text cap. preview: POST /api/billing/preview. null when the cap does not drop.
export function downgradeCapNote(preview, currentPlan, formatDate = billingDate) {
  if (!preview || preview.when !== "period_end") return null;
  const caps = TEXT_CAPS;
  const from = caps[currentPlan];
  const to = caps[preview.plan];
  if (!from || !to || to >= from) return null;
  const when = formatDate(preview.effective_at);
  return (
    `Starting ${when ? `on ${when}` : "when the time you paid for ends"}, your daily text limit will be ${to}. ` +
    "Texts you already sent are kept. If a day goes over, new texts wait until there is room, or you can email instead."
  );
}

// Daily text caps per plan, the same as textsPerDay in config/plans.json (a test checks).
export const TEXT_CAPS = { solo: 75, crew: 200, pro: 500 };
