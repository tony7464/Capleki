// Run with: npm test. The upgrade prompts and reminders (Phase B of the upgrade plan): the
// trial, crew usage, the website and its trial, and a failed or ending payment.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  crewNotice,
  daysUntil,
  paymentNotice,
  trialNotice,
  websiteNotice,
  TEXT_CAPS,
  downgradeCapNote,
  nextTextPlan,
  textsUsageLine,
} from "../src/utils/billingNotices.js";
import { readFileSync } from "node:fs";
import { code, startVite, words } from "./ssr.js";

const date = (iso) => (iso ? iso.slice(0, 10) : null);
const NOW = Date.parse("2026-12-20T12:00:00Z");

const NO_ACCOUNT = { status: null, plan: null, interval: null, website: false, has_customer: false, has_subscription: false, cancel_at_period_end: false, current_period_end: null };
const access = (extra = {}) => ({ state: "trialing", plan: null, plan_source: "trial", crew_limit: null, website: false, website_source: null, trial_ends_at: "2026-12-30T12:00:00Z", grace_ends_at: null, website_trial_ends_at: null, ...extra });
const billing = (acc, acc2 = {}, extra = {}) => ({ access: access(acc), account: { ...NO_ACCOUNT, ...acc2 }, active_crew: 0, pending_change: null, config: {}, ...extra });
const PAID = (plan, extra = {}) => ({ status: "active", plan, interval: "month", has_customer: true, has_subscription: true, current_period_end: "2027-01-15T12:00:00Z", ...extra });
const onPlan = (plan, limit, extra = {}) => billing({ state: "active", plan, plan_source: "stripe", crew_limit: limit }, PAID(plan), extra);

test("days until a date round up, and never go below zero", () => {
  assert.equal(daysUntil("2026-12-30T12:00:00Z", NOW), 10);
  assert.equal(daysUntil("2026-12-21T00:00:00Z", NOW), 1);
  assert.equal(daysUntil("2026-12-01T00:00:00Z", NOW), 0);
  assert.equal(daysUntil(null, NOW), null);
});

test("the trial: the top banner waits for the last 7 days, the Dashboard shows it all along", () => {
  const early = billing({ trial_ends_at: "2026-12-30T12:00:00Z" });
  assert.equal(trialNotice(early, { place: "shell", now: NOW, formatDate: date }), null);
  const card = trialNotice(early, { place: "dashboard", now: NOW, formatDate: date });
  assert.match(card.text, /Your free trial runs until 2026-12-30 \(10 days left\)/);
  assert.equal(card.to, "/settings?upgrade=1");
  assert.equal(card.tone, "info");

  const week = billing({ trial_ends_at: "2026-12-25T12:00:00Z" });
  assert.ok(trialNotice(week, { place: "shell", now: NOW, formatDate: date }));
  const soon = trialNotice(billing({ trial_ends_at: "2026-12-22T12:00:00Z" }), { place: "shell", now: NOW, formatDate: date });
  assert.equal(soon.tone, "warning");
  assert.match(soon.text, /2 days left/);
  // Dismissing early does not hide the last-3-days reminder.
  assert.notEqual(soon.key, trialNotice(week, { place: "shell", now: NOW, formatDate: date }).key);
});

