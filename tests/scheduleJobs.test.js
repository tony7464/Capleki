// Run with: npm test. Schedule and jobs review findings (R-054 to R-075): each rule as a
// plain function, and the parts that can be drawn here drawn by the real app on the server.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { deleteJobCopy } from "../src/utils/deleteJob.js";
import { formatDay } from "../src/utils/format.js";
import {
  NOT_DELIVERED,
  SERIES_RULE,
  backState,
  isTouchTap,
  jobBack,
  jobFormKey,
  jobsEmptyNote,
  jobsOrderNote,
  jobsQuery,
  lastToldStamp,
  madeWithoutRepeat,
  oncePerMoment,
  repeatFailedError,
  repeatFailedNote,
  scheduleHint,
  scheduleJobPath,
  shoppingListText,
  withTick,
} from "../src/utils/jobs.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let JobList;
let RemoveItemButton;
let TryAgain;

before(async () => {
  app = await startVite();
  ({ default: JobList } = await app.load("/src/components/JobList.jsx"));
  ({ default: RemoveItemButton } = await app.load("/src/components/RemoveItemButton.jsx"));
  ({ default: TryAgain } = await app.load("/src/components/TryAgain.jsx"));
});

after(async () => {
  await app?.close();
});

const job = {
  id: 7,
  kind: "work",
  service_type: "Windows",
  client_name: "Pat Doe",
  client_id: 3,
  date: "2026-12-09",
  time: "09:00",
  duration_minutes: 60,
  assignees: [{ id: 4, name: "Sam Lee" }],
  status: "scheduled",
  paid: false,
  price_cents: 8000,
  notes: "",
  invoice: null,
};

// ---- R-054: the Jobs list opens on what is coming up ----

test("R-054: the Jobs list asks for upcoming jobs first and says so", () => {
  assert.equal(jobsQuery(), "when=upcoming");
  assert.equal(jobsQuery({ when: "past", status: "completed", paid: "false" }), "when=past&status=completed&paid=false");
  assert.equal(jobsQuery({ when: "" }), "");
  assert.equal(jobsOrderNote("upcoming"), "Today and later, soonest first.");
  assert.equal(jobsOrderNote("past"), "Before today, most recent first.");
  assert.equal(jobsEmptyNote("upcoming", false), "No upcoming jobs. Any earlier jobs are under Past.");
  const page = code("src/pages/JobsPage.jsx");
  assert.match(page, /useState\(DEFAULT_WHEN\)/);
  assert.match(page, /const query = jobsQuery\(\{ when, status, paid, q \}\)/);
  assert.doesNotMatch(page, /soonest date first/);
});

// ---- R-055: a job made without its repeat is never made twice ----

test("R-055: a failed repeat keeps the job, closes the form and links to the job", () => {
  const error = repeatFailedError({ id: 12 }, Object.assign(new Error("Ends on must be on or after the job's date."), { status: 400 }));
  assert.deepEqual(madeWithoutRepeat(error), { id: 12 });
  assert.equal(error.status, 400);
  assert.equal(
    repeatFailedNote(error),
    "The job was added, but it could not be set to repeat: Ends on must be on or after the job's date. " +
      "It is on the schedule once. Open the job to make it repeat.",
  );
  // Any other failure made nothing, so the form stays open to try again.
  assert.equal(madeWithoutRepeat(new Error("Network down")), null);
  assert.match(code("src/utils/series.js"), /throw repeatFailedError\(created, err\)/);
  for (const path of ["src/pages/JobsPage.jsx", "src/components/calendar/TeamSchedule.jsx"]) {
    const page = code(path);
    assert.match(page, /const job = madeWithoutRepeat\(err\);\s*if \(!job\) throw err;/, path);
    assert.match(page, /setRepeatProblem\(\{ job, text: repeatFailedNote\(err\) \}\)/, path);
  }
  // "Ends on" cannot be picked before the job's date.
  assert.match(code("src/components/JobForm.jsx"), /name="repeat_end" type="date" min=\{date \|\| undefined\}/);
});

// ---- R-056: a tick that is not saved goes back ----

test("R-056: a failed tick is put back, and the count with it", () => {
  const list = { items: [{ id: 1, done: false }, { id: 2, done: true }], done: 1, total: 2 };
  const ticked = withTick(list, 1, "done", true);
  assert.equal(ticked.done, 2);
  const back = withTick(ticked, 1, "done", false);
  assert.deepEqual(back, list);
  assert.equal(withTick({ items: [{ id: 5, got: false }], got: 0 }, 5, "got", true).got, 1);
  assert.equal(withTick(null, 1, "done", true), null);
  for (const [path, field] of [["src/components/ChecklistCard.jsx", "done"], ["src/components/MaterialsCard.jsx", "got"]]) {
    const card = code(path);
    assert.match(card, new RegExp(`if \\(!saved\\) setData\\(\\(current\\) => withTick\\(current, item\\.id, "${field}", item\\.${field}\\)\\)`), path);
  }
});

