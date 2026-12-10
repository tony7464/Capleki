// Run with: npm test. The Consistency findings (R-147 to R-158): colours that hold up in
// dark mode, one word for the people who pay, one way to show dates, one way to confirm a
// delete, the shared filter, search and icon pieces, and pop-up focus.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { dayCount, formatDate, formatDateTime } from "../src/utils/format.js";
import { JOB_STATUS_FILTERS, jobsQuery } from "../src/utils/jobs.js";
import { firstField, focusFirstField } from "../src/utils/modal.js";
import { cancelQuestion } from "../src/utils/visits.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let StatusFilter;
let SearchInput;
let IconButton;
let Alert;
let ConfirmButton;

before(async () => {
  app = await startVite();
  ({ StatusFilter } = await app.load("/src/components/ui/StatusFilter.jsx"));
  ({ SearchInput } = await app.load("/src/components/ui/SearchInput.jsx"));
  ({ IconButton } = await app.load("/src/components/ui/IconButton.jsx"));
  ({ Alert } = await app.load("/src/components/ui/Feedback.jsx"));
  ({ default: ConfirmButton } = await app.load("/src/components/ConfirmButton.jsx"));
});

after(async () => {
  await app?.close();
});

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function themes() {
  const css = code("src/index.css");
  return { light: css.slice(css.indexOf(":root {"), css.indexOf(".dark {")), dark: css.slice(css.indexOf(".dark {")) };
}

function token(block, key) {
  return block.match(new RegExp(`--${key}: (#[0-9a-f]{6});`))[1];
}

// ---- R-147: the tick on a green "done" box ----

test("R-147: the tick on a green done box is 4.5:1 or better in light and dark", () => {
  for (const [name, block] of Object.entries(themes())) {
    const ratio = contrast(token(block, "success-fg"), token(block, "success"));
    assert.ok(ratio >= 4.5, `${name}: ${ratio.toFixed(2)}:1`);
  }
  for (const path of ["src/components/ChecklistCard.jsx", "src/components/MaterialsCard.jsx", "src/pages/ShoppingListPage.jsx", "src/pages/NewVisitPage.jsx"]) {
    const file = code(path);
    assert.match(file, /bg-success text-success-fg/, path);
    assert.doesNotMatch(file, /bg-success text-white/, path);
  }
});

// ---- R-149: text box borders and the off switch ----

test("R-149: box borders and the off switch are 3:1 or better against cards and the page", () => {
  for (const [name, block] of Object.entries(themes())) {
    for (const behind of ["surface", "bg"]) {
      const ratio = contrast(token(block, "field-border"), token(block, behind));
      assert.ok(ratio >= 3, `${name}: field-border on ${behind} is ${ratio.toFixed(2)}:1`);
    }
    // The switch's light thumb stands out on the off track and on the violet on track.
    assert.ok(contrast("#ffffff", token(block, "field-border")) >= 3, name);
    assert.ok(contrast("#ffffff", token(block, "primary")) >= 3, name);
  }
  const css = code("src/index.css");
  for (const name of ["field", "field-sm"]) {
    const from = css.indexOf(`@utility ${name} {`);
    assert.match(css.slice(from, css.indexOf("\n}", from)), /border border-field-border/, name);
  }
  const toggle = code("src/components/ui/Switch.jsx");
  assert.match(toggle, /checked \? "bg-primary" : "bg-field-border"/);
  assert.match(toggle, /rounded-full bg-white shadow-card/);
});

// ---- R-150: already fixed; kept so it stays that way ----

test("R-150: role cards show keyboard focus and never turn the subtle colour on hover", () => {
  for (const path of ["src/pages/SignupPage.jsx", "src/pages/EmployeeJoinRequests.jsx"]) {
    const file = code(path);
    assert.match(file, /has-focus-visible:ring-4 has-focus-visible:ring-ring/, path);
    assert.doesNotMatch(file, /hover:bg-subtle/, path);
  }
});

// ---- R-151: client, not customer ----

