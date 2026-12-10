// Run with: npm test. The domain wizard (track 4, piece 5c): its auto check stays under the
// server's limit, each record's words, the steps for each company, and what each step shows.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, startVite, words } from "./ssr.js";
import { ITEMS } from "../src/site/editor/checklistItems.js";
import {
  ADDRESS_HELP,
  addressParts,
  AUTO_EVERY,
  AUTO_FOR,
  AUTO_MOST,
  AUTO_DONE,
  AUTO_LINE,
  autoCheck,
  bothFound,
  COMPANIES,
  companySteps,
  firstStep,
  LOCK_WORDS,
  ownAddressLine,
  recordWord,
  STOP,
  TOO_MANY,
  WWW_HELP,
} from "../src/site/editor/domainSteps.js";

const SERVER = new URL("../../server/routes/sites.py", import.meta.url);
const MINUTE = 60 * 1000;

let app;
let DomainWizardBody;
before(async () => {
  app = await startVite();
  ({ DomainWizardBody } = await app.load("/src/site/editor/DomainWizard.jsx"));
});
after(async () => {
  await app?.close();
});

// Lets the answers of checks already started come back.
async function settle() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

test("the auto check runs every 2 minutes, at most 8 times, and none after 15 minutes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const at = [];
  const run = autoCheck(() => {
    at.push(Date.now());
  });
  t.mock.timers.tick(0);
  await settle();
  for (let minute = 1; minute <= 60; minute += 1) {
    t.mock.timers.tick(MINUTE);
    await settle();
  }
  assert.equal(at.length, 8);
  assert.equal(run.count(), 8);
  assert.deepEqual(at, [0, 2, 4, 6, 8, 10, 12, 14].map((minutes) => minutes * MINUTE));
  assert.ok(at.every((when) => when < AUTO_FOR));
  // Well under the server's 30 checks an hour per owner (sites.py), even with the window opened twice.
  assert.ok(AUTO_MOST * 2 < 30);
  assert.equal(AUTO_EVERY, 2 * MINUTE);
  assert.equal(AUTO_FOR, 15 * MINUTE);
});

test("the auto check stops on a 429, or when a check says there is nothing left to wait for", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let checks = 0;
  autoCheck(async () => {
    checks += 1;
    return checks === 2 ? STOP : null;
  });
  for (let minute = 0; minute <= 30; minute += 1) {
    t.mock.timers.tick(minute === 0 ? 0 : MINUTE);
    await settle();
  }
  assert.equal(checks, 2);
});

test("closing the wizard stops the auto check, and a failed check does not", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let checks = 0;
  const run = autoCheck(async () => {
    checks += 1;
    throw new Error("offline");
  });
  t.mock.timers.tick(0);
  await settle();
  t.mock.timers.tick(AUTO_EVERY);
  await settle();
  assert.equal(checks, 2);
  run.stop();
  t.mock.timers.tick(AUTO_FOR);
  await settle();
  assert.equal(checks, 2);
});

test("the server's limit on checks is still 30 an hour", { skip: !existsSync(SERVER) }, () => {
  const server = readFileSync(SERVER, "utf8");
  const route = server.slice(server.indexOf('@bp.get("/site/domain/check")'));
  assert.match(route.slice(0, 200), /@limiter\.limit\("30 per hour", key_func=user_key\)/);
  assert.match(route, /steps=steps/);
});

test("each record reads found, not found yet, or found somewhere else", () => {
  assert.equal(recordWord("cname", "ok"), "Found");
  assert.equal(recordWord("txt", "missing"), "Not found yet");
  assert.equal(recordWord("cname", "wrong"), "Found, but it points somewhere else");
  assert.equal(recordWord("txt", "wrong"), "Found, but it holds a different code");
  assert.equal(recordWord("txt", "unknown"), "Could not check just now");
  assert.equal(recordWord("txt", undefined), "");
  assert.equal(bothFound({ cname: "ok", txt: "ok" }), true);
  assert.equal(bothFound({ cname: "ok", txt: "wrong" }), false);
  assert.equal(bothFound(null), false);
});