// ---- R-057: the Edit job form follows a series edit ----

test("R-057: the Edit job form is made again when price, service, notes or client change", () => {
  const key = jobFormKey(job);
  for (const change of [{ price_cents: 9000 }, { service_type: "Gutters" }, { notes: "Gate code 12" }, { client_id: 9 }]) {
    assert.notEqual(jobFormKey({ ...job, ...change }), key, JSON.stringify(change));
  }
  assert.equal(jobFormKey({ ...job }), key);
  assert.match(code("src/pages/JobDetail.jsx"), /key=\{jobFormKey\(job\)\}/);
});

// ---- R-058: the year when it is not this year ----

test("R-058: a day in another year shows the year", () => {
  const now = new Date(2026, 11, 9);
  assert.equal(formatDay("2026-12-08", "short", now, "en-US"), "Tue, Dec 8");
  assert.equal(formatDay("2025-12-08", "short", now, "en-US"), "Mon, Dec 8, 2025");
});

// ---- R-059: an estimate visit is free on the calendar too ----

test("R-059: the calendar quick view shows an estimate visit as free, not unpaid", () => {
  const view = code("src/components/calendar/QuickViews.jsx");
  assert.match(view, /\{estimate \? <Badge tone="primary">Estimate visit<\/Badge> : showMoney && <PaidBadge paid=\{job\.paid\} \/>\}/);
  assert.match(view, /\{estimate \? "Free" : formatMoney\(job\.price_cents\)\}/);
});

// ---- R-060: what the paid card counts ----

test("R-060: the dashboard card says it is this week's jobs that are paid", () => {
  const page = code("src/pages/DashboardPage.jsx");
  assert.match(page, /"paid_this_week_cents", "This week's jobs, paid"/);
  assert.doesNotMatch(page, /"Paid this week"/);
});

// ---- R-061: a job billed by an invoice links to it ----

test("R-061: a row with an invoice links to it in place of the Paid tick", async () => {
  const billed = { ...job, invoice: { id: 30, label: "INV-0012", status: "sent" } };
  const html = await app.render(h(JobList, { jobs: [billed, { ...job, id: 8 }], onUpdate() {}, showClient: true }));
  const link = part(html, "a", "Invoice INV-0012");
  assert.match(link, /href="\/invoices\/30"/);
  // The other row still has its tick.
  assert.equal((html.match(/type="checkbox"/g) || []).length, 2);
  assert.doesNotMatch(part(html, "a", "Invoice INV-0012"), /checkbox/);
});

// ---- R-062: a tap on an empty time adds a job ----

test("R-062: a tap adds a job, once, and the hint says tap on a touch screen", () => {
  assert.equal(isTouchTap({ type: "touchend" }), true);
  assert.equal(isTouchTap({ type: "mouseup" }), false);
  let time = 0;
  const once = oncePerMoment(500, () => time);
  assert.equal(once(), true);
  time = 200;
  assert.equal(once(), false);
  time = 900;
  assert.equal(once(), true);
  assert.match(scheduleHint({ owner: true, page: true, phone: true, touch: true }), /^Tap an empty time to schedule a job/);
  assert.match(scheduleHint({ owner: true, page: false, phone: false, touch: false }), /^Click an empty time/);
  assert.match(code("src/components/calendar/ScheduleCalendar.jsx"), /dateClick=\{handleDateClick\}/);
});

// ---- R-063 and R-065: 44px on phones ----

