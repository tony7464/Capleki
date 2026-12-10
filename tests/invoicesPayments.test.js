// Run with: npm test. The "Invoices and payments" review findings on the website (R-077 to
// R-089): each rule as a plain function, the pieces that can be drawn here drawn by the real
// app on the server, and the rest checked in the page's own code.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { ASYNC_EMPTY, asyncEdited, asyncFailed, asyncLoaded, asyncView } from "../src/utils/asyncState.js";
import {
  amountHeading,
  quickBooksProblemName,
  reminderResult,
  overdueAdvice,
  sentEmailActions,
  undoPaymentWords,
} from "../src/utils/invoices.js";
import { onPageRestored } from "../src/utils/pageRestore.js";
import { moneyNote } from "../src/utils/reports.js";
import { code, startVite, words } from "./ssr.js";

let app;
let CallBusiness;

before(async () => {
  app = await startVite();
  ({ CallBusiness } = await app.load("/src/components/PublicPage.jsx"));
});

after(async () => {
  await app?.close();
});

const failure = Object.assign(new Error("The range can be at most 400 days."), { status: 400 });

// --- R-081: the shared loading hook -------------------------------------------------

test("R-081: a load that works clears the error of the one before", () => {
  let state = asyncFailed(ASYNC_EMPTY, "/api/reports?start=a", failure);
  assert.equal(asyncView(state, "/api/reports?start=a").error, failure);
  // The person picks "6 months": the old error is not shown while it loads, or after.
  const loading = asyncView(state, "/api/reports?start=b");
  assert.deepEqual([loading.error, loading.loading, loading.current], [null, true, false]);
  state = asyncLoaded("/api/reports?start=b", { totals: 1 });
  assert.deepEqual(asyncView(state, "/api/reports?start=b"), { data: { totals: 1 }, current: true, error: null, loading: false, retrying: false });
  // Going back to the range that failed asks again from clean, not from the old error.
  assert.equal(asyncView(state, "/api/reports?start=a").error, null);
});

test("R-081: Try again shows it is trying until the answer or the next failure", () => {
  const path = "/api/stats?days=30";
  const failed = asyncFailed(ASYNC_EMPTY, path, failure, 0);
  assert.equal(asyncView(failed, path, 0).retrying, false);
  // The person taps Try again: the old error stays on screen, marked as being retried.
  const waiting = asyncView(failed, path, 1);
  assert.deepEqual([waiting.error, waiting.retrying, waiting.loading], [failure, true, false]);
  // It fails again: the button works once more.
  assert.equal(asyncView(asyncFailed(failed, path, failure, 1), path, 1).retrying, false);
  // It works: no error, nothing retrying.
  assert.equal(asyncView(asyncLoaded(path, {}), path, 1).retrying, false);
});

test("R-081: an answer is known by the path it was for, so last week's hours never show under this week's dates", () => {
  const lastWeek = asyncLoaded("/api/time_entries?start=w1", { entries: ["w1"] });
  const view = asyncView(lastWeek, "/api/time_entries?start=w2");
  // The hook still holds the old answer (Statistics keeps it on screen), but says it is not current.
  assert.deepEqual([view.data.entries[0], view.current, view.loading], ["w1", false, true]);
  // The same week asked again (after an edit) keeps what shows: no flash of "Loading".
  assert.equal(asyncView(lastWeek, "/api/time_entries?start=w1").loading, false);
  // A failed reload keeps the last answer and shows the error for this path.
  const failed = asyncFailed(lastWeek, "/api/time_entries?start=w1", failure);
  assert.deepEqual([asyncView(failed, "/api/time_entries?start=w1").error, failed.data.entries[0]], [failure, "w1"]);
  // A page's own change (the reply to a save) is the answer for the path it shows.
  const edited = asyncEdited(ASYNC_EMPTY, "/api/business", (old) => ({ was: old, name: "Acme" }));
  assert.deepEqual(asyncView(edited, "/api/business").data, { was: null, name: "Acme" });
  assert.equal(asyncEdited(edited, "/api/business", { name: "B" }).data.name, "B");
});

