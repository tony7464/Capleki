import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, part, startVite, words } from "./ssr.js";

// QuickBooks Online v1 on the website: the public /quickbooks/disconnect page, the QuickBooks
// status badge on an invoice, and the notice when QuickBooks was connected in another mode.

let app;
let App;
let QuickBooksInvoiceBadge;

before(async () => {
  app = await startVite();
  ({ default: App } = await app.load("/src/App.jsx"));
  ({ default: QuickBooksInvoiceBadge } = await app.load("/src/components/QuickBooksInvoiceBadge.jsx"));
});

after(async () => {
  await app?.close();
});

const LOGGED_OUT = { user: null, loading: false };
const render = (path, auth = LOGGED_OUT) => app.render(h(App), { path, auth });

// --- /quickbooks/disconnect ---------------------------------------------------------

test("the QuickBooks disconnect page opens for someone who is not logged in", async () => {
  for (const auth of [LOGGED_OUT, { user: null, loading: true }]) {
    const html = await render("/quickbooks/disconnect", auth);
    assert.equal(words(part(html, "h1")), "QuickBooks Online disconnected");
    const text = words(html);
    assert.match(text, /connection to your QuickBooks Online company has ended/);
    assert.match(text, /Nothing already copied to QuickBooks is deleted/);
    assert.match(html, /href="\/settings#quickbooks"/);
    assert.doesNotMatch(text, /QuickBooks company ID/);
  }
});

test("the QuickBooks disconnect page shows ?realmId= as plain text, and ignores anything else", async () => {
  const html = await render("/quickbooks/disconnect?realmId=4620816365012345678");
  assert.match(words(html), /QuickBooks company ID: 4620816365012345678/);

  const odd = await render("/quickbooks/disconnect?realmId=%3Cscript%3Ealert(1)%3C%2Fscript%3E");
  assert.doesNotMatch(words(odd), /QuickBooks company ID/);
  assert.doesNotMatch(odd, /<script>alert/);

  const blank = await render("/quickbooks/disconnect?realmId=");
  assert.doesNotMatch(words(blank), /QuickBooks company ID/);
  const letters = await render("/quickbooks/disconnect?realmId=12ab");
  assert.doesNotMatch(words(letters), /QuickBooks company ID/);
});

test("the QuickBooks disconnect page never changes anything: it calls no API", () => {
  const page = code("src/pages/landing/QuickBooksDisconnectPage.jsx");
  assert.doesNotMatch(page, /\bapi\b|fetch\(|axios/);
  assert.match(code("src/App.jsx"), /path="\/quickbooks\/disconnect"/);
});

// --- Per-invoice QuickBooks badge -----------------------------------------------------

test("the invoice QuickBooks badge names each state, and shows nothing without a status", async () => {
  const cases = [
    ["copied", "Copied to QuickBooks"],
    ["waiting", "Waiting for QuickBooks"],
    ["problem", "QuickBooks problem"],
    ["voided", "Voided in QuickBooks"],
  ];
  for (const [status, label] of cases) {
    const html = await app.render(h(QuickBooksInvoiceBadge, { invoice: { quickbooks_status: status } }));
    assert.equal(words(html), label, status);
  }
  for (const status of [null, undefined, "something-new"]) {
    const html = await app.render(h(QuickBooksInvoiceBadge, { invoice: { quickbooks_status: status } }));
    assert.equal(words(html), "", String(status));
  }
  assert.equal(words(await app.render(h(QuickBooksInvoiceBadge, { invoice: null }))), "");
});

test("a QuickBooks problem on an invoice shows QuickBooks' reason", async () => {
  const html = await app.render(
    h(QuickBooksInvoiceBadge, { invoice: { quickbooks_status: "problem", quickbooks_error: "QuickBooks said: no" } }),
  );
  assert.match(html, /title="QuickBooks said: no"/);
  const copied = await app.render(
    h(QuickBooksInvoiceBadge, { invoice: { quickbooks_status: "copied", quickbooks_error: "old" } }),
  );
  assert.doesNotMatch(copied, /title=/);
});

test("the invoice page and the invoice list show the QuickBooks badge", () => {
  assert.match(code("src/pages/InvoiceDetail.jsx"), /<QuickBooksInvoiceBadge invoice=\{invoice\} \/>/);
  assert.equal((code("src/pages/InvoicesPage.jsx").match(/<QuickBooksInvoiceBadge invoice=\{invoice\} \/>/g) || []).length, 2);
});

// --- Mode mismatch on Settings -> QuickBooks ------------------------------------------

test("Settings -> QuickBooks asks to reconnect when the connection is from another mode", () => {
  const card = code("src/pages/SettingsQuickBooksCard.jsx");
  assert.match(card, /books\.environment_mismatch \? \(/);
  assert.match(card, /Nothing is\s+copied until you disconnect and connect QuickBooks again/);
  // Sync now stays off while the connection needs reconnecting, which includes a mismatch.
  assert.match(card, /disabled=\{busy \|\| books\.needs_reconnect\}/);
});

test("the invoice page shows QuickBooks' reason when the copy failed", () => {
  const page = code("src/pages/InvoiceDetail.jsx");
  assert.match(page, /invoice\.quickbooks_status === "problem" && invoice\.quickbooks_error/);
  assert.match(page, /QuickBooks could not copy this invoice/);
});