test("the wizard opens on the step that fits", () => {
  assert.equal(firstStep({ name: "" }), 0);
  assert.equal(firstStep({ name: "www.ann.com", connected: false }), 1);
  assert.equal(firstStep({ name: "www.ann.com", connected: true }), 3);
  assert.equal(ownAddressLine({ name: "" }), "Use an address you own, like www.smithplumbing.com.");
  assert.equal(ownAddressLine({ name: "www.ann.com", connected: true }), "Connected. Your site is live at www.ann.com.");
});

test("an address is split the way a company's DNS page wants it", () => {
  assert.deepEqual(addressParts("www.smithplumbing.com", "_capleki.www.smithplumbing.com"), {
    bare: "smithplumbing.com",
    host: "www",
    proofHost: "_capleki.www",
    www: true,
  });
  assert.deepEqual(addressParts("www.smith.co.uk", "_capleki.www.smith.co.uk"), { bare: "smith.co.uk", host: "www", proofHost: "_capleki.www", www: true });
  assert.deepEqual(addressParts("shop.smith.com", "_capleki.shop.smith.com"), { bare: "smith.com", host: "shop", proofHost: "_capleki.shop", www: false });
});

test("each company has 3 or 4 steps, with forwarding only for a www address", () => {
  const www = addressParts("www.smithplumbing.com", "_capleki.www.smithplumbing.com");
  const shop = addressParts("shop.smithplumbing.com", "_capleki.shop.smithplumbing.com");
  assert.deepEqual(COMPANIES.map((company) => company.name), ["GoDaddy", "Namecheap", "Squarespace", "Cloudflare", "Other"]);
  for (const { key } of COMPANIES) {
    const steps = companySteps(key, www);
    assert.equal(steps.length, 4, key);
    assert.ok(steps.some((step) => step.includes("CNAME") && step.includes(": www.")), key);
    assert.ok(steps.some((step) => step.includes("TXT") && step.includes(": _capleki.www.")), key);
    assert.ok(steps.at(-1).includes("smithplumbing.com to https://www.smithplumbing.com."), key);
    assert.equal(companySteps(key, shop).length, 3, key);
    for (const step of steps) assert.ok(!step.includes("—"), step);
  }
  // Cloudflare's proxy hides the CNAME, so it has to be off.
  assert.ok(companySteps("cloudflare", www).some((step) => step.includes("DNS only")));
});

test("the checklist's domain item opens the wizard", () => {
  assert.equal(ITEMS.domain.action, "domain");
  assert.match(code("src/pages/WebsitePage.jsx"), /action === "domain"/);
  assert.match(code("src/site/editor/EditorDialogs.jsx"), /dialog === "domain"/);
});

const SITE = {
  revision: 3,
  domain: {
    available: true,
    name: "www.smithplumbing.com",
    connected: false,
    target: "crew-app.onrender.com",
    proof: { name: "_capleki.www.smithplumbing.com", value: "capleki-site=abc123" },
  },
};
const noop = () => {};
const body = (props) => h(DomainWizardBody, { site: SITE, onSaved: noop, onReload: noop, onClose: noop, autoStart: false, ...props });

test("step 1 asks for the address with the plan's help", async () => {
  const said = words(await app.render(body({ site: { ...SITE, domain: { ...SITE.domain, name: "", proof: null } } })));
  assert.ok(said.includes("Step 1 of 4"));
  assert.ok(said.includes("Your address"));
  assert.ok(said.includes(ADDRESS_HELP));
  assert.ok(said.includes(WWW_HELP));
  const html = await app.render(body({ site: { ...SITE, domain: { ...SITE.domain, name: "", proof: null } } }));
  assert.match(html, /placeholder="e.g. www.smithplumbing.com"/);
});

test("step 2 shows both records with Copy buttons and the company picker", async () => {
  const html = await app.render(body({ startAt: 1 }));
  const said = words(html);
  assert.ok(said.includes("Add two records where you bought it"));
  assert.ok(said.includes("CNAME") && said.includes("crew-app.onrender.com"));
  assert.ok(said.includes("TXT") && said.includes("_capleki.www") && said.includes("capleki-site=abc123"));
  assert.equal((html.match(/>Copy<\/button>/g) || []).length, 4);
  assert.ok(said.includes("Where did you buy it?"));
  for (const company of COMPANIES) assert.ok(said.includes(company.name), company.name);
});