test("R-081: the hook uses these rules, and Reports, Statistics and Timesheets can ask again", () => {
  const hooks = code("src/hooks.js");
  const hook = hooks.slice(hooks.indexOf("export function useAsync"), hooks.indexOf("export function usePageRestored"));
  assert.match(hook, /setState\(asyncLoaded\(path, value\)\)/);
  assert.match(hook, /asyncFailed\(current, path, err, reloadKey\)/);
  assert.match(hook, /asyncView\(state, path, reloadKey\)/);
  const timesheets = code("src/pages/TimesheetsPage.jsx");
  assert.match(timesheets, /const data = loaded\.current \? loaded\.data : null;/);
  for (const page of ["TimesheetsPage", "ReportsPage", "StatsPage"]) {
    assert.match(code(`src/pages/${page}.jsx`), /disabled=\{retrying\}[\s\S]{0,80}\{retrying \? "Trying…" : "Try again"\}/, `${page} has a Try again button that shows it is trying`);
  }
  assert.match(code("src/pages/ReportsPage.jsx"), /aria-busy=\{loading \|\| undefined\}/);
});

// --- R-082: Back from Stripe --------------------------------------------------------

test("R-082: a page brought back by the Back button makes its buttons work again", () => {
  const listeners = {};
  const win = {
    addEventListener: (name, fn) => (listeners[name] = fn),
    removeEventListener: (name, fn) => listeners[name] === fn && delete listeners[name],
  };
  let resets = 0;
  const stop = onPageRestored(() => (resets += 1), win);
  // An ordinary first load is not a restore.
  listeners.pageshow({ persisted: false });
  assert.equal(resets, 0);
  listeners.pageshow({ persisted: true });
  assert.equal(resets, 1);
  stop();
  assert.equal(listeners.pageshow, undefined);

  assert.match(code("src/pages/PublicInvoicePage.jsx"), /usePageRestored\(\(\) => setPaying\(null\)\)/);
  assert.match(code("src/pages/SettingsPaymentsCard.jsx"), /usePageRestored\(\(\) => setConnecting\(false\)\)/);
  assert.match(code("src/pages/SettingsBillingCard.jsx"), /usePageRestored\(\(\) => setOpening\(false\)\)/);
  assert.match(code("src/pages/SettingsQuickBooksCard.jsx"), /usePageRestored\(\(\) => setBusy\(false\)\)/);
});

// --- R-078, R-085: the client's pay page ----------------------------------------------

test("R-078: the pay page gives a link to call the business, when it has a number", async () => {
  const html = await app.render(h(CallBusiness, { name: "Acme Gutters", phone: "(512) 555-0100" }));
  // The number shows as typed; the link dials digits only.
  assert.match(html, /href="tel:5125550100"/);
  assert.match(await app.render(h(CallBusiness, { name: "Acme", phone: "+1 512.555.0100 ext 4" })), /href="tel:\+15125550100"/);
  assert.doesNotMatch(await app.render(h(CallBusiness, { name: "Acme", phone: "ask for Sam" })), /<a /);
  assert.equal(words(html), "Call Acme Gutters: (512) 555-0100");
  assert.match(html, /tap-target/);
  assert.equal(words(await app.render(h(CallBusiness, { name: "Acme", phone: null }))), "");
  assert.equal(words(await app.render(h(CallBusiness, { name: null, phone: "555" }))), "Call the business: 555");
  // Shown by every line that says to contact the business: cannot pay online, voided, still
  // processing, a bank payment on its way, and one that did not go through.
  const page = code("src/pages/PublicInvoicePage.jsx");
  assert.match(page, /phone=\{invoice\.business_phone\}/);
  assert.equal(page.match(/\{call\}/g).length, 5);
});

test("R-085: a voided invoice does not say Amount due", () => {
  assert.equal(amountHeading("void"), "Voided");
  assert.equal(amountHeading("paid"), "Paid");
  assert.equal(amountHeading("sent"), "Amount due");
  assert.match(code("src/pages/PublicInvoicePage.jsx"), /\{amountHeading\(invoice\.status\)\}/);
});

// --- R-079: undo a payment recorded by mistake ----------------------------------------

