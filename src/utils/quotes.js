// Quote helpers. The totals use the same integer math as server/quote_math.py, so
// the live totals in the editor always match what the server saves:
// - line total = quantity (hundredths) x unit price (cents) / 100, rounded half up
// - subtotal = sum of line totals
// - tax = subtotal x rate (basis points) / 10000, rounded half up, once
// - total = subtotal + tax
// BigInt keeps the products exact even near the limits.

import { normalizePhone } from "./smsConsent.js";

export const QUOTE_STATUSES = ["draft", "sent", "accepted", "declined"];

// Same limits as the server.
export const MAX_ITEMS = 50;
export const MAX_TITLE = 120;
// Room for a service's scope and exclusions under its name; most lines are a few words.
export const MAX_DESCRIPTION = 2000;
export const MAX_NOTES = 2000;
export const MAX_DECLINE_REASON = 500;
const MAX_QUANTITY = 999_999; // 9,999.99 in hundredths
const MAX_PRICE_CENTS = 99_999_999; // $999,999.99
const MAX_TAX_BP = 10_000; // 100%

// A new empty line for the item editor. key is only for React.
let nextKey = 0;
export function blankItem() {
  nextKey += 1;
  return { key: `new-${nextKey}`, description: "", quantity: "1", unit_price: "" };
}

// A price book item's name and detail as a line's description. A short detail follows the
// name on the same line; a long one (scope, exclusions) goes on its own lines under it.
export function lineDescription(item) {
  const detail = (item.description || "").trim();
  if (!detail) return String(item.name).slice(0, MAX_DESCRIPTION);
  const separator = detail.includes("\n") || detail.length > 80 ? "\n" : " - ";
  return `${item.name}${separator}${detail}`.slice(0, MAX_DESCRIPTION);
}

// A line's description as [its first line, everything under it].
export function splitDescription(text) {
  const [first, ...rest] = String(text || "").split("\n");
  return [first, rest.join("\n").trim()];
}

// A price book item as a new editor line: its name (and detail) and price, quantity 1.
export function priceBookLine(item) {
  return { ...blankItem(), description: lineDescription(item), unit_price: item.unit_price };
}

// A line nobody has typed in yet.
export function isBlankLine(line) {
  return !line.description.trim() && !String(line.unit_price).trim();
}

// Saved items as editor lines, or one blank line when there are none.
export function editorItems(items) {
  return items?.length
    ? items.map((item) => ({
        key: `item-${item.id}`,
        description: item.description,
        quantity: formatQuantity(item.quantity),
        unit_price: item.unit_price,
      }))
    : [blankItem()];
}

// Rows left completely empty are dropped before saving.
export function filledItems(items) {
  return items.filter((item) => item.description.trim() || item.unit_price.trim());
}

// The items JSON for POST or PATCH.
export function itemsBody(items) {
  return filledItems(items).map((item) => ({
    description: item.description.trim(),
    quantity: item.quantity.trim(),
    unit_price: item.unit_price.trim(),
  }));
}

// { index: { field: message } } for the lines that do not pass validateItem. Blank lines are skipped.
export function validateItems(items) {
  const itemErrors = {};
  items.forEach((item, index) => {
    if (!item.description.trim() && !item.unit_price.trim()) return;
    const found = validateItem(item);
    if (Object.keys(found).length) itemErrors[index] = found;
  });
  return itemErrors;
}

// "12", "1.5", "0.25", ".5" -> whole hundredths; null if it is not a number with at most 2 decimals.
export function parseHundredths(value) {
  const text = String(value ?? "").trim().replace(/,/g, "");
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(text);
  if (!match || (!match[1] && !match[2])) return null;
  const whole = Number(match[1] || "0");
  const fraction = Number((match[2] || "").padEnd(2, "0"));
  const result = whole * 100 + fraction;
  return Number.isSafeInteger(result) ? result : null;
}

function divideHalfUp(numerator, denominator) {
  return (2n * numerator + denominator) / (2n * denominator);
}

export function lineTotalCents(quantityHundredths, unitPriceCents) {
  return Number(divideHalfUp(BigInt(quantityHundredths) * BigInt(unitPriceCents), 100n));
}

export function taxCents(subtotalCents, taxRateBp) {
  return Number(divideHalfUp(BigInt(subtotalCents) * BigInt(taxRateBp), 10_000n));
}

// lines: [{ quantity, unit_price }] as typed. Lines that do not parse count as 0
// and are reported in invalid, so the totals never show a made-up number.
export function computeTotals(lines, taxRate) {
  let subtotal = 0;
  const lineTotals = lines.map((line) => {
    const quantity = parseHundredths(line.quantity);
    const unit = parseHundredths(line.unit_price);
    if (quantity === null || unit === null) return null;
    const total = lineTotalCents(quantity, unit);
    subtotal += total;
    return total;
  });
  const bp = parseHundredths(taxRate === "" ? "0" : taxRate);
  const tax = bp === null ? 0 : taxCents(subtotal, bp);
  return { lineTotals, subtotal, tax, total: subtotal + tax };
}

