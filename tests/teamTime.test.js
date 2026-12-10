// Run with: npm test. Team, timesheets and chat review findings (R-092 to R-103): each rule
// as a plain function, and the screens that show it drawn by the real app on the server.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { NOT_KEPT_NOTE } from "../src/utils/chat.js";
import { ROLE_RULE, byName, deactivateWarning, deactivatedNotice, declineWarning, roleChange, whileSending } from "../src/utils/team.js";
import {
  addTimePeople,
  clockChoice,
  forgottenClockOutNote,
  forgottenClockOuts,
  jobChoices,
  weekWords,
  zoneHint,
} from "../src/utils/timeEntries.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let ClockBannerView;
let ColorPicker;
let ConfirmButton;

before(async () => {
  app = await startVite();
  ({ ClockBannerView } = await app.load("/src/components/time/ClockBanner.jsx"));
  ({ default: ColorPicker } = await app.load("/src/components/ColorPicker.jsx"));
  ({ default: ConfirmButton } = await app.load("/src/components/ConfirmButton.jsx"));
});

after(async () => {
  await app?.close();
});

const owner = { id: 1, username: "boss", name: "Ann Owner", role: "owner", timezone: "America/Chicago" };

// ---- R-092: forgotten clock-outs in the week's totals ----

test("R-092: Totals says how many entries were never clocked out", () => {
  const entries = [
    { id: 1, open: false, long_open: false },
    { id: 2, open: true, long_open: false },
    { id: 3, open: true, long_open: true },
  ];
  assert.equal(forgottenClockOuts(entries), 1);
  assert.equal(forgottenClockOuts(null), 0);
  assert.equal(forgottenClockOutNote(0), null);
  assert.equal(forgottenClockOutNote(1), "1 entry was never clocked out and is still counting. Fix it before payroll.");
  assert.equal(forgottenClockOutNote(3), "3 entries were never clocked out and are still counting. Fix them before payroll.");
  const page = code("src/pages/TimesheetsPage.jsx");
  assert.match(page, /forgottenClockOutNote\(forgottenClockOuts\(data\?\.entries\), !owner\)/);
  assert.match(page, /row\.long_open > 0 \?/);
});

test("R-092: an employee is told what they can do, not to fix entries they cannot edit", () => {
  const note = forgottenClockOutNote(1, true);
  assert.match(note, /clock out now and ask your boss to fix the time/);
  assert.doesNotMatch(note, /Fix it before payroll/);
  assert.equal(forgottenClockOutNote(0, true), null);
});

// ---- R-093: turning someone off who is on the clock ----

test("R-093: the notice says the person was clocked out, only when they were", () => {
  assert.equal(deactivatedNotice("Sam Lee", { id: 4 }), "Sam Lee was logged out and can no longer log in.");
  assert.equal(
    deactivatedNotice("Sam Lee", { id: 4, clocked_out: true }),
    "Sam Lee was logged out and can no longer log in. They were on the clock, so their clock was stopped. The time so far is kept.",
  );
  // Someone who also works for another company keeps that login.
  assert.equal(
    deactivatedNotice("Sam Lee", { id: 4 }, true),
    "Sam Lee can no longer open this company. They can still log in to the other company they work for.",
  );
  assert.match(deactivateWarning("Sam Lee", true), /They can still log in to the other company they work for\./);
  assert.doesNotMatch(deactivateWarning("Sam Lee", true), /logged out everywhere/);
  assert.match(
    code("src/pages/EmployeesPage.jsx"),
    /\(answer\) => deactivatedNotice\(employee\.name, answer, Boolean\(employee\.other_companies\)\)/,
  );
});

// ---- R-094: the owner's own clock on a job ----

test("R-094: the owner's job page offers Clock in, Clock out or Switch", () => {
  assert.equal(clockChoice({ can_clock_in: true, my_open_entry: null }, 7), "in");
  assert.equal(clockChoice({ can_clock_in: true, my_open_entry: { job_id: 7 } }, 7), "out");
  assert.equal(clockChoice({ can_clock_in: true, my_open_entry: { job_id: 8 } }, 7), "switch");
  // A finished job: nothing to clock in to, but a clock still running on it can be stopped.
  assert.equal(clockChoice({ can_clock_in: false, my_open_entry: null }, 7), null);
  assert.equal(clockChoice({ can_clock_in: false, my_open_entry: { job_id: 8 } }, 7), null);
  assert.equal(clockChoice({ can_clock_in: false, my_open_entry: { job_id: 7 } }, 7), "out");
  const card = code("src/components/time/JobTimeCard.jsx");
  assert.match(card, /api\(`\/api\/jobs\/\$\{jobId\}\/clock_out`, \{ method: "POST" \}\)/);
  assert.match(card, /body: choice === "switch" \? \{ switch: true \} : undefined/);
  assert.match(card, /notifyClockChanged\(\)/);
  // A refused clock (changed on another device) reloads the card so Switch can be offered.
  assert.match(card, /setClockError\(err\);[\s\S]{0,250}notifyClockChanged\(\);/);
});

