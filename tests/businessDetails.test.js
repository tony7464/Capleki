// Run with: npm test. Settings, "Business details" (Track 4, piece 3a): trade, towns, city
// and state, hours, emergency calls and a license line, saved with PATCH /api/business.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  DAYS,
  HOURS_ERROR,
  OVERLAP_ERROR,
  TOWNS_ERROR,
  TOWN_ERROR,
  TRADES,
  addSecondHours,
  canAddHours,
  copyMonday,
  detailsBody,
  detailsChanged,
  detailsDraft,
  hoursBody,
  hoursDraft,
  hoursIssue,
  hoursProblem,
  pendingTown,
  townProblem,
  tradeLabel,
} from "../src/utils/businessProfile.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let Card;

before(async () => {
  app = await startVite();
  ({ default: Card } = await app.load("/src/pages/SettingsWebsiteDetailsCard.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Ann Owner", role: "owner", timezone: "America/Chicago", companies: [{ id: 1, role: "owner" }] };
const signedIn = { user: OWNER, loading: false, refresh: async () => OWNER };
const loaded = (data) => ({ data, setData() {}, error: null, retry() {}, retrying: false });

const NOTHING_SET = {
  timezone: "America/Chicago",
  trade: null,
  business_hours: null,
  emergency_calls: false,
  service_towns: null,
  business_city: null,
  business_region: null,
  license_text: null,
};
const WEEK = {
  mon: [{ open: "08:00", close: "12:00" }, { open: "13:00", close: "17:00" }],
  tue: [{ open: "08:00", close: "17:00" }],
  wed: [{ open: "08:00", close: "17:00" }],
  thu: [{ open: "08:00", close: "17:00" }],
  fri: [{ open: "08:00", close: "16:00" }],
  sat: [],
  sun: [],
};
const ALL_SET = {
  ...NOTHING_SET,
  trade: "plumbing",
  business_hours: WEEK,
  emergency_calls: true,
  service_towns: ["Omaha", "Bellevue"],
  business_city: "Omaha",
  business_region: "NE",
  license_text: "NE license 12345. Insured.",
};

// The server's copy, when this checkout has one (the website-only copy has no server folder).
const SERVER = new URL("../../server/business_profile.py", import.meta.url);

test("the trades, messages and street words are the server's", (t) => {
  if (!existsSync(SERVER)) return t.skip("no server folder here");
  const server = readFileSync(SERVER, "utf8");
  const tuple = server.match(/TRADES = \(([\s\S]*?)\)/)[1];
  assert.deepEqual(
    [...tuple.matchAll(/"([a-z_]+)"/g)].map(([, key]) => key),
    TRADES.map(([key]) => key),
  );
  for (const message of [HOURS_ERROR, OVERLAP_ERROR, TOWNS_ERROR, TOWN_ERROR]) assert.ok(server.includes(`"${message}"`), message);
  const serverWords = server.match(/STREET_WORDS = \(\s*"([^"]+)"\s*"([^"]+)"\s*\)/);
  const mine = readFileSync(new URL("../src/utils/businessProfile.js", import.meta.url), "utf8").match(
    /const STREET_WORDS =\s*"([^"]+)" \+\s*"([^"]+)";/,
  );
  assert.equal(serverWords[1] + serverWords[2], mine[1] + mine[2]);
  // The flat and suite number pattern is the same on both sides.
  const serverUnit = server.match(/UNIT_NUMBER = re\.compile\(r"([^"]+)", re\.IGNORECASE\)/)[1];
  const myUnit = readFileSync(new URL("../src/utils/businessProfile.js", import.meta.url), "utf8").match(/const UNIT_NUMBER = \/(.+)\/i;/)[1];
  assert.equal(serverUnit, myUnit);
});

test("the trade labels are the guided start's words, ending with Something else", () => {
  assert.deepEqual(
    TRADES.map(([, label]) => label),
    [
      "Plumbing",
      "Electrical",
      "Heating and cooling",
      "Roofing",
      "Landscaping and lawn",
      "Cleaning",
      "Painting",
      "Handyman",
      "Pressure washing",
      "Windows and gutters",
      "Something else",
    ],
  );
  assert.equal(tradeLabel("hvac"), "Heating and cooling");
  assert.equal(tradeLabel("astronaut"), "");
});

test("no hours saved starts every day closed, and a week closed every day sends no hours", () => {
  const draft = hoursDraft(null);
  assert.deepEqual(Object.keys(draft), DAYS.map(([day]) => day));
  assert.ok(Object.values(draft).every((day) => day.closed));
  assert.equal(hoursBody(draft), null);
  assert.equal(hoursProblem(draft), "");
  // Saved hours come back the same.
  assert.deepEqual(hoursBody(hoursDraft(WEEK)), WEEK);
});

test("hours that close before they open, are blank or overlap cannot be saved", () => {
  const draft = hoursDraft(WEEK);
  assert.equal(hoursProblem({ ...draft, tue: { closed: false, ranges: [{ open: "17:00", close: "08:00" }] } }), HOURS_ERROR);
  assert.equal(hoursProblem({ ...draft, tue: { closed: false, ranges: [{ open: "09:00", close: "09:00" }] } }), HOURS_ERROR);
  assert.equal(hoursProblem({ ...draft, tue: { closed: false, ranges: [{ open: "", close: "17:00" }] } }), HOURS_ERROR);
  const overlap = [{ open: "08:00", close: "13:00" }, { open: "12:00", close: "17:00" }];
  assert.equal(hoursProblem({ ...draft, wed: { closed: false, ranges: overlap } }), OVERLAP_ERROR);
  // A closed day's times do not count.
  assert.equal(hoursProblem({ ...draft, sat: { closed: true, ranges: [{ open: "17:00", close: "08:00" }] } }), "");
  // The problem names its day, so the card can show it there.
  assert.deepEqual(hoursIssue({ ...draft, wed: { closed: false, ranges: overlap } }), { day: "wed", message: OVERLAP_ERROR });
  assert.equal(hoursIssue(draft), null);
});

test("Copy Monday fills Tuesday to Friday and leaves the weekend", () => {
  const draft = { ...hoursDraft(null), mon: { closed: false, ranges: [{ open: "07:00", close: "15:00" }] } };
  const copied = copyMonday(draft);
  for (const day of ["tue", "wed", "thu", "fri"]) assert.deepEqual(copied[day], draft.mon);
  assert.equal(copied.sat.closed, true);
  assert.equal(copied.sun.closed, true);
  // A copy, not the same object: changing Tuesday later leaves Monday alone.
  assert.notEqual(copied.tue.ranges[0], draft.mon.ranges[0]);
  // While Monday is closed it copies nothing, so one tap never closes the week.
  const typed = { ...hoursDraft(WEEK), mon: { closed: true, ranges: [{ open: "08:00", close: "17:00" }] } };
  assert.equal(copyMonday(typed), typed);
});

test("a second set of hours splits a plain day for lunch, and stops at two", () => {
  const plain = { closed: false, ranges: [{ open: "08:00", close: "17:00" }] };
  const split = addSecondHours(plain);
  assert.deepEqual(split.ranges, [{ open: "08:00", close: "12:00" }, { open: "13:00", close: "17:00" }]);
  assert.equal(addSecondHours(split), split);
  const early = addSecondHours({ closed: false, ranges: [{ open: "06:00", close: "10:00" }] });
  assert.deepEqual(early.ranges[1], { open: "10:00", close: "22:00" });
  assert.equal(hoursProblem({ ...hoursDraft(null), mon: early }), "");
  // A day that runs late gets the new set before it opens, never on top of it.
  for (const [open, close] of [["06:00", "23:00"], ["10:00", "22:00"], ["00:00", "22:30"], ["00:30", "23:59"]]) {
    const day = addSecondHours({ closed: false, ranges: [{ open, close }] });
    assert.equal(day.ranges.length, 2, `${open} to ${close}`);
    assert.equal(hoursProblem({ ...hoursDraft(null), mon: day }), "", `${open} to ${close}: ${JSON.stringify(day.ranges)}`);
  }
  assert.deepEqual(addSecondHours({ closed: false, ranges: [{ open: "06:00", close: "23:00" }] }).ranges, [
    { open: "05:00", close: "06:00" },
    { open: "06:00", close: "23:00" },
  ]);
  // A day open from midnight to 23:59 has no room, so the button is not offered.
  const full = { closed: false, ranges: [{ open: "00:00", close: "23:59" }] };
  assert.equal(canAddHours(full), false);
  assert.equal(addSecondHours(full), full);
  assert.equal(canAddHours(split), false);
});

test("towns: town names only, no repeats, at most 40", () => {
  assert.equal(townProblem("Omaha", []), "");
  assert.equal(townProblem("Twentynine Palms", []), "");
  assert.equal(townProblem("Route 66", []), "");
  assert.equal(townProblem("12 Oak St", []), TOWN_ERROR);
  assert.equal(townProblem("400 W Main Street", []), TOWN_ERROR);
  assert.equal(townProblem("x".repeat(61), []), TOWN_ERROR);
  for (const unit of ["Suite 200", "Unit 5", "Apt 4", "apt. 4", "Ste #3", "#12 Omaha"]) assert.equal(townProblem(unit, []), TOWN_ERROR, unit);
  assert.equal(townProblem("Unity", []), "");
  assert.equal(townProblem("  OMAHA ", ["Omaha"]), "OMAHA is already on the list.");
  const forty = Array.from({ length: 40 }, (_value, index) => `Town ${index}`);
  assert.equal(townProblem("Bellevue", forty), TOWNS_ERROR);
});

test("the form sends every detail, with empty ones cleared, and is unchanged until edited", () => {
  assert.equal(detailsChanged(detailsDraft(NOTHING_SET), NOTHING_SET), false);
  assert.equal(detailsChanged(detailsDraft(ALL_SET), ALL_SET), false);
  assert.deepEqual(detailsBody(detailsDraft(NOTHING_SET)), {
    trade: null,
    service_towns: [],
    business_city: "",
    business_region: "",
    business_hours: null,
    emergency_calls: false,
    license_text: "",
  });
  assert.deepEqual(detailsBody(detailsDraft(ALL_SET)), {
    trade: "plumbing",
    service_towns: ["Omaha", "Bellevue"],
    business_city: "Omaha",
    business_region: "NE",
    business_hours: WEEK,
    emergency_calls: true,
    license_text: "NE license 12345. Insured.",
  });
  const edited = { ...detailsDraft(ALL_SET), city: "  La   Vista " };
  assert.equal(detailsChanged(edited, ALL_SET), true);
  assert.equal(detailsBody(edited).business_city, "La Vista");
});

test("a town typed but not added is saved with Save, or Save says why not", () => {
  const draft = detailsDraft(ALL_SET);
  assert.deepEqual(pendingTown("  La   Vista ", draft.towns), { name: "La Vista", problem: "" });
  assert.deepEqual(pendingTown("", draft.towns), { name: "", problem: "" });
  // Already on the list: nothing new, and nothing wrong.
  assert.deepEqual(pendingTown("omaha", draft.towns), { name: "", problem: "" });
  assert.deepEqual(pendingTown("12 Oak St", draft.towns), { name: "", problem: TOWN_ERROR });
  // The typed town makes the form changed, and goes in with the others.
  const typed = { ...draft, townText: "La Vista" };
  assert.equal(detailsChanged(typed, ALL_SET), true);
  assert.deepEqual(detailsBody(typed).service_towns, ["Omaha", "Bellevue", "La Vista"]);
  // One that cannot be saved still turns Save on, so pressing it shows the reason.
  const address = { ...draft, townText: "12 Oak St" };
  assert.equal(detailsChanged(address, ALL_SET), true);
  assert.deepEqual(detailsBody(address).service_towns, ["Omaha", "Bellevue"]);
  assert.equal(detailsChanged({ ...draft, townText: "OMAHA" }, ALL_SET), false);
});

test("the card for an owner with nothing set: every question, no made-up hours", async () => {
  const html = await app.render(h(Card, { business: loaded(NOTHING_SET) }), { path: "/settings", auth: signedIn });
  const text = words(html);
  assert.match(html, /id="business-details"/);
  for (const wording of [
    "Business details",
    "Used on your website. We will also use it on quotes and your request form later.",
    "Your trade",
    "Towns you work in",
    "City for search results",
    "State",
    "Hours",
    "Copy Monday to all weekdays",
    "Do you take emergency calls?",
    "License and insurance",
    "Only add what is true.",
    "Times are in Central Time.",
    "Untick Closed on Monday first.",
  ]) {
    assert.ok(text.includes(wording), wording);
  }
  const select = part(html, "select");
  assert.match(select, /<option value="" selected="">Pick your trade<\/option>/);
  assert.equal([...select.matchAll(/<option /g)].length, TRADES.length + 1);
  // Every day starts closed, so no time boxes show.
  assert.equal([...html.matchAll(/aria-label="Closed on [A-Za-z]+"[^>]*checked=""|checked=""[^>]*aria-label="Closed on/g)].length, 7);
  assert.doesNotMatch(html, /type="time"/);
  // No is picked for emergency calls; Save waits for a change.
  const radios = html.match(/<input type="radio"[^>]*>/g);
  assert.deepEqual(radios.map((radio) => /checked=""/.test(radio)), [false, true]);
  assert.match(part(html, "button", "Save"), /disabled=""/);
  // Copy Monday waits until Monday is open.
  assert.match(part(html, "button", "Copy Monday to all weekdays"), /disabled=""/);
  // The town box is named by its heading and described by its help line.
  const town = html.match(/<input[^>]*placeholder="Add a town, like Bellevue"[^>]*>/)[0];
  const labelledBy = town.match(/aria-labelledby="([^"]+)"/)[1];
  const describedBy = town.match(/aria-describedby="([^"]+)"/)[1];
  assert.match(html, new RegExp(`id="${labelledBy}">Towns you work in<`));
  assert.match(html, new RegExp(`id="${describedBy}"[^>]*>Type a town and press Enter\\.`));
  // Phones: 16px text in the boxes, and the Yes and No choices are 44px tall.
  assert.match(html, /<label class="flex min-h-11[^"]*"><input type="radio"/);
});

test("the card shows what is saved: the trade, town chips, times and the license line", async () => {
  const html = await app.render(h(Card, { business: loaded(ALL_SET) }), { path: "/settings", auth: signedIn });
  assert.match(part(html, "select"), /<option value="plumbing" selected="">Plumbing<\/option>/);
  assert.match(html, /aria-label="Remove Omaha"/);
  assert.match(html, /aria-label="Remove Bellevue"/);
  assert.match(html, /value="Omaha"/);
  assert.match(html, /value="NE"/);
  assert.match(html, /value="NE license 12345. Insured."/);
  // Monday has two sets of hours, Tuesday to Friday one each, the weekend none.
  assert.equal([...html.matchAll(/type="time"/g)].length, 2 * 6);
  assert.match(html, /aria-label="Monday opens"[^>]*value="08:00"/);
  assert.match(html, /aria-label="Monday opens again"[^>]*value="13:00"/);
  assert.match(html, /aria-label="Friday closes"[^>]*value="16:00"/);
  assert.match(html, /aria-label="Remove the second hours on Monday"/);
  assert.ok(!words(html).includes("Add more hours on Monday"));
  assert.ok(words(html).includes("Add more hours on Tuesday"));
  const radios = html.match(/<input type="radio"[^>]*>/g);
  assert.deepEqual(radios.map((radio) => /checked=""/.test(radio)), [true, false]);
});

test("bad hours show under their own day, with that day's time boxes marked", async () => {
  const bad = { ...ALL_SET, business_hours: { ...WEEK, wed: [{ open: "17:00", close: "08:00" }] } };
  const html = await app.render(h(Card, { business: loaded(bad) }), { path: "/settings", auth: signedIn });
  assert.ok(words(html).includes(`Wednesday: ${HOURS_ERROR}`));
  const wed = html.match(/<input[^>]*aria-label="Wednesday opens"[^>]*>/)[0];
  assert.match(wed, /aria-invalid="true"/);
  const noteId = wed.match(/aria-describedby="([^"]+)"/)[1];
  assert.match(html, new RegExp(`<p id="${noteId}"[^>]*>Wednesday: `));
  // Other days are not marked, and Save waits.
  assert.doesNotMatch(html.match(/<input[^>]*aria-label="Tuesday opens"[^>]*>/)[0], /aria-invalid/);
  assert.match(part(html, "button", "Save"), /disabled=""/);
});

test("the card waits for the business to load", async () => {
  const html = await app.render(h(Card, { business: { data: null, setData() {}, error: null, retry() {}, retrying: false } }), {
    path: "/settings",
    auth: signedIn,
  });
  assert.ok(words(html).includes("Business details"));
  assert.doesNotMatch(html, /<select/);
});

test("Settings shows the card after the time zone, with the business it already loads", () => {
  const page = code("src/pages/SettingsPage.jsx");
  assert.match(page, /<TimeZoneCard business=\{business\} \/>\s*<SettingsWebsiteDetailsCard business=\{business\} \/>/);
  const card = code("src/pages/SettingsWebsiteDetailsCard.jsx");
  assert.match(card, /api\("\/api\/business", \{ method: "PATCH", body \}\)/);
  // The town box and time boxes use 16px text on phones.
  assert.match(card, /className=\{cx\("field min-w-0 flex-1"/);
  assert.match(card, /cx\(TOUCH_FIELD, "min-w-0 md:text-sm"/);
  // A typed town that cannot be saved stops Save and says why.
  assert.match(card, /if \(pending\.problem\) return setTownIssue\(pending\.problem\);/);
});
