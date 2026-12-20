// The owner's subscription, as Settings shows it (GET /api/billing; server/billing_stripe.py).
// Plain functions, so they can be tested without a browser. Plans come from config/plans.js.

// The Website add-on, in dollars a month. A year is the same months-free deal as the plans.
export const WEBSITE_ADDON_MONTHLY = 15;

export const INTERVALS = [
  { id: "month", label: "Monthly" },
  { id: "year", label: "Yearly" },
];

// The Website on a plan's card on the pricing page. plan: one of config/plans.js's.
export function websiteLine(plan) {
  return plan.id === "pro" ? "Your website included" : `Your website: +$${WEBSITE_ADDON_MONTHLY} a month`;
}

// The plan and billing period picked on the pricing page, kept on this device from sign-up
// until the owner chooses a plan in Settings, where it is the starting choice.
// storage: localStorage, or anything with the same getItem, setItem and removeItem.
export const PICKED_PLAN_KEY = "capleki:plan";

export function rememberPickedPlan(storage, planId, yearly) {
  try {
    storage?.setItem(PICKED_PLAN_KEY, JSON.stringify({ plan: planId, yearly: Boolean(yearly) }));
  } catch {
    // Storage is off; the plan is picked again in Settings.
  }
}

// The picked plan as a choice for the billing card, or null. knownPlan(id): whether id is a plan.
export function pickedPlan(storage, knownPlan) {
  try {
    const saved = JSON.parse(storage?.getItem(PICKED_PLAN_KEY) || "null");
    if (!saved || !knownPlan(saved.plan)) return null;
    return cleanChoice({ plan: saved.plan, interval: saved.yearly ? "year" : "month", website: false });
  } catch {
    return null;
  }
}

export function forgetPickedPlan(storage) {
  try {
    storage?.removeItem(PICKED_PLAN_KEY);
  } catch {
    // Nothing to do.
  }
}

// Stripe's statuses for a subscription that still stands. Anything else: none, or ended.
const SUBSCRIBED = ["active", "trialing", "past_due", "unpaid", "paused"];

export function isSubscribed(account) {
  return Boolean(account?.has_subscription) && SUBSCRIBED.includes(account.status);
}

// Pro includes the website, so it never carries the add-on.
export function cleanChoice({ plan, interval, website }) {
  return { plan, interval, website: plan === "pro" ? false : Boolean(website) };
}

export function choiceOf(account, fallback = { plan: "crew", interval: "month", website: false }) {
  if (!account?.plan || !account?.interval) return cleanChoice(fallback);
  return cleanChoice({ plan: account.plan, interval: account.interval, website: account.website });
}

export function sameChoice(a, b) {
  const one = cleanChoice(a);
  const two = cleanChoice(b);
  return one.plan === two.plan && one.interval === two.interval && one.website === two.website;
}

// What a choice costs each month or year, in whole dollars. plan: one of config/plans.js's.
export function choicePrice(plan, interval, website, annualMonthsFree = 2) {
  const monthly = plan.monthly + (website && plan.id !== "pro" ? WEBSITE_ADDON_MONTHLY : 0);
  return interval === "year" ? monthly * (12 - annualMonthsFree) : monthly;
}

export function priceLabel(dollars, interval) {
  return `$${dollars.toLocaleString("en-US")} a ${interval === "year" ? "year" : "month"}`;
}

