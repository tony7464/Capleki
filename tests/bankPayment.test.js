// Run with: npm test. A bank payment (ACH) that is still clearing: the pay page says it is on
// its way and shows no Pay button, so nobody pays twice. The server refuses a second checkout
// too (server/bank_payments.py); these check what the page does with its answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bankPaymentFailed,
  bankPaymentOnItsWay,
  keepChecking,
  markPaidWarning,
  ownerBankPayment,
  sentEmailActions,
} from "../src/utils/invoices.js";
import { code } from "./ssr.js";

const clearing = {
  amount: "148.82",
  amount_cents: 14882,
  since: "2026-12-10T15:00:00Z",
  message: "A bank payment of $148.82 is on its way. It can take a few business days to clear.",
};

test("a bank payment on its way is said plainly, with the amount", () => {
  const shown = bankPaymentOnItsWay({ status: "sent", can_pay: false, payment_processing: clearing });
  assert.equal(shown.title, "Bank payment on its way");
  assert.equal(shown.message, clearing.message);
  assert.match(shown.note, /do not need to pay again/);
  // Without the server's words, the page still says it with the amount.
  const plain = bankPaymentOnItsWay({ status: "sent", payment_processing: { amount: "20.00" } });
  assert.equal(plain.message, "A bank payment of $20.00 is on its way. It can take a few business days to clear.");
});

test("nothing is on its way without one, or once the invoice is paid or voided", () => {
  assert.equal(bankPaymentOnItsWay({ status: "sent", payment_processing: null }), null);
  assert.equal(bankPaymentOnItsWay({ status: "sent" }), null);
  assert.equal(bankPaymentOnItsWay({ status: "paid", payment_processing: clearing }), null);
  assert.equal(bankPaymentOnItsWay({ status: "void", payment_processing: clearing }), null);
  assert.equal(bankPaymentOnItsWay(null), null);
});

test("back from Stripe, the page stops checking once a bank payment is known to be clearing", () => {
  assert.equal(keepChecking({ status: "sent", payment_processing: null }), true);
  assert.equal(keepChecking({ status: "sent", payment_processing: clearing }), false);
  assert.equal(keepChecking({ status: "paid" }), false);
  assert.equal(keepChecking(null), false);
});

test("the pay page shows it instead of the Pay button", () => {
  const page = code("src/pages/PublicInvoicePage.jsx");
  assert.match(page, /const onItsWay = bankPaymentOnItsWay\(invoice\);/);
  // The Pay button is in the branch after onItsWay, so it never shows while a payment clears.
  const card = page.slice(page.indexOf("<InvoiceCard invoice={invoice}>"));
  assert.ok(card.indexOf("{onItsWay ? (") >= 0);
  assert.ok(card.indexOf("{onItsWay ? (") < card.indexOf("onClick={pay}"));
  // "Cannot pay online" is not shown on top of it, and polling stops.
  assert.match(page, /!invoice\.can_pay && !onItsWay/);
  assert.match(page, /if \(!keepChecking\(data\)\) return;/);
});

const failed = {
  amount: "148.82",
  amount_cents: 14882,
  at: "2026-12-12T15:00:00Z",
  message: "Your bank payment of $148.82 did not go through. You can pay again below.",
};

test("a bank payment that did not go through is said on the pay page, above the Pay button", () => {
  const shown = bankPaymentFailed({ status: "sent", payment_failed: failed });
  assert.equal(shown.title, "Your bank payment did not go through");
  assert.equal(shown.message, failed.message);
  assert.equal(bankPaymentFailed({ status: "sent", payment_failed: null }), null);
  assert.equal(bankPaymentFailed({ status: "paid", payment_failed: failed }), null);
  // A newer payment on its way wins.
  assert.equal(bankPaymentFailed({ status: "sent", payment_failed: failed, payment_processing: clearing }), null);
  const page = code("src/pages/PublicInvoicePage.jsx");
  assert.match(page, /const bankFailed = bankPaymentFailed\(invoice\);/);
  assert.ok(page.indexOf("{bankFailed && !confirming && (") < page.indexOf("onClick={pay}"));
});

test("the owner sees the client's bank payment on its way, or that it failed", () => {
  const owner = { status: "sent", payment_processing: { amount: "148.82", since: "2026-12-10T15:00:00Z" } };
  const shown = ownerBankPayment(owner);
  assert.equal(shown.tone, "info");
  assert.equal(shown.title, "Bank payment on its way");
  assert.match(shown.text, /^The client paid \$148\.82 by bank on /);
  assert.match(shown.text, /few business days/);
  const failure = ownerBankPayment({ status: "sent", payment_failed: { amount: "148.82", message: "It failed." } });
  assert.deepEqual([failure.tone, failure.title, failure.text], ["warning", "Bank payment did not go through", "It failed."]);
  assert.equal(ownerBankPayment({ status: "sent" }), null);
  assert.equal(ownerBankPayment({ status: "paid", payment_processing: clearing }), null);
  const page = code("src/pages/InvoiceDetail.jsx");
  // Shown before the overdue warning, which the server leaves off meanwhile anyway.
  assert.ok(page.indexOf("const bank = ownerBankPayment(invoice);") < page.indexOf("if (invoice.overdue) {"));
});

test("while it clears, the owner gets no email buttons or Revise, and Mark paid warns first", () => {
  const owner = { status: "sent", customer_email: "pat@example.com", overdue: false, payment_processing: clearing };
  assert.deepEqual(sentEmailActions(owner), []);
  assert.deepEqual(sentEmailActions({ ...owner, payment_processing: null }), ["resend"]);
  assert.match(markPaidWarning(owner), /^A bank payment of \$148\.82 from the client is still clearing\./);
  assert.match(markPaidWarning(owner), /paid twice/);
  assert.equal(markPaidWarning({ ...owner, payment_processing: null }), null);
  const page = code("src/pages/InvoiceDetail.jsx");
  assert.match(page, /\{!clearing && \(\s*<Button variant="secondary" onClick=\{\(\) => setConfirm\("revise"\)\}/);
  assert.match(page, /if \(clearing\) body\.confirm_clearing = true;/);
  assert.match(page, /err\.data\?\.reason === "clearing"/);
});
