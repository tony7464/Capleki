// Run with: npm test. Settings and admin review findings (R-104 to R-121): each rule as a
// plain function, and the cards that show it drawn by the real app on the server.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { billingLines, entitlementLine, eventText } from "../src/utils/admin.js";
import {
  ESTIMATE_VISIT,
  PAYMENT_STATUS,
  businessNameProblem,
  checklistClash,
  checklistLines,
  checklistServiceOptions,
  checklistStepProblem,
  returnCard,
  sameServices,
  timeZoneChoices,
} from "../src/utils/settings.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let CardLoad;
let BusinessNameCard;
let TimeZoneCard;
let YourDataCard;
let EmailSendResult;

before(async () => {
  app = await startVite();
  ({ default: CardLoad } = await app.load("/src/components/CardLoad.jsx"));
  ({ BusinessNameCard, TimeZoneCard, YourDataCard } = await app.load("/src/pages/SettingsBusinessCards.jsx"));
  ({ default: EmailSendResult } = await app.load("/src/components/EmailSendResult.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Ann Owner", role: "owner", timezone: "America/Chicago", companies: [{ id: 1, role: "owner" }] };
const signedIn = { user: OWNER, loading: false, refresh: async () => OWNER };
const loaded = (data) => ({ data, setData() {}, error: null, retry() {}, retrying: false });

// ---- R-104: a long checklist step ----

test("R-104: a step over 200 characters is named by its number before anything is sent", () => {
  const lines = checklistLines("Clear downspouts\n\n  " + "x".repeat(201) + "  \n");
  assert.equal(lines.length, 2);
  assert.equal(checklistStepProblem(lines), "Step 2 is longer than 200 characters. Split it into two steps.");
  assert.equal(checklistStepProblem(["x".repeat(200)]), "");
  assert.equal(checklistStepProblem(Array(41).fill("x")), "Use at most 40 steps.");
  const card = code("src/pages/SettingsChecklistsCard.jsx");
  assert.match(card, /error=\{stepProblem \|\| undefined\}/);
  assert.match(card, /disabled=\{saving \|\| !lines\.length \|\| Boolean\(stepProblem\)\}/);
});

// ---- R-105: renaming onto a service that has a checklist ----

test("R-105: a service that already has a checklist is found, ignoring case and spaces, but not the one being edited", () => {
  const templates = [
    { id: 1, service_type: "Mowing", items: ["Edge"] },
    { id: 2, service_type: "Cleanup", items: ["Bag leaves", "Blow paths"] },
  ];
  assert.equal(checklistClash(templates, "  CLEANUP ", 1)?.id, 2);
  assert.equal(checklistClash(templates, "Mowing", 1), null);
  assert.equal(checklistClash(templates, "Mowing", null)?.id, 1);
  assert.equal(checklistClash(templates, "Lawn care", 1), null);
  assert.equal(checklistClash(templates, "  ", null), null);
  const card = code("src/pages/SettingsChecklistsCard.jsx");
  // The server moves the checklist in one save and is asked not to replace another one.
  assert.match(card, /const body = \{ service_type: service\.trim\(\), items: lines, replace \};/);
  assert.match(card, /if \(template\) body\.id = template\.id;/);
  assert.match(card, /save\(false\)/);
  assert.match(card, /onClick=\{\(\) => save\(true\)\}/);
  assert.match(card, /already has a checklist/);
  // No second request that deletes the old one behind the owner's back.
  assert.equal(card.match(/method: "DELETE"/g).length, 1);
});

// ---- R-106: back from Stripe or QuickBooks ----

test("R-106: coming back from Stripe or QuickBooks scrolls to the card it is about", () => {
  assert.equal(returnCard("?billing=success&session_id=cs_1"), "plan");
  assert.equal(returnCard("?stripe=returned"), "payments");
  assert.equal(returnCard("?quickbooks=connected", "#quickbooks"), "quickbooks");
  assert.equal(returnCard("", "#time-zone"), "time-zone");
  assert.equal(returnCard("", ""), null);
  for (const [file, id] of [
    ["src/pages/SettingsBillingCard.jsx", "plan"],
    ["src/pages/SettingsPaymentsCard.jsx", "payments"],
    ["src/pages/SettingsQuickBooksCard.jsx", "quickbooks"],
  ]) {
    const card = code(file);
    assert.match(card, new RegExp(`useScrollToCard\\("${id}", Boolean\\(`), file);
    assert.match(card, new RegExp(`id="${id}" className="scroll-mt-20"`), file);
  }
});

// ---- R-108: your data ----

test("R-108: Settings links to Import and export and says what the files hold", async () => {
  const html = await app.render(h(YourDataCard), { path: "/settings", auth: signedIn });
  assert.match(part(html, "a", "Import and export"), /href="\/import"/);
  assert.match(words(html), /Jobs, quotes, and invoices are not in these files yet\./);
  assert.doesNotMatch(code("src/pages/ImportPage.jsx"), /as a backup/);
  assert.match(code("src/pages/SettingsPage.jsx"), /<YourDataCard \/>/);
});

// ---- R-109: the business name ----

test("R-109: the business name has its own card at the top, cannot be blank, and the session is read again", async () => {
  assert.equal(businessNameProblem("  "), "Enter your business name. Clients see it on quotes, invoices, texts, and emails.");
  assert.equal(businessNameProblem("x".repeat(81)), "Use at most 80 characters.");
  assert.equal(businessNameProblem(" Acme "), "");
  const form = loaded({ business_name: "Acme Gutters", offered_service_types: [] });
  const html = await app.render(h(BusinessNameCard, { form, onSave: async () => ({}) }), { path: "/settings", auth: signedIn });
  assert.match(html, /<h2[^>]*>Your business<\/h2>/);
  assert.match(words(html), /on your quotes, invoices, texts, and emails/);
  assert.match(part(html, "label", "Business name"), /value="Acme Gutters"/);
  assert.match(part(html, "label", "Business name"), /required/);
  const cards = code("src/pages/SettingsBusinessCards.jsx");
  assert.match(cards, /await onSave\(\{ business_name: shown\.trim\(\) \}\);[\s\S]*?await refresh\(\);/);
  const page = code("src/pages/SettingsPage.jsx");
  assert.ok(page.indexOf("<BusinessNameCard") < page.indexOf("<RequestFormCard"), "the name comes first");
  assert.doesNotMatch(page, /Shown at the top of the form/);
});

// ---- R-110: the default services stay the default ----

test("R-110: saving sends the services only when they changed", () => {
  assert.equal(sameServices(["A", "B"], ["A", "B"]), true);
  assert.equal(sameServices(["A", "B"], ["B", "A"]), false);
  assert.equal(sameServices(["A"], ["A", "B"]), false);
  const page = code("src/pages/SettingsPage.jsx");
  assert.match(page, /const changed = !sameServices\(services, editableServices\(settings\)\);/);
  assert.match(page, /if \(changed\) save\(\{ service_types: services \}\);/);
  assert.doesNotMatch(page, /business_name: name\.trim\(\) \|\| null/);
});

// ---- R-111: what the checklist Service box suggests ----

test("R-111: the Service box suggests the services offered, then Estimate visit", () => {
  assert.deepEqual(checklistServiceOptions(["Gutters", "Windows", "Other"]), ["Gutters", "Windows", ESTIMATE_VISIT]);
  assert.deepEqual(checklistServiceOptions(undefined), [ESTIMATE_VISIT]);
  assert.deepEqual(checklistServiceOptions(["estimate VISIT"]), ["estimate VISIT"]);
  assert.match(code("src/pages/SettingsPage.jsx"), /<SettingsChecklistsCard offered=\{form\.data\?\.offered_service_types\} \/>/);
  assert.match(code("src/pages/SettingsChecklistsCard.jsx"), /For estimate visits, use the service "\$\{ESTIMATE_VISIT\}" and list what to look at and photograph\./);
});

// ---- R-112: the time zone in Settings ----

test("R-112: the time zone is a select in Settings, with the common US zones first", async () => {
  const zones = timeZoneChoices(["America/Chicago", "Europe/Paris", "Asia/Tokyo"], "America/Boise");
  assert.equal(zones.common[0][0], "America/New_York");
  assert.deepEqual(zones.others, ["America/Boise", "Asia/Tokyo", "Europe/Paris"]);
  const html = await app.render(h(TimeZoneCard, { business: loaded({ timezone: "America/Chicago" }) }), {
    path: "/settings",
    auth: signedIn,
  });
  assert.match(html, /id="time-zone"/);
  const select = part(html, "select");
  assert.match(select, /<option value="America\/Chicago" selected="">Central \(America\/Chicago\)<\/option>/);
  assert.doesNotMatch(code("src/pages/EmployeesPage.jsx"), /Business time zone|time-zones/);
  assert.match(code("src/pages/SettingsChatCard.jsx"), /<a href="#time-zone" className="tap-target link">Change the time zone<\/a>/);
});

// ---- R-113: payments in the owner's words ----

test("R-113: Payments speaks the owner's language and keeps Stripe's ids behind Details", () => {
  assert.equal(PAYMENT_STATUS.onboarding_incomplete.label, "Finish setting up");
  assert.equal(PAYMENT_STATUS.charges_enabled.label, "Taking payments");
  const card = code("src/pages/SettingsPaymentsCard.jsx");
  assert.doesNotMatch(card, /Onboarding incomplete|Charges enabled|Payouts enabled|Continue onboarding/);
  assert.match(card, /<summary className="tap-target cursor-pointer py-1">Details<\/summary>/);
  const invoice = code("src/pages/InvoiceDetail.jsx");
  assert.match(invoice, /Open in Stripe/);
  const details = invoice.slice(invoice.indexOf(">Details</summary>"));
  assert.ok(details.indexOf("payment.payment_intent_id}") > 0, "the payment id is inside Details");
});

// ---- R-114: no server setting names ----

test("R-114: owners are not shown server setting names", async () => {
  const html = await app.render(
    h(EmailSendResult, { result: { email: "queued", email_delivery: "log" }, kind: "Invoice", linkName: "link", to: "pat@example.com" }),
    { auth: signedIn },
  );
  assert.match(words(html), /Capleki's email is not set up yet, so nothing was sent to pat@example\.com\./);
  const verify = await app.render(
    h(EmailSendResult, { result: { email: "queued", email_delivery: "log" }, to: "ann@example.com", verification: true }),
    { auth: signedIn },
  );
  assert.doesNotMatch(verify, /RESEND_API_KEY|server log/);
  for (const file of [
    "src/components/EmailSendResult.jsx",
    "src/pages/SettingsTaxCard.jsx",
    "src/components/BusinessHealthCard.jsx",
    "src/pages/SettingsPaymentsCard.jsx",
  ]) {
    assert.doesNotMatch(code(file), /RESEND_API_KEY|STRIPE_|QBO_|Anthropic API key|on this server/, file);
  }
  // The danger tone comes from the server's flag, not from the words of its message.
  assert.match(code("src/pages/SettingsPaymentsCard.jsx"), /tone=\{stripe\.refused \? "danger" : "info"\}/);
});

// ---- R-115: tap targets ----

test("R-115: Settings buttons are the shared Button (44px to tap on phones)", () => {
  for (const file of ["src/pages/SettingsSupportCard.jsx", "src/pages/SettingsTaxCard.jsx", "src/components/ConfirmButton.jsx"]) {
    assert.doesNotMatch(code(file), /<button\b/, file);
  }
});

// ---- R-116: one way to load ----

test("R-116: a card that did not load keeps its title and offers Try again; loading is one short line", async () => {
  const failed = new Error("No connection. Check your signal and try again.");
  const html = await app.render(h(CardLoad, { load: { error: failed, retry() {}, retrying: false } }));
  assert.match(words(html), /No connection\. Check your signal and try again\. Try again/);
  const loading = await app.render(h(CardLoad, { load: { error: null }, label: "Loading payments…" }));
  assert.match(loading, /role="status"/);
  assert.match(words(loading), /Loading payments…/);
  const page = code("src/pages/SettingsPage.jsx");
  // /api/business is asked for once and shared.
  assert.equal(page.match(/"\/api\/business"/g).length, 1);
  for (const file of [
    "src/pages/SettingsChatCard.jsx",
    "src/pages/SettingsMessagesCard.jsx",
    "src/pages/SettingsRemindersCard.jsx",
    "src/pages/SettingsBillingCard.jsx",
    "src/pages/SettingsPaymentsCard.jsx",
    "src/pages/SettingsQuickBooksCard.jsx",
    "src/pages/SettingsTaxCard.jsx",
    "src/pages/SettingsSupportCard.jsx",
    "src/pages/SettingsChecklistsCard.jsx",
  ]) {
    const card = code(file);
    assert.match(card, /<CardLoad load=/, file);
    assert.doesNotMatch(card, /<Loading\b|loadError/, file);
    assert.doesNotMatch(card, /useAsync\(api, "\/api\/business"\)/, file);
  }
});

// ---- R-117: the support view ----

test("R-117: in a support view the Plan and Payments cards ask Stripe nothing and their buttons are off", () => {
  const billing = code("src/pages/SettingsBillingCard.jsx");
  assert.match(billing, /const lookOnly = inSupportView\(user\);/);
  assert.match(billing, /!lookOnly && billing\?\.config\.configured/);
  assert.equal(billing.match(/lookOnly\b/g).length >= 6, true);
  const payments = code("src/pages/SettingsPaymentsCard.jsx");
  assert.match(payments, /!lookOnly && stripe\?\.configured && stripe\?\.account_usable/);
  assert.match(payments, /disabled=\{checking \|\| lookOnly\}/);
  assert.match(payments, /disabled=\{lookOnly\}/);
});

// ---- R-118: free plans in the owner's record ----

test("R-118: a free plan from support reads as a sentence", () => {
  const given = { action: "entitlement_granted", detail: "Comp: Pro plan until 2027-01-31", admin_name: "Root" };
  assert.equal(eventText(given, true), "Support gave you the Pro plan free until Jan 31, 2027");
  assert.equal(eventText(given), "Root gave the Pro plan free until Jan 31, 2027");
  assert.equal(eventText({ action: "entitlement_granted", detail: "Comp: Website permanently" }, true), "Support gave you the Website free for good");
  assert.equal(eventText({ action: "entitlement_ended", detail: "Comp ended: Pro plan" }, true), "Support ended your free Pro plan");
  assert.doesNotMatch(eventText({ action: "entitlement_granted", detail: "Comp: Pro plan sometime" }, true), /^Comp/);
});

// ---- R-119: the admin Plan card ----

test("R-119: the admin page shows the real billing state, read only", () => {
  const lines = billingLines({
    state: "active",
    plan: "pro",
    plan_source: "admin_comp",
    crew_limit: null,
    active_crew: 3,
    website: true,
    website_source: "plan",
    billing_enforced: false,
    website_addon_enforced: false,
  });
  assert.deepEqual(lines, [
    "Active. Pro plan, given free by support.",
    "Crew: 3 active, no limit.",
    "Website: yes, part of its plan.",
    "Plan limits are not switched on yet, so nothing above is enforced.",
  ]);
  assert.deepEqual(
    billingLines({ state: "trialing", plan: null, plan_source: "trial", trial_ends_at: "2027-01-05T00:00:00Z", crew_limit: null, active_crew: 0, website: false, billing_enforced: true, website_addon_enforced: true }),
    ["On a free trial.", "Trial ends Jan 5, 2027.", "Crew: 0 active, no limit.", "Website: no."],
  );
  assert.equal(
    entitlementLine({ feature: "plan_pro", source: "admin_comp", starts_at: "2026-12-01T10:00:00Z", ends_at: "2027-01-31T23:59:59Z", ended_at: null, granted_by: "Root" }),
    "Pro plan, given free by support · from Dec 1, 2026 · until Jan 31, 2027 · by Root",
  );
  const page = code("src/pages/AdminBusiness.jsx");
  assert.doesNotMatch(page, /is not built/);
  assert.match(page, /<BillingCard billing=\{business\.billing\} \/>/);
});

// ---- R-120: removing a ZIP tax rate ----

test("R-120: removing a ZIP code asks first and says what it means", () => {
  const card = code("src/pages/SettingsTaxCard.jsx");
  assert.match(card, /onClick=\{\(\) => setAsking\(true\)\}/);
  assert.match(card, /New quotes and invoices for this ZIP code will start with no tax until you add it again\./);
  // The one-tap remove is gone: remove() runs only from the question.
  assert.equal(card.match(/remove\(\);/g).length, 1);
  assert.doesNotMatch(card, /onClick=\{remove\}/);
});

// ---- R-121: the admin list ----

test("R-121: a failed search keeps the box and the list; activity has pages", () => {
  const page = code("src/pages/AdminPage.jsx");
  const list = page.slice(page.indexOf("function Businesses"), page.indexOf("function WaitingAddresses"));
  assert.match(list, /if \(!result\) return error \?/);
  assert.ok(list.lastIndexOf("<ErrorMessage error={error} />") > list.indexOf("Search by business"), "the error is under the box");
  const activity = page.slice(page.indexOf("function RecentActivity"));
  assert.match(activity, /`\/api\/admin\/events\?per_page=15&page=\$\{page\}`/);
  assert.match(activity, /<Pagination page=\{data\.page\} pages=\{data\.pages\} onPage=\{turn\} \/>/);
});