export function billingDate(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function planName(id) {
  return id ? id.charAt(0).toUpperCase() + id.slice(1) : "";
}

// "Crew, monthly, with the Website"
export function choiceLabel(choice) {
  const { plan, interval, website } = cleanChoice(choice);
  const parts = [planName(plan), interval === "year" ? "yearly" : "monthly"];
  if (website) parts.push("with the Website");
  if (plan === "pro") parts.push("website included");
  return parts.join(", ");
}

// The badge by the card's title: what the business has right now.
export function statusBadge(billing) {
  const { access, account } = billing;
  if (isSubscribed(account)) {
    if (account.status === "past_due" || account.status === "unpaid") return { tone: "danger", label: "Payment failed" };
    if (account.status === "paused") return { tone: "warning", label: "Paused" };
    if (account.cancel_at_period_end) return { tone: "warning", label: "Ending" };
    return { tone: "success", label: `${planName(account.plan)} plan` };
  }
  if (access.plan_source === "admin_comp" || access.plan_source === "launch_grace") {
    return { tone: "success", label: `${planName(access.plan)} plan` };
  }
  if (access.state === "trialing") return { tone: "primary", label: "Free trial" };
  return { tone: "neutral", label: "No plan" };
}

// One or two plain sentences under the badge.
export function statusLines(billing, formatDate = billingDate) {
  const { access, account } = billing;
  const lines = [];
  if (isSubscribed(account)) {
    lines.push(`You are on ${choiceLabel(choiceOf(account))}.`);
    const end = formatDate(account.current_period_end);
    if (account.status === "past_due" || account.status === "unpaid") {
      const until = formatDate(access.grace_ends_at);
      lines.push(
        `Your last payment did not go through. Update your card in Manage billing${until ? ` by ${until}` : ""}.`,
      );
    } else if (account.cancel_at_period_end) {
      lines.push(end ? `Your subscription ends on ${end}. You can keep it going in Manage billing.` : "Your subscription is set to end.");
    } else if (end) {
      lines.push(`It renews on ${end}.`);
    }
    return lines;
  }
  if (access.plan_source === "admin_comp" || access.plan_source === "launch_grace") {
    lines.push(`You have the ${planName(access.plan)} plan, and you are not being charged for it.`);
  } else if (access.state === "trialing") {
    const end = formatDate(access.trial_ends_at);
    lines.push(end ? `Your free trial runs until ${end}. No card is needed until you choose a plan.` : "You are in your free trial.");
  } else if (account.status === "canceled") {
    lines.push("Your subscription has ended. Choose a plan to start again.");
  } else {
    lines.push("You have no plan yet. Choose one below.");
  }
  return lines;
}

export function pendingLine(pending, formatDate = billingDate) {
  if (!pending) return null;
  const when = formatDate(pending.effective_at);
  return `Changing to ${choiceLabel(pending)}${when ? ` on ${when}` : " when the time you paid for ends"}.`;
}

// What a previewed change will do (POST /api/billing/preview), in words. money: cents to text.
export function previewLine(preview, money, formatDate = billingDate) {
  if (preview.when === "now") {
    return `Starts now. You pay ${money(preview.amount_due)} today for the rest of this period; any time you already paid for is taken off.`;
  }
  if (preview.when === "keep") {
    return "This keeps the plan you have now and drops the change that was waiting. Nothing is charged.";
  }
  const when = formatDate(preview.effective_at);
  return `Starts ${when ? `on ${when}` : "when the time you paid for ends"}. Nothing is charged today, and you keep what you have until then.`;
}

// Where Stripe sends the owner back to, as /settings?billing=…
export const RETURN_MESSAGES = {
  success: ["success", "Thanks! Your subscription is being set up. The plan below is what Stripe reports now."],
  cancelled: ["info", "Checkout was cancelled. Nothing was charged."],
  portal: ["info", "Back from Stripe. The plan below is what Stripe reports now."],
};

// The server's message for a failed billing call, or null to show the error the usual way.
export function billingErrorText(error) {
  const messages = error?.data?.errors?.billing;
  return messages ? [].concat(messages).join(" ") : null;
}

// ---- The compare/upgrade panel (Phase A of the upgrade plan) ----
//
// Settings keeps the short "Your plan" summary; the panel is where a plan is chosen or
// changed. These are its plain helpers: what each card offers, how a change compares with
// the plan the business has now, and the deep link /settings?upgrade=1 that later prompts
// (trial, crew, website, text limit) use to open the panel with a plan already picked.

export const PLAN_ORDER = ["solo", "crew", "pro"];

function rank(plan) {
  return PLAN_ORDER.indexOf(plan);
}

function hasWebsite(choice) {
  return choice.plan === "pro" || Boolean(choice.website);
}

// "same", "up", "down" or "mixed", from one choice to another. The same rule as the server
// (direction in server/billing_stripe.py): a higher plan, yearly instead of monthly, or adding
// the website is up; the opposite is down; one of each at once is mixed.
export function changeDirection(current, target) {
  const before = cleanChoice(current);
  const after = cleanChoice(target);
  let ups = 0;
  let downs = 0;
  for (const [one, two] of [
    [rank(before.plan), rank(after.plan)],
    [before.interval === "year" ? 1 : 0, after.interval === "year" ? 1 : 0],
    [hasWebsite(before) ? 1 : 0, hasWebsite(after) ? 1 : 0],
  ]) {
    if (two > one) ups += 1;
    if (two < one) downs += 1;
  }
  if (ups && downs) return "mixed";
  return ups ? "up" : downs ? "down" : "same";
}

// What to say before asking the server about a mixed change, or null when it is not mixed.
export function mixedChangeNote(current, target) {
  if (changeDirection(current, target) !== "mixed") return null;
  return (
    "That is an upgrade and a downgrade at once, so it has to be done in two steps: the upgrade first " +
    "(it starts now), then the downgrade (it starts when the time you paid for ends)."
  );
}

// What a year paid up front saves, in whole dollars: the months that are free.
export function yearlySavings(monthly, annualMonthsFree = 2) {
  return monthly * annualMonthsFree;
}

// The button on a plan's card. currentPlan: the plan the business pays for, or null.
export function cardActionLabel(plan, { subscribed, currentPlan }) {
  if (!subscribed || !currentPlan) return `Choose ${plan.name}`;
  if (plan.id === currentPlan) return `Select ${plan.name}`;
  return rank(plan.id) > rank(currentPlan) ? `Upgrade to ${plan.name}` : `Switch to ${plan.name}`;
}

// Crew is "Most popular" unless the business is already on Pro.
export function showPopular(plan, currentPlan) {
  return Boolean(plan.popular) && currentPlan !== "pro";
}

// The choice made by picking a plan's card: the plan, at the interval showing, keeping the
// Website add-on if it was picked (Pro includes the website, so it never carries the add-on).
export function pickPlan(choice, planId, interval = choice.interval) {
  return cleanChoice({ plan: planId, interval, website: choice.website });
}

// The link that opens the compare/upgrade panel in Settings, optionally with a plan,
// interval ("month" or "year") and the Website add-on already picked.
export function upgradeLink({ plan, interval, website } = {}) {
  const params = new URLSearchParams({ upgrade: "1" });
  if (PLAN_ORDER.includes(plan)) params.set("plan", plan);
  if (interval === "month" || interval === "year") params.set("interval", interval);
  if (website) params.set("website", "1");
  return `/settings?${params.toString()}`;
}

export const UPGRADE_PARAMS = ["upgrade", "plan", "interval", "website"];

// What a deep link asks for: null if it is not an upgrade link, else { plan, interval, website }
// with null for anything missing or not recognised (so it is ignored).
// search: a query string or URLSearchParams.
export function readUpgradeLink(search) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search || "");
  if (params.get("upgrade") !== "1") return null;
  const plan = params.get("plan");
  const interval = (params.get("interval") || "").toLowerCase();
  const website = params.get("website");
  return {
    plan: PLAN_ORDER.includes(plan) ? plan : null,
    interval: ["year", "yearly"].includes(interval) ? "year" : ["month", "monthly"].includes(interval) ? "month" : null,
    website: ["1", "true"].includes(website) ? true : ["0", "false"].includes(website) ? false : null,
  };
}

// The starting choice with what a deep link asked for put on top. base: a choice.
export function applyUpgradeLink(base, link) {
  if (!link) return cleanChoice(base);
  return cleanChoice({
    plan: link.plan || base.plan,
    interval: link.interval || base.interval,
    website: link.website === null || link.website === undefined ? base.website : link.website,
  });
}

// Whether a deep link may open the panel: never while support is looking, and only when
// the buttons would allow it (a first plan can be bought, or the plan can be changed).
// billing: GET /api/billing.
export function canOpenUpgrade(billing, lookOnly = false) {
  if (!billing || lookOnly) return false;
  if (isSubscribed(billing.account)) return ["active", "trialing"].includes(billing.account.status);
  return Boolean(billing.config?.checkout_available);
}