// Checks done in the browser before saving. The server repeats every one.
export function validateItem(line) {
  const errors = {};
  if (!line.description.trim()) errors.description = "Describe the work.";
  else if (line.description.trim().length > MAX_DESCRIPTION) errors.description = `At most ${MAX_DESCRIPTION} characters.`;
  const quantity = parseHundredths(line.quantity);
  if (quantity === null) errors.quantity = "A number, up to 2 decimals.";
  else if (quantity < 1 || quantity > MAX_QUANTITY) errors.quantity = "0.01 to 9,999.99.";
  const unit = parseHundredths(line.unit_price);
  if (unit === null) errors.unit_price = "An amount like 25.00.";
  else if (unit > MAX_PRICE_CENTS) errors.unit_price = "At most 999,999.99.";
  return errors;
}

export function validateTaxRate(value) {
  if (String(value).trim() === "") return null;
  const bp = parseHundredths(value);
  if (bp === null) return "A percent like 8.25.";
  if (bp > MAX_TAX_BP) return "0 to 100.";
  return null;
}

export function totalTooLarge(total) {
  return total > MAX_PRICE_CENTS;
}

// "1.50" -> "1.5", "2.00" -> "2", for "1.5 × Gutter cleaning".
export function formatQuantity(value) {
  const text = String(value);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

// "8.25" -> "8.25%", "0.00" -> "0%".
export function formatPercent(value) {
  return `${formatQuantity(value)}%`;
}

// "Nov 22, 2026" from "YYYY-MM-DD", read as a calendar day (no time zone shift).
export function formatDate(value) {
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// "Nov 2, 2026" from an ISO timestamp, in this device's time zone.
export function formatMoment(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Server errors for items: { items: { "0": { quantity: [...] } } } or { items: ["At most 50 items."] }.
export function itemErrorsFrom(error) {
  const items = error?.data?.errors?.items;
  if (!items || Array.isArray(items) || typeof items !== "object") return {};
  const first = (value) => (Array.isArray(value) ? value[0] : typeof value === "string" ? value : "");
  return Object.fromEntries(
    Object.entries(items).map(([index, fields]) => [
      index,
      Object.fromEntries(
        Object.entries(fields || {}).map(([field, messages]) => [field === "unit_price_cents" ? "unit_price" : field, first(messages)]),
      ),
    ]),
  );
}

// "Save and send" on a draft quote or invoice. save() runs only when there are unsaved
// edits; send() runs after it. Returns { saved, sent, sendError }:
// - sent: what send() answered. The page shows it once, when everything is done.
// - sendError: the save worked but the send did not. The page keeps the saved draft
//   (saved) and says so at page level, so the owner knows it was not sent.
// A failed save, or a failed send with nothing saved first, is thrown for the form to show.
// The page must not redraw the draft between the two steps: that would put the Send
// button back while the send is still going, and a second tap would send twice.
export async function saveThenSend({ dirty, save, send }) {
  const saved = dirty ? await save() : null;
  try {
    return { saved, sent: await send(), sendError: null };
  } catch (error) {
    if (!saved) throw error;
    return { saved, sent: null, sendError: error };
  }
}

// --- Words and rules shared by the owner's quote page and the visit page ----------------

// Asked before a sent quote goes back to draft, on both pages: the customer's link stops
// working, so it is never one tap.
export const REVISE_WARNING =
  "The link stops working until you send the quote again, so the customer cannot accept it while you edit.";
// Shown once the quote is a draft again.
export const REVISED_NOTICE = "Moved back to draft. The link works again once you send it.";

// Whether "Send it again" is offered on a sent quote: sending emails the link and also
// texts it, so an email or a phone number that can get texts is enough. Whether the text
// really goes (they agreed to texts, the day's limit) is the server's call, and the page
// says what happened after.
export function canSendAgain(quote) {
  if (!quote || quote.closed_reason) return false;
  return Boolean(quote.customer_email) || normalizePhone(quote.customer_phone) !== null;
}

// The line under "Send it again": what it really does for this quote. With no email on
// file nothing is emailed, so it does not say so.
export function sendAgainHint(quote) {
  return quote.customer_email
    ? "Send it again emails the link, and texts it too if they agreed to job texts."
    : "Send it again texts the link if they agreed to job texts. There is no email on this quote.";
}

// What a new quote starts with, from the client or request it is made for. The phone
// number comes along so the link can be texted (the server copies the same fields).
// A client's number is free text ("call after 5"): one the quote would refuse (the rule
// of phoneLooksValid in utils/requests.js) is left out, as the server does.
export function newQuoteStart(kind, source) {
  const phone = (source.phone || "").trim();
  const digits = phone.replace(/\D/g, "").length;
  const usable = phone.length <= 40 && /^\+?[0-9().\-\s]{7,30}$/.test(phone) && digits >= 7 && digits <= 15;
  return {
    title: kind === "request" ? source.service_type : "",
    customer_name: source.name,
    customer_email: source.email,
    customer_phone: usable ? phone : "",
    customer_address: source.address,
  };
}

// After "Someone else changed this quote": what the visit page's editor starts again
// from. The server sends the quote as it is now with the refusal, so nothing is fetched
// and the next save carries the right version. null when the refusal has no quote.
export function quoteFromConflict(error) {
  return error?.status === 409 && error.data?.quote ? error.data.quote : null;
}
