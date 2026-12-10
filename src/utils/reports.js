import { formatMoney } from "./format.js";

// The line under the money tiles on Reports. Reports count money by invoice: "Collected" is
// invoice payments, "Owed" is sent invoices. The Dashboard counts jobs: "Owed" there is
// every completed job not marked paid, also one with no invoice yet. This line says what
// the difference is, so the two pages can be read together. The two are never said to be
// equal. totals: GET /api/reports totals.
export function moneyNote(totals) {
  const jobs = totals.uninvoiced_jobs || 0;
  // No "matches the Dashboard" here: an invoice total has sales tax and edited lines, a job
  // price does not, so the two can differ even when every job is invoiced.
  if (!jobs) {
    return "Every completed job that is not paid has a sent invoice. The Dashboard counts job prices, so its Owed can differ by sales tax.";
  }
  return (
    `Not counted above: ${formatMoney(totals.uninvoiced_cents)} of completed work on ${jobs} ${jobs === 1 ? "job" : "jobs"} ` +
    "with no invoice sent yet. The Dashboard counts it as owed."
  );
}