// ---- R-095: adding time for anyone, from the job or from Timesheets ----

test("R-095: time can be added for anyone active, the job's crew first", () => {
  const crew = [{ id: 5, name: "Zed" }];
  const employees = [
    { id: 5, name: "Zed", is_active: true },
    { id: 7, name: "Cara", is_active: true },
    { id: 6, name: "Bo", is_active: true },
    { id: 8, name: "Gone", is_active: false },
  ];
  assert.deepEqual(addTimePeople(crew, employees, owner).map((person) => person.name), ["Zed", "Bo", "Cara", "Ann Owner"]);
  // The crew list did not load: the job's crew and the owner can still be picked.
  assert.deepEqual(addTimePeople(crew, null, owner).map((person) => person.id), [5, 1]);
  // Timesheets: no job yet, so everyone by name.
  assert.deepEqual(addTimePeople([], employees, owner).map((person) => person.id), [6, 7, 5, 1]);
});

test("R-095: from Timesheets the job is picked from the ones on that day", () => {
  const schedule = {
    jobs: [
      { id: 1, date: "2026-12-07", service_type: "Late job", client_name: "Night Owl" },
      { id: 2, date: "2026-12-08", service_type: "Windows", client_name: "Pat Client" },
      { id: 3, date: "2026-12-08", service_type: "Gutters", client_name: null },
    ],
  };
  assert.deepEqual(jobChoices(schedule, "2026-12-08"), [
    { id: 2, label: "Windows · Pat Client" },
    { id: 3, label: "Gutters" },
  ]);
  assert.deepEqual(jobChoices(null, "2026-12-08"), []);

  // The pop-up cannot be drawn here (it opens in the page's own layer), so its code is read.
  const modal = code("src/components/time/EntryModal.jsx");
  assert.match(modal, /const pickJob = !entry && !jobId;/);
  assert.match(modal, /`\/api\/schedule\?start=\$\{day\}&end=\$\{day\}`/);
  assert.match(modal, /job_id: jobId \|\| chosenJob/);
  // No job on that day: nothing can be sent.
  assert.match(modal, /disabled=\{saving \|\| \(pickJob && !chosenJob\)\}/);
  const page = code("src/pages/TimesheetsPage.jsx");
  assert.match(page, /onClick=\{\(\) => setEditing\("new"\)\}/);
  assert.match(page, /people=\{addTimePeople\(\[\], employees\.data, user\)\}/);
});

// ---- R-096: Decline and Deactivate ask first ----

