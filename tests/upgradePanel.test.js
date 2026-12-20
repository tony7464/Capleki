// Run with: npm test. The compare/upgrade panel (Phase A of the upgrade plan): its plain
// helpers (utils/billing.js), the panel drawn by the real app on the server, and the
// Settings "Your plan" card with the panel and the /settings?upgrade=1 deep link.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  applyUpgradeLink,
  canOpenUpgrade,
  cardActionLabel,
  changeDirection,
  mixedChangeNote,
  pickPlan,
  readUpgradeLink,
  showPopular,
  upgradeLink,
  yearlySavings,
} from "../src/utils/billing.js";
import { code, startVite, words } from "./ssr.js";

const c = (plan, interval = "month", website = false) => ({ plan, interval, website });

// ---- helpers ----

test("a change is up, down, the same or mixed, as the server decides", () => {
  assert.equal(changeDirection(c("solo"), c("crew")), "up");
  assert.equal(changeDirection(c("pro"), c("crew")), "down");
  assert.equal(changeDirection(c("crew"), c("crew", "year")), "up");
  assert.equal(changeDirection(c("crew", "year"), c("crew")), "down");
  assert.equal(changeDirection(c("crew"), c("crew", "month", true)), "up");
  assert.equal(changeDirection(c("crew", "month", true), c("crew")), "down");
  assert.equal(changeDirection(c("crew"), c("crew")), "same");
  // Pro includes the website, so moving to Pro counts as adding it.
  assert.equal(changeDirection(c("crew"), c("pro")), "up");
  assert.equal(changeDirection(c("crew", "month", true), c("pro")), "up");
  // Crew monthly to Solo yearly: a lower plan but yearly. One at a time.
  assert.equal(changeDirection(c("crew"), c("solo", "year")), "mixed");
  assert.equal(changeDirection(c("solo", "year"), c("crew")), "mixed");
  assert.equal(changeDirection(c("pro", "year"), c("crew", "year", true)), "down");
});

test("a mixed change is explained before the server is asked", () => {
  const note = mixedChangeNote(c("crew"), c("solo", "year"));
  assert.match(note, /upgrade and a downgrade at once/);
  assert.match(note, /the upgrade first/);
  assert.equal(mixedChangeNote(c("crew"), c("pro")), null);
  assert.equal(mixedChangeNote(c("crew"), c("solo")), null);
});

test("yearly savings are the two free months", () => {
  assert.equal(yearlySavings(29), 58);
  assert.equal(yearlySavings(59), 118);
  assert.equal(yearlySavings(99), 198);
  assert.equal(yearlySavings(15), 30);
});

test("card buttons say Choose, Upgrade to, Switch to or Select", () => {
  const solo = { id: "solo", name: "Solo" };
  const crew = { id: "crew", name: "Crew", popular: true };
  const pro = { id: "pro", name: "Pro" };
  assert.equal(cardActionLabel(crew, { subscribed: false, currentPlan: null }), "Choose Crew");
  assert.equal(cardActionLabel(pro, { subscribed: true, currentPlan: "crew" }), "Upgrade to Pro");
  assert.equal(cardActionLabel(solo, { subscribed: true, currentPlan: "crew" }), "Switch to Solo");
  assert.equal(cardActionLabel(crew, { subscribed: true, currentPlan: "crew" }), "Select Crew");
  assert.equal(showPopular(crew, "solo"), true);
  assert.equal(showPopular(crew, null), true);
  assert.equal(showPopular(crew, "pro"), false);
  assert.equal(showPopular(solo, "solo"), false);
});

test("picking a card keeps the interval and the Website, except on Pro", () => {
  assert.deepEqual(pickPlan(c("solo", "year", true), "crew"), c("crew", "year", true));
  assert.deepEqual(pickPlan(c("solo", "year", true), "pro"), c("pro", "year", false));
  assert.deepEqual(pickPlan(c("pro", "month"), "solo"), c("solo", "month", false));
  assert.deepEqual(pickPlan(c("solo"), "crew", "year"), c("crew", "year", false));
});