test("R-151: the app calls the people who pay clients, on the cards and in the messages", () => {
  for (const path of ["src/pages/QuoteDetail.jsx", "src/pages/InvoiceDetail.jsx", "src/pages/JobDetail.jsx"]) {
    const file = code(path);
    assert.doesNotMatch(file, /title="Customer"/, path);
    assert.match(file, /title="Client"/, path);
  }
  assert.match(code("src/pages/QuoteDetail.jsx"), /emails it to the client\./);
  assert.match(code("src/pages/InvoiceDetail.jsx"), /emails it to the client\./);
  assert.match(code("src/pages/InvoicesPage.jsx"), /header: "Client"/);
  assert.match(code("src/pages/QuotesPage.jsx"), /header: "Client"/);
  assert.equal(cancelQuestion(undefined, true), "We will text or email the client if we can.");
  // Nothing on these screens says "customer" to the owner any more (field names aside).
  for (const path of [
    "src/pages/QuoteDetail.jsx",
    "src/pages/InvoiceDetail.jsx",
    "src/pages/JobDetail.jsx",
    "src/pages/SettingsMessagesCard.jsx",
    "src/components/VisitCard.jsx",
    "src/components/quotes/VisitQuoteCard.jsx",
    "src/utils/visits.js",
  ]) {
    const said = code(path)
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*)/.test(line))
      .join("\n")
      .replace(/customer_\w+|customerName|Customer(Details|Card|Step)\b/g, "");
    assert.doesNotMatch(said, /["'`>][^"'`<]*\b[Cc]ustomers?\b/, path);
  }
});

// ---- R-152: one way to show dates ----

test("R-152: one date and one date-and-time format, with the year only when it is not this year", () => {
  const now = new Date("2026-12-10T18:00:00Z");
  const zone = { timeZone: "America/Chicago", now, locale: "en-US" };
  assert.equal(formatDate("2026-12-08T15:30:00Z", zone), "Dec 8");
  assert.equal(formatDate("2025-12-08T15:30:00Z", zone), "Dec 8, 2025");
  assert.equal(formatDateTime("2026-12-08T15:30:00Z", zone), "Dec 8, 9:30 AM");
  assert.equal(formatDateTime("2025-12-08T15:30:00Z", zone), "Dec 8, 2025, 9:30 AM");
  // Shown in the business zone, not the device's: 3:30 UTC is still the day before in Chicago.
  assert.equal(formatDate("2026-03-02T03:30:00Z", zone), "Mar 1");
  // A calendar day is that day, with no zone shift.
  assert.equal(formatDate("2026-03-02", zone), "Mar 2");
  assert.equal(formatDate("2024-03-02", zone), "Mar 2, 2024");
  // Nothing, or nonsense, shows nothing.
  assert.equal(formatDate(null), "");
  assert.equal(formatDateTime("not a date"), "");
  // An unknown zone name still shows a date.
  assert.ok(formatDateTime("2026-12-08T15:30:00Z", { timeZone: "Nowhere/Here", now }).length > 5);
  assert.equal(dayCount(1), "1 day");
  assert.equal(dayCount(1.5), "1.5 days");
  assert.equal(dayCount(3), "3 days");
});