test("R-079: Undo payment says what it changes before it does it", () => {
  const invoice = { label: "INV-0012", job: { id: 3 }, customer_email: "pat@example.com", customer_name: "Pat" };
  assert.equal(
    undoPaymentWords(invoice),
    "INV-0012 goes back to sent and unpaid, and its job is no longer marked paid. The pay link asks for the money again. " +
      "Pat already got a receipt by email. Let them know it was a mistake.",
  );
  assert.equal(
    undoPaymentWords({ label: "INV-0001", job: null, customer_email: null }),
    "INV-0001 goes back to sent and unpaid. The pay link asks for the money again.",
  );
  const page = code("src/pages/InvoiceDetail.jsx");
  // Only where the server allows it (a payment recorded by hand), and never on one tap.
  assert.match(page, /payment\.can_undo && onUndo && <UndoPayment/);
  assert.match(page, /title="Undo this payment\?"/);
  assert.match(page, /`\/payments\/\$\{payment\.id\}\/undo`/);
  assert.doesNotMatch(page, /It cannot be undone/);
});

// --- R-084, R-088: reminders -----------------------------------------------------------

test("R-084: a reminder that failed is not reported as sent", () => {
  assert.deepEqual(reminderResult({ email: "failed", email_delivery: "resend" }, "pat@example.com"), {
    tone: "danger",
    text: "The reminder could not be sent. Nothing went to the client. Try again.",
  });
  assert.equal(reminderResult({ email: "queued", email_delivery: "resend" }, "pat@example.com").text, "Reminder sent to pat@example.com.");
  assert.match(reminderResult({ email: "queued", email_delivery: "log" }, "pat@example.com").text, /only written to the server log/);
  assert.equal(reminderResult(null, "pat@example.com"), null);
  assert.match(code("src/pages/InvoiceDetail.jsx"), /told\.tone === "danger" && <Alert tone="danger">/);
});

test("R-088: an overdue invoice shows one email button, Send reminder", () => {
  assert.deepEqual(sentEmailActions({ customer_email: "pat@example.com", overdue: true }), ["remind"]);
  assert.deepEqual(sentEmailActions({ customer_email: "pat@example.com", overdue: false }), ["resend"]);
  assert.deepEqual(sentEmailActions({ customer_email: null, overdue: true }), []);
  const page = code("src/pages/InvoiceDetail.jsx");
  assert.match(page, /The client can still pay it from the link\. \{overdueAdvice\(invoice\)\}/);
  assert.doesNotMatch(page, /Email it again as a reminder/);
});

test("R-088: after today's reminder the button is Email it again, so one email button always works", () => {
  const now = Date.parse("2026-12-09T18:00:00Z");
  const overdue = { customer_email: "pat@example.com", overdue: true };
  // The server refuses a second reminder inside 20 hours; "Email it again" has no such limit.
  assert.deepEqual(sentEmailActions({ ...overdue, last_reminder_at: "2026-12-09T08:00:00Z" }, now), ["resend"]);
  assert.deepEqual(sentEmailActions({ ...overdue, last_reminder_at: "2026-12-08T21:00:00Z" }, now), ["remind"]);
  assert.deepEqual(sentEmailActions({ ...overdue, last_reminder_at: null }, now), ["remind"]);
  // The alert names the button that is really there, and never says "Add their email" on an
  // invoice that cannot be edited until it is revised.
  assert.equal(overdueAdvice({ ...overdue, last_reminder_at: null }, now), "Send reminder emails them the link again.");
  assert.equal(
    overdueAdvice({ ...overdue, last_reminder_at: "2026-12-09T08:00:00Z" }, now),
    "A reminder went out today. Email it again sends them the link once more.",
  );
  assert.equal(overdueAdvice({ customer_email: null, overdue: true }, now), "Copy the link and send it yourself, or Revise the invoice to add their email.");
});

test("R-079: a later action on the invoice clears the Payment undone notice", () => {
  const page = code("src/pages/InvoiceDetail.jsx");
  assert.match(page, /invoicePath\(id, "\/remind"\), \{ method: "POST" \}\);\s*setNotice\(null\);/);
});

// --- R-083: what the money words mean ---------------------------------------------------

