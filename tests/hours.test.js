// Run with: npm test. Opening hours for the Hours block (src/site/hours.js): "Open now" on
// the business's own clock, whatever the visitor's, and the lines a week is shown as.
import assert from "node:assert/strict";
import process from "node:process";
import { test } from "node:test";
import {
  businessBlocks,
  clockIn,
  hoursShown,
  mapLink,
  openState,
  openWords,
  pageCovers,
  readWeek,
  timeText,
  townsShown,
  weekRows,
} from "../src/site/hours.js";

const at = (open, close) => ({ open, close });
const closed = { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
const WEEKDAYS = readWeek({ ...closed, mon: [at("08:00", "17:00")], tue: [at("08:00", "17:00")], wed: [at("08:00", "17:00")], thu: [at("08:00", "17:00")], fri: [at("08:00", "17:00")] });
const words = (week, zone, iso) => openWords(openState(week, zone, new Date(iso)));

test("times read as people say them", () => {
  assert.equal(timeText("08:00"), "8:00 AM");
  assert.equal(timeText("00:00"), "12:00 AM");
  assert.equal(timeText("12:30"), "12:30 PM");
  assert.equal(timeText("23:59"), "11:59 PM");
});

test("a week is tidied, and one with no hours is no week", () => {
  assert.equal(readWeek(null), null);
  assert.equal(readWeek([]), null);
  assert.equal(readWeek(closed), null);
  // Broken hours are left out, never shown.
  assert.equal(readWeek({ mon: [at("9", "5")], tue: "x", wed: [at("17:00", "08:00")], thu: [null] }), null);
  const week = readWeek({ mon: [at("13:00", "17:00"), at("08:00", "12:00")], extra: [at("01:00", "02:00")] });
  assert.deepEqual(week.mon, [at("08:00", "12:00"), at("13:00", "17:00")]);
  assert.deepEqual(Object.keys(week), ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
});

test("days with the same hours share a line", () => {
  assert.deepEqual(weekRows(WEEKDAYS), [
    { days: "Monday to Friday", times: "8:00 AM to 5:00 PM" },
    { days: "Saturday and Sunday", times: "Closed" },
  ]);
  const split = readWeek({ ...closed, mon: [at("08:00", "12:00"), at("13:00", "17:00")], wed: [at("08:00", "12:00")] });
  assert.deepEqual(weekRows(split), [
    { days: "Monday", times: "8:00 AM to 12:00 PM, 1:00 PM to 5:00 PM" },
    { days: "Tuesday", times: "Closed" },
    { days: "Wednesday", times: "8:00 AM to 12:00 PM" },
    { days: "Thursday to Sunday", times: "Closed" },
  ]);
});

test("open now is worked out on the business's clock", () => {
  // Monday 2026-12-14. Omaha is 6 hours behind UTC in December.
  assert.equal(words(WEEKDAYS, "America/Chicago", "2026-12-14T14:00:00Z"), "Open now");
  assert.equal(words(WEEKDAYS, "America/Chicago", "2026-12-14T13:59:00Z"), "Closed now. Opens today at 8:00 AM");
  // Closing time itself is closed.
  assert.equal(words(WEEKDAYS, "America/Chicago", "2026-12-14T23:00:00Z"), "Closed now. Opens Tue at 8:00 AM");
  assert.equal(words(WEEKDAYS, "America/Chicago", "2026-12-14T22:59:00Z"), "Open now");
});

test("open now across midnight, and on a closed day", () => {
  // Open late Friday and again early Saturday: one evening's work, split at midnight.
  const late = readWeek({ ...closed, fri: [at("18:00", "23:59")], sat: [at("00:00", "02:00")] });
  const zone = "America/New_York";
  // Friday 2026-12-18 11:30 PM in New York is 04:30 UTC on Saturday.
  assert.equal(words(late, zone, "2026-12-19T04:30:00Z"), "Open now");
  // Saturday 1:00 AM there: still open, on Saturday's hours.
  assert.equal(words(late, zone, "2026-12-19T06:00:00Z"), "Open now");
  // Saturday 3:00 AM: closed, and the next opening is Friday evening.
  assert.equal(words(late, zone, "2026-12-19T08:00:00Z"), "Closed now. Opens Fri at 6:00 PM");
  // Sunday, a closed day: when it opens next.
  assert.equal(words(WEEKDAYS, "America/Chicago", "2026-12-20T18:00:00Z"), "Closed now. Opens Mon at 8:00 AM");
  // Open only on Mondays, and it is Monday after closing: next Monday.
  const mondays = readWeek({ ...closed, mon: [at("08:00", "09:00")] });
  assert.equal(words(mondays, "America/Chicago", "2026-12-14T20:00:00Z"), "Closed now. Opens next Mon at 8:00 AM");
});

test("open now on the days the clocks change", () => {
  const sundays = readWeek({ ...closed, sun: [at("09:00", "17:00")] });
  const zone = "America/Chicago";
  // Sunday 2026-03-08: clocks go forward at 2 AM, so 9 AM is 14:00 UTC (not 15:00).
  assert.deepEqual(clockIn(zone, new Date("2026-03-08T14:00:00Z")), { day: "sun", minutes: 9 * 60 });
  assert.equal(words(sundays, zone, "2026-03-08T14:00:00Z"), "Open now");
  assert.equal(words(sundays, zone, "2026-03-08T13:59:00Z"), "Closed now. Opens today at 9:00 AM");
  // Sunday 2026-11-01: clocks go back at 2 AM, so 9 AM is 15:00 UTC.
  assert.equal(words(sundays, zone, "2026-11-01T14:59:00Z"), "Closed now. Opens today at 9:00 AM");
  assert.equal(words(sundays, zone, "2026-11-01T15:00:00Z"), "Open now");
});

test("open now in another time zone from the visitor's", () => {
  // The same moment is Monday morning in Tokyo and Sunday afternoon in Chicago.
  const moment = "2026-12-14T01:00:00Z";
  assert.equal(words(WEEKDAYS, "Asia/Tokyo", moment), "Open now");
  assert.equal(words(WEEKDAYS, "America/Chicago", moment), "Closed now. Opens Mon at 8:00 AM");
  // Whatever clock this machine is on.
  const before = process.env.TZ;
  try {
    for (const tz of ["UTC", "Pacific/Auckland", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      assert.equal(words(WEEKDAYS, "Asia/Tokyo", moment), "Open now", tz);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("no hours or an unknown time zone: nothing is said", () => {
  assert.equal(openState(null, "America/Chicago"), null);
  assert.equal(openState(WEEKDAYS, "Not/AZone"), null);
  assert.equal(clockIn("Not/AZone"), null);
  assert.equal(openWords(null), "");
});

test("what each block shows, and which Contact lines it covers", () => {
  const site = { business: { hours: WEEKDAYS, towns: ["Bellevue", " ", "Papillion"], region: "NE" } };
  assert.ok(hoursShown({ source: "business" }, site).week);
  assert.ok(hoursShown({}, site).week, "a block saved without a source reads the business");
  assert.equal(hoursShown({ source: "business" }, {}), null);
  assert.deepEqual(hoursShown({ source: "custom", custom: "9 to 5" }, {}), { text: "9 to 5" });
  assert.equal(hoursShown({ source: "custom", custom: "  " }, site), null);
  assert.deepEqual(townsShown({ source: "business" }, site), ["Bellevue", "Papillion"]);
  assert.deepEqual(townsShown({ source: "custom", towns: [{ name: "Ralston" }, { name: 5 }, null] }, site), ["Ralston"]);
  assert.deepEqual(townsShown({ source: "business" }, {}), []);
  assert.equal(mapLink("Bellevue", "NE"), "https://www.google.com/maps/search/?api=1&query=Bellevue%2C%20NE");
  assert.equal(mapLink("Ralston", ""), "https://www.google.com/maps/search/?api=1&query=Ralston");

  const content = [
    { type: "Contact", props: { hours: "9 to 5" } },
    { type: "Columns", props: { first: [{ type: "Hours", props: { source: "business" } }], second: [] } },
    { type: "ServiceArea", props: { source: "custom", towns: [] } },
  ];
  const found = businessBlocks(content);
  assert.deepEqual(found.map((block) => block.type), ["Hours", "ServiceArea"]);
  assert.deepEqual(pageCovers(found, site), { hours: true, area: false });
  assert.deepEqual(pageCovers(found, {}), { hours: false, area: false });
  assert.deepEqual(pageCovers(businessBlocks(undefined), site), { hours: false, area: false });
});