test("R-096 leftover: Approve waits while a Decline is sending, and comes back if it fails", async () => {
  const seen = [];
  const setBusy = (value) => seen.push(value);
  let finish;
  const going = whileSending(setBusy, () => new Promise((resolve) => (finish = resolve)));
  // Held back as soon as it starts, before the answer comes.
  assert.deepEqual(seen, [true]);
  finish("gone");
  assert.equal(await going, "gone");
  // Done: the card goes away, so nothing lets go of busy.
  assert.deepEqual(seen, [true]);

  seen.length = 0;
  const failure = new Error("offline");
  await assert.rejects(whileSending(setBusy, async () => { throw failure; }), failure);
  assert.deepEqual(seen, [true, false]);

  const requests = code("src/pages/EmployeeJoinRequests.jsx");
  assert.match(requests, /onConfirm=\{\(\) =>[^]*?whileSending\(setBusy, async \(\) => \{\s*await api\(`\/api\/join_requests\/\$\{request\.id\}`, \{ method: "DELETE" \}\);/);
  assert.match(requests, /<Button\s+disabled=\{busy\}[^]*?<CheckIcon[^>]*\/>\s*Approve/);
});

test("R-096: Decline and Deactivate are two-step buttons that say what happens", async () => {
  assert.equal(
    declineWarning("Sam Lee"),
    "This removes Sam Lee's account and tells them by email. To join later they would have to sign up again.",
  );
  assert.match(deactivateWarning("Sam Lee"), /^Sam Lee is logged out everywhere right away and cannot log in\./);
  const requests = code("src/pages/EmployeeJoinRequests.jsx");
  assert.match(requests, /<ConfirmButton\s+label="Decline"\s+confirmLabel="Decline and remove"/);
  assert.doesNotMatch(requests, /<Button[^>]*>\s*Decline\s*<\/Button>/);
  const page = code("src/pages/EmployeesPage.jsx");
  assert.match(page, /<ConfirmButton\s+label="Deactivate"/);
  assert.match(page, /warning=\{deactivateWarning\(employee\.name, Boolean\(employee\.other_companies\)\)\}/);

  // The first tap only asks; it can look like the buttons beside it and be held back.
  const first = await app.render(
    h(ConfirmButton, { label: "Deactivate", confirmLabel: "x", variant: "danger-outline", className: "", disabled: true, onConfirm() {} }),
  );
  assert.equal(words(first), "Deactivate");
  assert.match(first, /<button[^>]*disabled/);
  assert.match(first, /text-danger/);
  // Left alone, it is the quiet text button it always was.
  const plain = await app.render(h(ConfirmButton, { label: "Delete entry", confirmLabel: "x", onConfirm() {} }));
  assert.match(plain, /-ml-3/);
  assert.doesNotMatch(plain, /disabled=""/);
});

// ---- R-097: one rule for managers and quoting ----

test("R-097: making someone a manager turns quoting on, making them an employee turns it off", () => {
  const sam = { id: 4, name: "Sam Lee", can_manage_clients: false, can_quote: false };
  assert.deepEqual(roleChange(sam), {
    body: { can_manage_clients: true, can_quote: true },
    notice: "Sam Lee is now a manager and can quote on site.",
  });
  assert.deepEqual(roleChange({ ...sam, can_manage_clients: true, can_quote: true }), {
    body: { can_manage_clients: false, can_quote: false },
    notice: "Sam Lee is now an employee and can no longer quote on site.",
  });
  assert.doesNotMatch(ROLE_RULE, /—/);
  const page = code("src/pages/EmployeesPage.jsx");
  assert.match(page, /const change = roleChange\(employee\);\s*patch\(change\.body, change\.notice\)/);
  assert.match(page, /\{ROLE_RULE\}/);
  // Add employee: the quoting box follows the Manager box until the owner picks.
  assert.match(page, /const canQuote = quoteChoice \?\? manager;/);
});

// ---- R-098: tap targets ----

test("R-098: color swatches and lunch day chips are 44px on touch screens", async () => {
  const html = await app.render(h(ColorPicker, { value: "#2563eb", onChange() {} }));
  const swatch = part(html, "button");
  assert.match(swatch, /pointer-coarse:h-11/);
  assert.match(swatch, /pointer-coarse:w-11/);
  assert.match(part(html, "label"), /pointer-coarse:h-11/);
  assert.match(code("src/components/LunchForm.jsx"), /pointer-coarse:min-h-11/);
});

// ---- R-099: the bar is not read out every minute ----

test("R-099: the On the clock bar is not a live region, but its problem line still is", async () => {
  const entry = { id: 5, job_id: 9, job_label: "Windows · Pat", clock_in_at: "2026-12-08T15:00:00Z", open: true, minutes: 0 };
  const now = Date.parse("2026-12-08T15:30:00Z");
  const html = await app.render(h(ClockBannerView, { entry, jobPath: "/jobs/9", now, busy: false, problem: "Could not clock out." }));
  assert.doesNotMatch(html, /role="status"/);
  assert.doesNotMatch(html, /aria-live/);
  assert.match(part(html, "p", "Could not clock out."), /role="alert"/);
});

// ---- R-100: which week ----

test("R-100: an older week is 'that week', not 'this week'", () => {
  assert.equal(weekWords(true), "this week");
  assert.equal(weekWords(false), "that week");
  const page = code("src/pages/TimesheetsPage.jsx");
  assert.doesNotMatch(page, /this week</);
  assert.doesNotMatch(page, /No time this week/);
  assert.match(page, /title=\{`No time \$\{whichWeek\}\.`\}/);
});

// ---- R-101: which time zone ----

test("R-101: Edit time says which time zone the times are in", () => {
  assert.equal(zoneHint("America/Chicago"), "Times are in Central Time (America/Chicago).");
  // An unknown zone still gets a plain line, never an error.
  assert.equal(zoneHint("Not/AZone"), "Times are in Not/AZone.");
  assert.match(code("src/components/time/EntryModal.jsx"), /<p className="text-xs text-muted">\{zoneHint\(zone\)\}<\/p>/);
});

// ---- R-102: chat's unsent-message line ----

test("R-102: the unsent-message line says device and page, not phone and app", () => {
  assert.equal(NOT_KEPT_NOTE, "Not saved on this device. Keep this page open until it sends.");
  const thread = code("src/chat/ChatThread.jsx");
  assert.match(thread, /\{NOT_KEPT_NOTE\}/);
  assert.doesNotMatch(thread, /this phone/);
});

test("R-102: a job photo that could not be kept says device and page too", () => {
  const photos = code("src/components/JobPhotos.jsx");
  assert.match(photos, /Not saved on this device\. Keep this page open until it sends\./);
  assert.doesNotMatch(photos, /Not saved on this phone/);
});

// ---- R-103: the crew list keeps its order ----

test("R-103: someone just added lands where a reload would put them", () => {
  const people = [
    { id: 3, name: "zoe Young" },
    { id: 2, name: "Adam Bell" },
    { id: 1, name: "adam Bell" },
    { id: 4, name: "Mia Cole" },
  ];
  assert.deepEqual(byName(people).map((person) => person.id), [1, 2, 4, 3]);
  // Accents are ignored the way the server ignores them: Émile sorts with the E names.
  assert.deepEqual(
    byName([{ id: 1, name: "Zoe Young" }, { id: 2, name: "Émile Roy" }]).map((person) => person.id),
    [2, 1],
  );
  // The list handed in is left as it was.
  assert.equal(people[0].id, 3);
  assert.match(code("src/pages/EmployeesPage.jsx"), /setData\(\(current\) => byName\(\[\.\.\.current, created\]\)\)/);
});
