// The rules behind the Settings page, as plain functions so they can be tested.

// Same limits as the server (server/routes/checklists.py).
export const MAX_CHECKLIST_STEPS = 40;
export const MAX_STEP_LENGTH = 200;

// Estimate visits use the checklist kept under this service (server: ESTIMATE_SERVICE_KEY).
export const ESTIMATE_VISIT = "Estimate visit";

// The steps typed in the box, one per line, without blank lines.
export function checklistLines(text) {
  return String(text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

// Why these steps cannot be saved, naming the step, or "" when they can.
export function checklistStepProblem(lines) {
  if (lines.length > MAX_CHECKLIST_STEPS) return `Use at most ${MAX_CHECKLIST_STEPS} steps.`;
  const index = lines.findIndex((line) => line.length > MAX_STEP_LENGTH);
  if (index === -1) return "";
  return `Step ${index + 1} is longer than ${MAX_STEP_LENGTH} characters. Split it into two steps.`;
}

// Services match ignoring capital letters and extra spaces, as the server does.
export function serviceKey(name) {
  return String(name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

// The other checklist that already has this service (not the one being edited), or null.
export function checklistClash(templates, service, editingId = null) {
  const key = serviceKey(service);
  if (!key) return null;
  return (templates || []).find((template) => template.id !== editingId && serviceKey(template.service_type) === key) || null;
}

// What the Service box suggests: the services the business offers (its own list or the
// defaults), then Estimate visit, which is the checklist for estimate visits.
export function checklistServiceOptions(offered) {
  const names = (offered || []).filter((name) => name !== "Other");
  return names.some((name) => serviceKey(name) === serviceKey(ESTIMATE_VISIT)) ? names : [...names, ESTIMATE_VISIT];
}

// The longest business name (server/schemas.py MAX_BUSINESS_NAME).
export const MAX_BUSINESS_NAME = 80;

// Why the business name cannot be saved, or "" when it can.
export function businessNameProblem(name) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return "Enter your business name. Clients see it on quotes, invoices, texts, and emails.";
  if (trimmed.length > MAX_BUSINESS_NAME) return `Use at most ${MAX_BUSINESS_NAME} characters.`;
  return "";
}

// Whether two service lists are the same, in the same order.
export function sameServices(a, b) {
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

// The time zones to pick from: the common US ones first, then every zone this browser
// knows. The business's own zone is always there, even when the browser does not list it.
export const US_TIME_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
];

export function timeZoneChoices(all, current) {
  const common = new Set(US_TIME_ZONES.map(([zone]) => zone));
  const others = [...new Set([...(all || []), ...(current && !common.has(current) ? [current] : [])])]
    .filter((zone) => !common.has(zone))
    .sort();
  return { common: US_TIME_ZONES, others };
}

// The Payments card's status, in the owner's words rather than Stripe's.
export const PAYMENT_STATUS = {
  not_connected: { tone: "neutral", label: "Not connected" },
  onboarding_incomplete: { tone: "warning", label: "Finish setting up" },
  charges_enabled: { tone: "primary", label: "Taking payments" },
  payouts_enabled: { tone: "success", label: "Taking payments and paying out" },
};

// The settings card a return from Stripe or QuickBooks is about, from the address it came
// back to (?billing=…, ?stripe=…, ?quickbooks=…, or a #card fragment), or null.
export const RETURN_CARDS = { billing: "plan", stripe: "payments", quickbooks: "quickbooks" };

export function returnCard(search, hash = "") {
  const params = new URLSearchParams(search || "");
  for (const [param, card] of Object.entries(RETURN_CARDS)) {
    if (params.has(param)) return card;
  }
  const fragment = String(hash || "").replace(/^#/, "");
  return fragment || null;
}