test("R-152: the copied formatters are gone, and the business zone is set at sign-in", () => {
  const copied = /toLocaleString\(undefined, \{ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" \}\)/;
  for (const path of [
    "src/components/ChecklistCard.jsx",
    "src/components/VisitCard.jsx",
    "src/components/MaterialsCard.jsx",
    "src/components/SignatureCard.jsx",
    "src/components/photos/PhotoLightbox.jsx",
    "src/pages/SettingsMessagesCard.jsx",
  ]) {
    assert.doesNotMatch(code(path), copied, path);
    assert.match(code(path), /formatDateTime\(/, path);
  }
  assert.doesNotMatch(code("src/pages/ClientDetail.jsx"), /toLocaleDateString\(\)/);
  assert.match(code("src/pages/InvoiceDetail.jsx"), /Last reminder \{formatShownDate\(invoice\.last_reminder_at\)\}/);
  assert.doesNotMatch(code("src/pages/ReportsPage.jsx"), /\} days`|\} days,/);
  assert.match(code("src/utils/admin.js"), /return formatDateTime\(iso\);/);
  assert.match(code("src/context/AuthContext.jsx"), /setBusinessTimeZone\(user\?\.timezone\);/);
});

// ---- R-153: Jobs gets the same pills and search as the other lists ----

test("R-153: the Jobs list sends its search, and has status pills like the other lists", () => {
  assert.equal(jobsQuery({ when: "upcoming", q: "  oak st " }), "when=upcoming&q=oak%20st");
  assert.equal(jobsQuery({ when: "", status: "completed", q: "" }), "status=completed");
  assert.deepEqual(JOB_STATUS_FILTERS, [["", "All"], ["scheduled", "Scheduled"], ["completed", "Completed"], ["cancelled", "Cancelled"]]);
  const page = code("src/pages/JobsPage.jsx");
  assert.match(page, /<StatusFilter name="job-status" options=\{JOB_STATUS_FILTERS\}/);
  assert.match(page, /<SearchInput label="Search jobs"/);
  for (const [path, name] of [["src/pages/InvoicesPage.jsx", "invoice-status"], ["src/pages/QuotesPage.jsx", "quote-status"], ["src/pages/RequestsPage.jsx", "request-status"]]) {
    const file = code(path);
    assert.match(file, new RegExp(`<StatusFilter name="${name}"`), path);
    assert.doesNotMatch(file, /function StatusFilter/, path);
    assert.match(file, /<SearchInput /, path);
  }
});

test("R-153: the shared pills are radios in a group, 44px on touch screens, and the search box has a label", async () => {
  const html = await app.render(h(StatusFilter, { name: "job-status", options: JOB_STATUS_FILTERS, value: "completed", onChange() {} }));
  assert.match(html, /role="radiogroup" aria-label="Status"/);
  assert.equal(html.match(/type="radio"/g).length, 4);
  assert.match(part(html, "label", "Completed"), /checked=""/);
  assert.match(html, /pointer-coarse:min-h-11/);
  const box = await app.render(h(SearchInput, { label: "Search jobs", value: "", onChange() {}, placeholder: "Search client" }));
  assert.match(words(box), /^Search jobs$/);
  assert.match(box, /type="search"/);
  assert.match(box, /class="field pl-9"/);
});

// ---- R-154: one way to confirm a delete ----

test("R-154: every delete asks with Cancel first, then a solid red button that names the thing", async () => {
  assert.match(code("src/components/ConfirmDelete.jsx"), /\{deleting \? "Deleting…" : label\}/);
  assert.doesNotMatch(code("src/components/ConfirmDelete.jsx"), /Confirm delete/);
  assert.match(code("src/components/JobList.jsx"), /\{busy \? "Deleting…" : "Delete job"\}/);
  assert.match(code("src/components/calendar/QuickViews.jsx"), /\{deleting \? "Deleting…" : copy\.label\}/);
  const lunch = code("src/components/LunchForm.jsx");
  assert.match(lunch, /"Delete lunch"/);
  assert.doesNotMatch(lunch, /Confirm delete/);
  // Cancel comes before the red button.
  assert.ok(lunch.indexOf("setConfirmDelete(false)") < lunch.indexOf('"Delete lunch"'));
  const remove = code("src/components/RemoveItemButton.jsx");
  assert.ok(remove.indexOf("Keep") < remove.indexOf("Remove\n"));
  assert.match(remove, /variant="danger"\s+size="sm"/);
  // ConfirmButton, asking: Cancel first, then the solid danger button.
  const source = code("src/components/ConfirmButton.jsx");
  assert.ok(source.indexOf("Cancel") < source.indexOf("{busy ? busyLabel : confirmLabel}"));
  assert.match(source, /confirmVariant = "danger",/);
  assert.match(source, /<Button variant=\{confirmVariant\} size="sm" onClick=\{confirm\}/);
  assert.ok(await app.render(h(ConfirmButton, { label: "Delete", confirmLabel: "Delete it", busyLabel: "Deleting…", onConfirm() {} })));
});

// ---- R-155: chat uses the shared kit ----

test("R-155: chat has no kit of its own; the icon button and inline error are shared", async () => {
  for (const path of [
    "src/chat/ChatDock.jsx",
    "src/chat/ChatThread.jsx",
    "src/chat/PushOffer.jsx",
    "src/chat/MessageBubble.jsx",
    "src/chat/NewConversation.jsx",
    "src/chat/GroupDetails.jsx",
    "src/chat/QuietHoursForm.jsx",
  ]) {
    const file = code(path);
    assert.doesNotMatch(file, /chatStyles|chatField|chatIconButton/, path);
    assert.doesNotMatch(file, /<p role="alert" className="text-sm font-medium text-danger">/, path);
  }
  // Chat's 16px, 44px text box is the kit's now, with the kit's stronger border.
  const kit = code("src/components/ui/styles.js");
  assert.match(kit, /export const TOUCH_FIELD =\s*"block w-full rounded-lg border border-field-border[^"]*py-2\.5 text-base/);
  assert.match(code("src/chat/QuietHoursForm.jsx"), /className=\{TOUCH_FIELD\}/);
  const button = await app.render(h(IconButton, { label: "Close chat", title: "Close", onClick() {} }, "x"));
  assert.match(button, /type="button"/);
  assert.match(button, /aria-label="Close chat"/);
  assert.match(button, /h-11 w-11/);
  const inline = await app.render(h(Alert, { tone: "danger", inline: true }, "Could not save."));
  assert.match(inline, /^<p role="alert" class="text-sm font-medium text-danger">Could not save\.<\/p>$/);
  // The boxed Alert is unchanged.
  assert.match(await app.render(h(Alert, { tone: "danger" }, "x")), /rounded-lg border/);
});

// ---- R-157: a pop-up opens with focus on its first field ----

function fakeField(props = {}) {
  return { tagName: "INPUT", type: "text", disabled: false, readOnly: false, tabIndex: 0, getAttribute: () => null, getClientRects: () => [1], focused: false, focus() { this.focused = true; }, ...props };
}

function fakeBody(fields) {
  return { querySelectorAll: () => fields, contains: (node) => fields.includes(node) };
}

test("R-157: the first field a person would type in is focused, not the Close button", () => {
  const hidden = fakeField({ type: "hidden" });
  const off = fakeField({ disabled: true });
  const unseen = fakeField({ getClientRects: () => [] });
  const skipped = fakeField({ tabIndex: -1 });
  const name = fakeField();
  const body = fakeBody([hidden, off, unseen, skipped, name]);
  assert.equal(firstField(body), name);
  assert.equal(focusFirstField(body, { coarse: false, active: null }), name);
  assert.equal(name.focused, true);
});

test("R-157: not on touch screens, not when a field already has focus, and nothing to focus is fine", () => {
  const name = fakeField();
  assert.equal(focusFirstField(fakeBody([name]), { coarse: true }), null);
  assert.equal(name.focused, false);
  const other = fakeField();
  assert.equal(focusFirstField(fakeBody([name, other]), { active: other }), null);
  assert.equal(name.focused, false);
  assert.equal(focusFirstField(fakeBody([]), {}), null);
  assert.equal(focusFirstField(null), null);
  const modal = code("src/components/ui/Modal.jsx");
  assert.match(modal, /focusFirstField\(bodyRef\.current, \{/);
  assert.match(modal, /<div ref=\{bodyRef\} className="overflow-y-auto/);
});

// ---- R-158: the stats tables on a phone ----

test("R-158: both Show as a table tables scroll sideways, and both say Completed", () => {
  for (const path of ["src/pages/StatsPage.jsx", "src/pages/ReportsPage.jsx"]) {
    const file = code(path);
    assert.match(file, /<div className="mt-2 overflow-x-auto">\s*<table className="w-full whitespace-nowrap/, path);
    assert.match(file, /<th className="py-1 text-right font-medium">Completed<\/th>/, path);
  }
  const stats = code("src/pages/StatsPage.jsx");
  assert.doesNotMatch(stats, /label="Sales"|"Sales by (week|day)"|>Sales</);
  assert.match(stats, /label="Completed work"/);
});