test("R-083: Reports says its money is counted by invoice, and what the Dashboard adds", () => {
  assert.equal(
    moneyNote({ uninvoiced_cents: 10000, uninvoiced_jobs: 2 }),
    "Not counted above: $100.00 of completed work on 2 jobs with no invoice sent yet. The Dashboard counts it as owed.",
  );
  assert.match(moneyNote({ uninvoiced_cents: 6000, uninvoiced_jobs: 1 }), /on 1 job with no invoice/);
  // Never "matches the Dashboard": invoices carry sales tax, job prices do not.
  assert.equal(
    moneyNote({ uninvoiced_cents: 0, uninvoiced_jobs: 0 }),
    "Every completed job that is not paid has a sent invoice. The Dashboard counts job prices, so its Owed can differ by sales tax.",
  );
  const page = code("src/pages/ReportsPage.jsx");
  assert.match(page, /label="Collected on invoices"/);
  assert.match(page, /label="Owed on invoices"/);
  assert.match(page, /\{moneyNote\(data\.totals\)\}/);
  assert.match(code("src/pages/StatsPage.jsx"), /detail="Invoice payments received"/);
});

// --- R-086, R-087, R-089, R-077 -----------------------------------------------------------

test("R-086: invoice filter chips, tax links and Void are easy to hit on a phone", () => {
  // The chips are the shared StatusFilter now (R-153): 44px tall on touch screens.
  assert.match(code("src/pages/InvoicesPage.jsx"), /<StatusFilter name="invoice-status"/);
  assert.match(code("src/components/ui/StatusFilter.jsx"), /pointer-coarse:min-h-11/);
  // The tax links are real buttons now (the shared Button carries the 44px tap area).
  for (const path of ["src/components/tax/TaxRateHelper.jsx", "src/pages/SettingsTaxCard.jsx"]) {
    assert.doesNotMatch(code(path), /<button type="button" className="link text-xs"/, path);
  }
  assert.match(code("src/components/ui/styles.js"), /"tap-target inline-flex/);
  // Revise and Void no longer share a row.
  const detail = code("src/pages/InvoiceDetail.jsx");
  assert.doesNotMatch(detail, /grid grid-cols-2 gap-2">\s*<Button variant="secondary" onClick=\{\(\) => setConfirm\("revise"\)\}/);
  assert.match(detail, /border-t border-border pt-4">\s*<Button variant="danger-outline" block onClick=\{\(\) => setConfirm\("void"\)\}/);
});

test("R-087: QuickBooks problems are named by invoice number, with a link", () => {
  assert.deepEqual(quickBooksProblemName({ kind: "invoice", id: 812, label: "INV-0012", invoice_id: 812 }), {
    text: "Invoice INV-0012",
    to: "/invoices/812",
  });
  assert.deepEqual(quickBooksProblemName({ kind: "payment", id: 77, label: "INV-0012", invoice_id: 812 }), {
    text: "Payment for invoice INV-0012",
    to: "/invoices/812",
  });
  // Deleted since, or a customer: still no database id in front of the owner.
  assert.deepEqual(quickBooksProblemName({ kind: "invoice", id: 5, label: null, invoice_id: null }), { text: "An invoice", to: null });
  assert.deepEqual(quickBooksProblemName({ kind: "customer", id: 9, label: null, invoice_id: null }), { text: "A client", to: null });
  assert.doesNotMatch(code("src/pages/SettingsQuickBooksCard.jsx"), /#\{problem\.id\}/);
});

test("R-089: chart bars sit in a group, and the Reports range buttons say which is chosen", () => {
  const reports = code("src/pages/ReportsPage.jsx");
  const stats = code("src/pages/StatsPage.jsx");
  assert.doesNotMatch(reports, /role="img"/);
  assert.doesNotMatch(stats, /role="img"/);
  assert.match(reports, /role="group" aria-label="Completed work by month\. The numbers are in the table below\."/);
  assert.match(stats, /role="group"\s+aria-label="Completed work over the period\. The numbers are in the table below\."/);
  assert.match(reports, /aria-pressed=\{range === key\}/);
  assert.match(reports, /aria-pressed=\{range === "custom"\}/);
});

test("R-077: the empty Invoices list does not promise online payment before Stripe is connected", () => {
  const list = code("src/pages/InvoicesPage.jsx");
  assert.match(list, /can pay online once Stripe is connected in Settings\./);
  assert.doesNotMatch(list, /The client gets a link to pay online\./);
});