test("step 3 checks, and step 4 explains the lock or says it is connected", async () => {
  const three = words(await app.render(body({ startAt: 2 })));
  assert.ok(three.includes("We check it"));
  assert.ok(three.includes("Changes can take up to an hour to show."));
  assert.ok(three.includes("Check now"));
  const four = words(await app.render(body({ startAt: 3 })));
  assert.ok(four.includes(LOCK_WORDS));
  const live = words(await app.render(body({ site: { ...SITE, domain: { ...SITE.domain, connected: true } } })));
  assert.ok(live.includes("Connected. Your site is live at www.smithplumbing.com."));
  assert.ok(!TOO_MANY.includes("—"));
});

test("Site settings sends the owner to the wizard instead of a box of its own", () => {
  const settings = code("src/site/editor/SiteSettingsDialog.jsx");
  assert.doesNotMatch(settings, /OwnAddress/);
  assert.doesNotMatch(settings, /body\.domain/);
  assert.match(settings, /onDomain/);
});

test("the auto check says when it has ended by itself, and not when the wizard closes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  // The schedule runs out: told once, after the last check has answered.
  let ends = 0;
  autoCheck(async () => null, { onEnd: () => (ends += 1) });
  for (let minute = 0; minute <= 30; minute += 1) {
    t.mock.timers.tick(minute === 0 ? 0 : MINUTE);
    await settle();
    if (minute < 14) assert.equal(ends, 0, `ended early, at minute ${minute}`);
  }
  assert.equal(ends, 1);
  // A check says stop (a 429, or both records found): told once.
  let stopped = 0;
  autoCheck(async () => STOP, { onEnd: () => (stopped += 1) });
  t.mock.timers.tick(0);
  await settle();
  t.mock.timers.tick(AUTO_FOR);
  await settle();
  assert.equal(stopped, 1);
  // Stopped from outside (the wizard closed), even with a check on its way: not told.
  let closed = 0;
  const run = autoCheck(async () => null, { onEnd: () => (closed += 1) });
  t.mock.timers.tick(0);
  run.stop();
  await settle();
  t.mock.timers.tick(AUTO_FOR);
  await settle();
  assert.equal(closed, 0);
});

test("step 3 says the wizard checks by itself only while it does", async () => {
  assert.equal(AUTO_LINE, "We also check by ourselves every 2 minutes while this is open.");
  assert.equal(AUTO_DONE, "Press Check now to look again.");
  const on = words(await app.render(body({ startAt: 2, autoStart: true })));
  assert.ok(on.includes(AUTO_LINE) && !on.includes(AUTO_DONE), on);
  const off = words(await app.render(body({ startAt: 2 })));
  assert.ok(off.includes(AUTO_DONE) && !off.includes(AUTO_LINE), off);
  const wizard = code("src/site/editor/DomainWizard.jsx");
  // It ends by itself (onEnd), or when Check now finds nothing left to wait for.
  assert.match(wizard, /autoCheck\(check, \{ onEnd: \(\) => setEndedFor\(runKey\) \}\)/);
  // It starts on reaching "We check it", not while the owner adds the records.
  assert.match(wizard, /if \(!autoStart \|\| !reached \|\| !asked \|\| site\.domain\.connected\) return undefined;/);
  assert.match(wizard, /if \(next >= 2\) setReached\(true\);/);
});

test("closing the wizard asks first only when an address is typed and not saved", () => {
  const wizard = code("src/site/editor/DomainWizard.jsx");
  assert.match(wizard, /<Modal title=\{WIZARD_TITLE\} onClose=\{onClose\} size="lg" dirty=\{dirty\}>/);
  assert.match(wizard, /const unsaved = \(typed \|\| ""\)\.trim\(\) !== \(asked \|\| ""\);/);
  // Told to the dialog whenever it changes; picking a company is not part of it.
  assert.match(wizard, /onDirty\?\.\(unsaved\);\s*\}, \[unsaved, onDirty\]\);/);
});