test("upgrade links carry only known values", () => {
  assert.equal(upgradeLink(), "/settings?upgrade=1");
  assert.equal(upgradeLink({ plan: "crew" }), "/settings?upgrade=1&plan=crew");
  assert.equal(
    upgradeLink({ plan: "solo", interval: "year", website: true }),
    "/settings?upgrade=1&plan=solo&interval=year&website=1",
  );
  assert.equal(upgradeLink({ plan: "gold", interval: "week" }), "/settings?upgrade=1");
});

test("a deep link is read, and unknown values are ignored", () => {
  assert.equal(readUpgradeLink(""), null);
  assert.equal(readUpgradeLink("?billing=success"), null);
  assert.equal(readUpgradeLink("?upgrade=0"), null);
  assert.deepEqual(readUpgradeLink("?upgrade=1"), { plan: null, interval: null, website: null });
  assert.deepEqual(readUpgradeLink("?upgrade=1&plan=pro&interval=yearly&website=1"), {
    plan: "pro",
    interval: "year",
    website: true,
  });
  assert.deepEqual(readUpgradeLink(new URLSearchParams("upgrade=1&plan=crew&interval=monthly&website=0")), {
    plan: "crew",
    interval: "month",
    website: false,
  });
  assert.deepEqual(readUpgradeLink("?upgrade=1&plan=gold&interval=week&website=maybe"), {
    plan: null,
    interval: null,
    website: null,
  });
  // Round trip.
  assert.deepEqual(readUpgradeLink(upgradeLink({ plan: "solo", interval: "year", website: true }).split("?")[1]), {
    plan: "solo",
    interval: "year",
    website: true,
  });
});

test("a deep link's picks go on top of the starting choice", () => {
  const base = c("crew");
  assert.deepEqual(applyUpgradeLink(base, null), base);
  assert.deepEqual(applyUpgradeLink(base, readUpgradeLink("?upgrade=1")), base);
  assert.deepEqual(applyUpgradeLink(base, readUpgradeLink("?upgrade=1&plan=solo&website=1")), c("solo", "month", true));
  assert.deepEqual(applyUpgradeLink(c("crew", "month", true), readUpgradeLink("?upgrade=1&plan=pro")), c("pro"));
  assert.deepEqual(applyUpgradeLink(c("solo", "month", true), readUpgradeLink("?upgrade=1&website=0")), c("solo"));
});

test("a deep link opens the panel only when the buttons would allow it", () => {
  const config = { configured: true, checkout_available: true };
  const none = { status: null, plan: null, interval: null, website: false, has_subscription: false };
  const crew = { ...none, status: "active", plan: "crew", interval: "month", has_subscription: true };
  assert.equal(canOpenUpgrade({ account: none, config }), true);
  assert.equal(canOpenUpgrade({ account: none, config: { ...config, checkout_available: false } }), false);
  assert.equal(canOpenUpgrade({ account: crew, config }), true);
  assert.equal(canOpenUpgrade({ account: { ...crew, status: "trialing" }, config }), true);
  for (const status of ["past_due", "unpaid", "paused"]) {
    assert.equal(canOpenUpgrade({ account: { ...crew, status }, config }), false, status);
  }
  assert.equal(canOpenUpgrade({ account: { ...crew, status: "canceled" }, config }), true);
  assert.equal(canOpenUpgrade({ account: crew, config }, true), false);
  assert.equal(canOpenUpgrade(null), false);
});

// ---- the panel and the card, drawn ----

let app;
let PlanCompare;
let SettingsBillingCard;