test("R-063: schedule controls and people chips are 44px on touch screens", () => {
  const calendar = code("src/components/calendar/ScheduleCalendar.jsx");
  assert.match(calendar, /Today[\s\S]*pointer-coarse:h-11/);
  assert.match(calendar, /aria-label="Previous" className="[^"]*pointer-coarse:h-11 pointer-coarse:w-11/);
  const legend = code("src/components/calendar/Legend.jsx");
  assert.match(legend, /capleki-chip-group[^"]*pointer-coarse:min-h-11/);
  assert.match(legend, /pointer-coarse:gap-2\.5/);
});

test("R-065: the list's Paid tick, status and delete buttons are easy to hit on a phone", async () => {
  const html = await app.render(h(JobList, { jobs: [job], onUpdate() {}, onDelete() {} }));
  assert.match(part(html, "label", "Paid"), /pointer-coarse:min-h-11/);
  assert.match(html, /<select[^>]*pointer-coarse:h-11/);
  assert.match(code("src/components/JobList.jsx"), /inline-flex gap-1 pointer-coarse:gap-3/);
});

// ---- R-064: remove asks first, and is not on top of edit ----

test("R-064: the X only asks; removing takes a second tap", async () => {
  const html = await app.render(h(RemoveItemButton, { label: "Remove primer", onRemove() {} }));
  const button = part(html, "button");
  assert.match(button, /aria-label="Remove primer"/);
  assert.match(button, /pointer-coarse:h-11 pointer-coarse:w-11/);
  assert.equal(words(html), "");
  // Asking puts focus on Keep; Keep and Escape put it back on the X.
  const source = code("src/components/RemoveItemButton.jsx");
  assert.match(source, /<Button variant="ghost" size="sm" autoFocus onClick=\{keep\}>/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /refocus\.current = false;\s*node\.focus\(\);/);
  assert.match(code("src/components/ChecklistCard.jsx"), /<RemoveItemButton/);
  assert.match(code("src/components/MaterialsCard.jsx"), /<RemoveItemButton label=\{`Remove \$\{item\.name\}`\}/);
  assert.match(code("src/components/OnMyWayCard.jsx"), /rounded-full border px-3 py-1\.5 text-sm font-medium pointer-coarse:min-h-11/);
  assert.match(code("src/pages/ShoppingListPage.jsx"), /pointer-coarse:min-h-11/);
  assert.match(code("src/components/JobPhotos.jsx"), /rounded-lg px-2\.5 py-1 text-xs font-medium pointer-coarse:min-h-11/);
});

// ---- R-066: a lead can open an estimate visit from the schedule ----

test("R-066: a lead gets a link to any estimate visit; other employees only to their own jobs", () => {
  const visit = { id: 5, kind: "estimate", assignees: [{ id: 9 }] };
  assert.equal(scheduleJobPath(visit, { owner: false, lead: true, selfId: 4 }), "/my-jobs/5");
  assert.equal(scheduleJobPath(visit, { owner: false, lead: false, selfId: 4 }), null);
  assert.equal(scheduleJobPath({ ...visit, kind: "work" }, { owner: false, lead: true, selfId: 4 }), null);
  assert.equal(scheduleJobPath(visit, { owner: false, lead: false, selfId: 9 }), "/my-jobs/5");
  assert.equal(scheduleJobPath(visit, { owner: true }), "/jobs/5");
});

// ---- R-067: the owner sees how to reach the customer on a work job ----

test("R-067: the owner's work job page has the Customer card", () => {
  const page = code("src/pages/JobDetail.jsx");
  const workSide = page.slice(page.indexOf('<Card title="Edit job"'));
  assert.match(workSide, /<CustomerCard job=\{job\} \/>\s*<InvoiceCard job=\{job\} \/>/);
});

// ---- R-068 and R-069: On my way ----

test("R-069: On my way says plainly the customer did not get it, and dates an old stamp", () => {
  assert.equal(NOT_DELIVERED.sms, "Texting is not turned on for this business yet, so the client did not get this. Call them instead.");
  assert.doesNotMatch(NOT_DELIVERED.email, /server log/);
  const now = new Date(2026, 11, 9, 15, 0);
  assert.equal(lastToldStamp(new Date(2026, 11, 9, 14, 15).toISOString(), now, "en-US"), "2:15 PM");
  assert.equal(lastToldStamp(new Date(2026, 11, 8, 14, 15).toISOString(), now, "en-US"), "Dec 8, 2:15 PM");
  assert.equal(lastToldStamp(new Date(2025, 11, 8, 14, 15).toISOString(), now, "en-US"), "Dec 8, 2025, 2:15 PM");
  const card = code("src/components/OnMyWayCard.jsx");
  assert.match(card, /NOT_DELIVERED\[result\.message\.channel\]/);
  assert.match(card, /lastToldStamp\(data\.last\.sent_at\)/);
  assert.doesNotMatch(card, /server log/);
});

// ---- R-070: one New quote button on a phone ----

test("R-070: the dashboard header's New quote is hidden on phones, where the floating one is", () => {
  assert.match(code("src/pages/DashboardPage.jsx"), /<ButtonLink to="\/visits\/new" className="max-md:hidden">/);
  assert.match(code("src/components/QuickAddButton.jsx"), /md:hidden/);
});

test("R-070: no list page shows a header New quote beside the floating one on a phone", () => {
  // Every plain link to /visits/new outside the floating button is hidden on phones.
  const files = readdirSync(new URL("../src/", import.meta.url), { recursive: true })
    .filter((file) => /\.jsx$/.test(file))
    .map((file) => `src/${file.replaceAll("\\", "/")}`)
    .filter((file) => file !== "src/components/QuickAddButton.jsx");
  const links = files.flatMap((file) => (code(file).match(/<ButtonLink to="\/visits\/new"[^>]*>/g) || []).map((tag) => [file, tag]));
  assert.deepEqual(links.map(([file]) => file).sort(), ["src/pages/DashboardPage.jsx", "src/pages/QuotesPage.jsx"]);
  for (const [file, tag] of links) assert.match(tag, /className="max-md:hidden"/, file);
});

// ---- R-071: back goes where the person came from ----

test("R-071: a job's back link returns to the page that opened it", () => {
  const jobs = { to: "/jobs", label: "Jobs" };
  assert.deepEqual(jobBack(backState("/schedule", "Schedule"), jobs), { to: "/schedule", label: "Schedule" });
  assert.deepEqual(jobBack(undefined, jobs), jobs);
  // Only a page of this app, with a name to show.
  assert.deepEqual(jobBack({ back: { to: "https://example.com", label: "x" } }, jobs), jobs);
  assert.deepEqual(jobBack({ back: { to: "//example.com", label: "x" } }, jobs), jobs);
  assert.deepEqual(jobBack({ back: { to: "/clients/3", label: " " } }, jobs), jobs);
  assert.match(code("src/pages/JobDetail.jsx"), /jobBack\(location\.state, \{ to: "\/jobs", label: "Jobs" \}\)/);
  assert.match(code("src/pages/MyJobDetail.jsx"), /jobBack\(location\.state, \{ to: "\/my-jobs", label: "My jobs" \}\)/);
  assert.match(code("src/pages/CalendarPage.jsx"), /state: backState\("\/calendar", "Calendar"\)/);
  assert.match(code("src/pages/ClientDetail.jsx"), /linkState=\{backState\(`\/clients\/\$\{client\.id\}`, client\.name\)\}/);
  assert.match(code("src/pages/ShoppingListPage.jsx"), /state=\{backState\("\/shopping", "Shopping list"\)\}/);
});

// ---- R-072: the shared list leaves out what is picked up ----

test("R-072: Share list leaves out items ticked on this screen", () => {
  const body = {
    jobs: [
      { job: { client_name: "Pat", service_type: "Windows", date: "2026-12-09", time: "09:00" }, items: [{ id: 1, name: "Squeegee" }, { id: 2, name: "Soap", quantity: "2" }] },
      { job: { client_name: "Lee", service_type: "Gutters", date: "2026-12-10", time: "10:00" }, items: [{ id: 3, name: "Ladder", kind: "tool" }] },
    ],
  };
  const text = shoppingListText(body, { 1: true, 3: true });
  assert.match(text, /- Soap \(2\)/);
  assert.doesNotMatch(text, /Squeegee|Ladder|Lee/);
  assert.match(shoppingListText(body, { 1: true, 2: true, 3: true }), /Everything is picked up\./);
  assert.match(code("src/pages/ShoppingListPage.jsx"), /shoppingListText\(data, got\)/);
});

// ---- R-073: what a series edit does to one-off changes ----

test("R-073: the series card says a series edit replaces a one-off change", () => {
  assert.match(SERIES_RULE, /replaces a one-off change/);
  assert.doesNotMatch(SERIES_RULE, /—/);
  const card = code("src/components/SeriesCard.jsx");
  assert.match(card, /\{SERIES_RULE\}/);
  assert.doesNotMatch(card, /Changes to one visit stay with that visit/);
});

// ---- R-074: what Delete job removes and keeps ----

test("R-074: Delete job says what else goes and what stays", () => {
  const { description } = deleteJobCopy({ kind: "work", series_id: null });
  assert.match(description, /signature, materials, and checklist ticks/);
  assert.match(description, /Its invoice and the time clocked on it are kept/);
});

// ---- R-075: Try again on owner pages ----

test("R-075: a page that did not load keeps its header and offers Try again", async () => {
  const html = await app.render(h(TryAgain, { error: new Error("Could not reach Capleki."), onRetry() {} }));
  assert.match(words(html), /Could not reach Capleki\. Try again$/);
  const busy = await app.render(h(TryAgain, { error: new Error("x"), onRetry() {}, retrying: true }));
  assert.match(part(busy, "button"), /disabled/);
  assert.match(words(busy), /Trying…/);
  for (const path of ["src/pages/DashboardPage.jsx", "src/pages/JobsPage.jsx", "src/pages/JobDetail.jsx"]) {
    const page = code(path);
    assert.match(page, /<TryAgain/, path);
    assert.doesNotMatch(page, /if \(error\) return <ErrorMessage error=\{error\} \/>;/, path);
  }
});