test("a trial that ended with no plan offers a plan, without saying anything is locked", () => {
  const ended = billing({ state: "read_only", plan_source: null, trial_ends_at: "2026-12-01T12:00:00Z" });
  for (const place of ["shell", "dashboard"]) {
    const notice = trialNotice(ended, { place, now: NOW, formatDate: date });
    assert.match(notice.text, /Your free trial has ended/);
    assert.doesNotMatch(notice.text, /lock|cannot|can't|read.only/i);
    assert.equal(notice.to, "/settings?upgrade=1");
  }
});

test("no trial notice once there is a plan, a free plan, or a subscription", () => {
  assert.equal(trialNotice(onPlan("crew", 10), { now: NOW }), null);
  assert.equal(trialNotice(billing({ state: "active", plan: "pro", plan_source: "admin_comp" }), { now: NOW }), null);
  assert.equal(trialNotice(billing({}, PAID("solo")), { now: NOW }), null);
  assert.equal(trialNotice(null), null);
});

test("a failed payment and a subscription set to end lead to Settings", () => {
  const failed = paymentNotice(billing({ state: "grace", grace_ends_at: "2026-12-27T12:00:00Z" }, PAID("crew", { status: "past_due" })), { formatDate: date });
  assert.equal(failed.tone, "danger");
  assert.match(failed.text, /did not go through. Update your card in Manage billing by 2026-12-27/);
  assert.equal(failed.to, "/settings#plan");
  assert.equal(failed.dismissible, false);
  assert.ok(paymentNotice(billing({}, PAID("crew", { status: "unpaid" })), { formatDate: date }));

  const ending = paymentNotice(billing({}, PAID("crew", { cancel_at_period_end: true })), { formatDate: date });
  assert.match(ending.text, /set to end on 2027-01-15/);
  assert.equal(ending.dismissible, true);
  assert.equal(paymentNotice(onPlan("crew", 10)), null);
  assert.equal(paymentNotice(billing({})), null);
});

test("crew usage shows the count, and a prompt when close to or at the limit", () => {
  const far = onPlan("crew", 10, { active_crew: 3 });
  assert.equal(crewNotice(far), null);
  assert.equal(crewNotice(far, { always: true }).text, "You have 3 of 10 crew on Crew.");
  assert.equal(crewNotice(far, { always: true }).action, null);

  const close = crewNotice(onPlan("solo", 2, { active_crew: 1 }));
  assert.equal(close.text, "You have 1 of 2 crew on Solo. Crew lets you add up to 10.");
  assert.equal(close.to, "/settings?upgrade=1&plan=crew");

  const full = crewNotice(onPlan("solo", 2, { active_crew: 2 }));
  assert.equal(full.text, "You have 2 of 2 crew on Solo. Crew gives you room for more crew.");
  assert.equal(full.tone, "warning");
  // Enforcement is off, so it never says they cannot add crew.
  assert.doesNotMatch(full.text, /cannot|can't|limit reached/i);

  const crewFull = crewNotice(onPlan("crew", 10, { active_crew: 10 }));
  assert.equal(crewFull.to, "/settings?upgrade=1&plan=pro");
  assert.equal(crewNotice(onPlan("pro", null, { active_crew: 40 }), { always: true }), null);
  // The trial has no crew limit.
  assert.equal(crewNotice(billing({}, {}, { active_crew: 5 }), { always: true }), null);
});

test("the website: the trial offer, the running trial's end date, and a trial that ended", () => {
  const before = websiteNotice(billing({}), { published: false }, { now: NOW, formatDate: date });
  assert.match(before.text, /Publishing your site starts a free 14-day website trial/);
  assert.equal(before.to, "/settings?upgrade=1&plan=pro&website=1");

  const running = websiteNotice(
    billing({ state: "active", plan: "solo", plan_source: "stripe", website: true, website_source: "trial", website_trial_ends_at: "2027-01-02T12:00:00Z" }, PAID("solo")),
    { published: true },
    { now: NOW, formatDate: date },
  );
  assert.match(running.text, /Your free website trial runs until 2027-01-02 \(13 days left\)/);
  assert.equal(running.to, "/settings?upgrade=1&website=1");

  const ended = websiteNotice(
    billing({ state: "active", plan: "solo", plan_source: "stripe", website_trial_ends_at: "2026-12-10T12:00:00Z" }, PAID("solo")),
    { published: true },
    { now: NOW, formatDate: date },
  );
  assert.match(ended.text, /website trial ended on 2026-12-10/);
  assert.match(ended.text, /stays built/);

  // Pro, the add-on, or a free website: nothing to offer.
  assert.equal(websiteNotice(billing({ website: true, website_source: "plan" }), { published: true }), null);
  assert.equal(websiteNotice(billing({ website: true, website_source: "stripe" }), { published: true }), null);
  assert.equal(websiteNotice(null, null), null);
});

// ---- drawn ----

let app;
let BillingNotice;
let CrewUsageNotice;

before(async () => {
  app = await startVite();
  ({ BillingNotice, CrewUsageNotice } = await app.load("/src/components/billing/BillingNotice.jsx"));
});

after(async () => {
  await app?.close();
});

test("a notice draws its words, its link and a dismiss button only when it can be dismissed", async () => {
  const notice = trialNotice(billing({ trial_ends_at: "2026-12-22T12:00:00Z" }), { now: NOW, formatDate: date });
  const html = await app.render(h(BillingNotice, { notice }));
  assert.match(words(html), /Your free trial runs until/);
  assert.match(html, /href="\/settings\?upgrade=1"/);
  assert.match(html, /aria-label="Dismiss"/);
  assert.match(html, /role="status"/);

  const failed = paymentNotice(billing({}, PAID("crew", { status: "past_due" })), { formatDate: date });
  const alert = await app.render(h(BillingNotice, { notice: failed }));
  assert.match(alert, /role="alert"/);
  assert.doesNotMatch(alert, /Dismiss/);
  assert.equal(await app.render(h(BillingNotice, { notice: null })), "");
});

test("crew usage draws nothing until billing has loaded, and nothing for crew or support", async () => {
  assert.equal(await app.render(h(CrewUsageNotice), { auth: { user: { id: 1, role: "owner" }, loading: false } }), "");
  assert.equal(await app.render(h(CrewUsageNotice), { auth: { user: { id: 2, role: "employee" }, loading: false } }), "");
});

test("the prompts are wired into the app shell, Dashboard, Crew page, website builder and Settings", () => {
  assert.match(code("src/AppShell.jsx"), /<AppBillingBanner \/>/);
  assert.match(code("src/pages/DashboardPage.jsx"), /<DashboardBillingNotices \/>/);
  assert.match(code("src/pages/EmployeesPage.jsx"), /<CrewUsageNotice \/>/);
  assert.match(code("src/pages/WebsitePage.jsx"), /<WebsitePlanNotice site=\{site\} \/>/);
  assert.match(code("src/pages/SettingsBillingCard.jsx"), /crewNotice\(billing, \{ always: true \}\)/);
  const hook = code("src/hooks/useBilling.js");
  assert.match(hook, /isOwner\(user\) && !inSupportView\(user\)/);
  for (const file of ["src/utils/billingNotices.js", "src/components/billing/BillingNotice.jsx"]) {
    assert.doesNotMatch(code(file), /Crew Job Tracker/);
  }
});

// ---- Phase C: daily text caps ----

test("the daily text caps are the decided ones, and plans.json says the same", () => {
  assert.deepEqual(TEXT_CAPS, { solo: 75, crew: 200, pro: 500 });
  const plans = JSON.parse(readFileSync(new URL("../src/config/plans.json", import.meta.url))).plans;
  assert.deepEqual(Object.fromEntries(plans.map((plan) => [plan.id, plan.textsPerDay])), TEXT_CAPS);
});

test("the text limit upgrade link goes to the next plan, never from Pro or the trial", () => {
  assert.equal(nextTextPlan(onPlan("solo", 2)), "crew");
  assert.equal(nextTextPlan(onPlan("crew", 10)), "pro");
  assert.equal(nextTextPlan(onPlan("pro", null)), null);
  assert.equal(nextTextPlan(billing({})), null);
  assert.equal(nextTextPlan(null), null);
});

test("Settings says how many texts were used in the last day", () => {
  assert.equal(textsUsageLine({ texts_today: 12, texts_daily_limit: 75 }), "12 of 75 customer texts used in the last 24 hours.");
  assert.equal(textsUsageLine({}), null);
});

test("a scheduled downgrade to a lower text cap is explained at confirm time", () => {
  const note = downgradeCapNote({ when: "period_end", plan: "solo", effective_at: "2027-01-15T12:00:00Z" }, "crew", date);
  assert.match(note, /Starting on 2027-01-15, your daily text limit will be 75\./);
  assert.match(note, /Texts you already sent are kept/);
  assert.equal(downgradeCapNote({ when: "now", plan: "solo" }, "crew", date), null);
  assert.equal(downgradeCapNote({ when: "period_end", plan: "crew" }, "solo", date), null);
  assert.match(code("src/pages/SettingsBillingCard.jsx"), /downgradeCapNote\(preview, account\.plan\)/);
  for (const file of ["src/components/quotes/TextSendResult.jsx", "src/pages/NewVisitPage.jsx", "src/components/OnMyWayCard.jsx"]) {
    assert.match(code(file), /<TextLimitUpgrade \/>/, file);
  }
  assert.match(code("src/components/billing/PlanCompare.jsx"), /Up to \{plan\.textsPerDay\} customer texts a day/);
});