before(async () => {
  app = await startVite();
  ({ default: PlanCompare } = await app.load("/src/components/billing/PlanCompare.jsx"));
  ({ default: SettingsBillingCard } = await app.load("/src/pages/SettingsBillingCard.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Olive Owner", role: "owner", business_name: "Test Co", companies: [] };

test("the panel shows three plans, the period toggle, savings and the Website add-on", async () => {
  const html = await app.render(h(PlanCompare, { choice: c("crew"), onChange() {} }));
  const text = words(html);
  for (const name of ["Solo", "Crew", "Pro"]) assert.match(text, new RegExp(name));
  assert.match(text, /Monthly/);
  assert.match(text, /Yearly \(2 months free\)/);
  assert.match(text, /Most popular/);
  assert.match(text, /Choose Solo/);
  assert.match(text, /Choose Pro/);
  assert.match(text, /Add the Website/);
  assert.match(text, /\$15 a month \(\$150 a year, save \$30\)/);
  assert.match(text, /Picked: Crew, monthly, \$59 a month/);
  assert.doesNotMatch(text, /Annual/);
  assert.equal((html.match(/aria-pressed="true"/g) || []).length >= 2, true);
  // The picked card's button says Selected.
  assert.match(text, /Selected/);
});

test("yearly shows the per-month price, the yearly price and the savings", async () => {
  const text = words(await app.render(h(PlanCompare, { choice: c("crew", "year"), onChange() {} })));
  assert.match(text, /\$590 billed once a year, save \$118/);
  assert.match(text, /\$290 billed once a year, save \$58/);
  assert.match(text, /\$990 billed once a year, save \$198/);
  assert.match(text, /Crew is \$590 a year instead of \$708/);
  assert.match(text, /Picked: Crew, yearly, \$590 a year/);
});

test("a subscriber sees Your plan, and upgrade or switch on the other cards", async () => {
  const text = words(
    await app.render(h(PlanCompare, { choice: c("crew", "month", true), current: c("crew", "month", true), subscribed: true, onChange() {} })),
  );
  assert.match(text, /Your plan/);
  assert.match(text, /Switch to Solo/);
  assert.match(text, /Upgrade to Pro/);

  const solo = words(await app.render(h(PlanCompare, { choice: c("solo"), current: c("solo"), subscribed: true, onChange() {} })));
  assert.match(solo, /Upgrade to Crew/);
  assert.match(solo, /Upgrade to Pro/);

  const pro = words(await app.render(h(PlanCompare, { choice: c("pro"), current: c("crew", "month", true), subscribed: true, onChange() {} })));
  assert.match(pro, /Pro includes your website, so the \$15 add-on comes off/);
  assert.doesNotMatch(pro, /Most popular/);
  assert.doesNotMatch(pro, /Add the Website/);
});

// The card loads GET /api/billing itself, which the server drawing cannot answer, so its
// wiring is checked in its source, as the other Settings tests do.
test("the Settings card uses the panel for subscribing and changing, and keeps the preview and confirm", () => {
  const card = code("src/pages/SettingsBillingCard.jsx");
  assert.equal((card.match(/<PlanCompare\b/g) || []).length, 2);
  assert.doesNotMatch(card, /<Select\b/);
  assert.ok(card.includes(`open("checkout", choice)`));
  assert.match(card, /post\("preview", choice\)/);
  assert.match(card, /post\("change", \{ \.\.\.choice, proration_date: preview\?\.proration_date \}\)/);
  assert.match(card, /Confirm and pay \$\{formatMoney\(preview\.amount_due\)\}/);
  assert.match(card, /mixedChangeNote\(current, choice\)/);
  assert.match(card, /readUpgradeLink\(searchParams\)/);
  assert.match(card, /for \(const key of UPGRADE_PARAMS\) next\.delete\(key\)/);
  // Portal plan switching stays off: the portal is only opened for the card, invoices and cancel.
  assert.match(card, /open\("portal"\)/);
  assert.doesNotMatch(card, /Crew Job Tracker/);
});

test("the Settings card still loads", async () => {
  const html = await app.render(h(SettingsBillingCard), { path: "/settings?upgrade=1&plan=pro", auth: { user: OWNER, loading: false } });
  assert.match(words(html), /Your plan/);
});
