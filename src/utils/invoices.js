// Invoice helpers. Totals use the same math as quotes (see utils/quotes.js).

export const INVOICE_STATUSES = ["draft", "sent", "paid", "void"];

// Stripe's smallest card charge; the server refuses to send a smaller invoice.
export const MIN_INVOICE_CENTS = 50;

export const MANUAL_METHODS = [
  ["cash", "Cash"],
  ["check", "Check"],
  ["other", "Other"],
];
export const MAX_PAYMENT_NOTE = 300;

export const PROVIDER_LABELS = {
  stripe: "Paid online (Stripe)",
  mock: "Paid online (test mode, mock)",
  manual: "Recorded by hand",
};

// The small heading over the total on the client's pay page. A voided invoice asks for
// nothing, so it never reads "Amount due".
export function amountHeading(status) {
  if (status === "paid") return "Paid";
  if (status === "void") return "Voided";
  return "Amount due";
}

// A bank payment (ACH) for this invoice that is still clearing, as the pay page should say it,
// or null. While one is clearing the page shows it instead of the Pay button, so nobody pays
// twice; the server refuses a second checkout anyway.
export function bankPaymentOnItsWay(invoice) {
  const clearing = invoice?.status === "sent" ? invoice.payment_processing : null;
  if (!clearing) return null;
  return {
    title: "Bank payment on its way",
    message:
      clearing.message ||
      `A bank payment of $${clearing.amount} is on its way. It can take a few business days to clear.`,
    note: "You do not need to pay again. This page shows your receipt once it clears.",
  };
}

// A bank payment for this invoice that did not go through, as the pay page should say it, or
// null. The Pay button shows again under it.
export function bankPaymentFailed(invoice) {
  const failed = invoice?.status === "sent" && !invoice.payment_processing ? invoice.payment_failed : null;
  if (!failed) return null;
  return {
    title: "Your bank payment did not go through",
    message: failed.message || `Your bank payment of $${failed.amount} did not go through. You can pay again below.`,
  };
}

// What the owner's invoice says about the client's bank payment: on its way (clearing) or
// failed, or null. tone is the Alert's.
export function ownerBankPayment(invoice) {
  if (invoice?.status !== "sent") return null;
  const clearing = invoice.payment_processing;
  if (clearing) {
    const since = clearing.since ? ` on ${new Date(clearing.since).toLocaleDateString()}` : "";
    return {
      tone: "info",
      title: "Bank payment on its way",
      text:
        `The client paid $${clearing.amount} by bank${since}. It can take a few business days to clear, and the ` +
        "invoice shows as paid then. Until it does, the pay link tells them it is on its way, and no reminders go out.",
    };
  }
  const failed = invoice.payment_failed;
  if (failed) {
    return {
      tone: "warning",
      title: "Bank payment did not go through",
      text:
        failed.message ||
        `The client's bank payment of $${failed.amount} did not go through. The pay link asks for the money again.`,
    };
  }
  return null;
}

// What "Mark paid" warns first while the client's bank payment is clearing, or null.
export function markPaidWarning(invoice) {
  const clearing = invoice?.status === "sent" ? invoice.payment_processing : null;
  if (!clearing) return null;
  return (
    `A bank payment of $${clearing.amount} from the client is still clearing. If you record this payment and the ` +
    "bank payment also clears, the client will have paid twice and you will need to refund one."
  );
}

// Back from Stripe, whether to keep checking for the payment: only while the invoice is
// still unpaid and no bank payment is known to be clearing (that one takes days, not seconds).
export function keepChecking(invoice) {
  return invoice?.status === "sent" && !invoice.payment_processing;
}

// What the owner is told after "Send reminder", from the server's answer and the address it
// went to. tone "danger": nothing was sent, so they can try again.
export function reminderResult(result, email) {
  if (!result) return null;
  if (result.email === "failed") {
    return { tone: "danger", text: "The reminder could not be sent. Nothing went to the client. Try again." };
  }
  if (result.email_delivery === "log") {
    return { tone: "muted", text: "Email is not set up yet, so the reminder was only written to the server log." };
  }
  return { tone: "muted", text: `Reminder sent to ${email}.` };
}

// The server sends one reminder a day at most (MIN_GAP in server/reminders.py), counting
// the automatic ones.
const REMINDER_GAP_MS = 20 * 60 * 60 * 1000;

// The email button a sent invoice shows. An overdue one gets "Send reminder" only: it and
// "Email it again" both email the client, and two buttons side by side read as the same thing.
// Once a reminder went out today the server would refuse another, so the button is
// "Email it again" until tomorrow: there is always one email button that works.
// While the client's bank payment is clearing there is none: they already paid, and the
// server refuses both emails.
export function sentEmailActions(invoice, now = Date.now()) {
  if (!invoice.customer_email || invoice.payment_processing) return [];
  if (!invoice.overdue) return ["resend"];
  const last = invoice.last_reminder_at ? new Date(invoice.last_reminder_at).getTime() : NaN;
  return now - last < REMINDER_GAP_MS ? ["resend"] : ["remind"];
}

// The second sentence of the overdue alert: what the owner can do about it, matching the
// button sentEmailActions gives.
export function overdueAdvice(invoice, now = Date.now()) {
  const [action] = sentEmailActions(invoice, now);
  if (action === "remind") return "Send reminder emails them the link again.";
  if (action === "resend") return "A reminder went out today. Email it again sends them the link once more.";
  return "Copy the link and send it yourself, or Revise the invoice to add their email.";
}

// What "Undo payment" asks first. Only for a payment recorded by hand (payment.can_undo).
export function undoPaymentWords(invoice) {
  const parts = [`${invoice.label} goes back to sent and unpaid`];
  if (invoice.job) parts.push("its job is no longer marked paid");
  const lines = [`${parts.join(", and ")}. The pay link asks for the money again.`];
  if (invoice.customer_email) lines.push(`${invoice.customer_name} already got a receipt by email. Let them know it was a mistake.`);
  return lines.join(" ");
}

// How the QuickBooks card names something it could not copy: the invoice's own number
// (INV-0012), never a database id. to: where the name links, or null.
export function quickBooksProblemName(problem) {
  const to = problem.invoice_id ? `/invoices/${problem.invoice_id}` : null;
  if (problem.kind === "invoice") return { text: problem.label ? `Invoice ${problem.label}` : "An invoice", to };
  if (problem.kind === "payment") return { text: problem.label ? `Payment for invoice ${problem.label}` : "A payment", to };
  return { text: "A client", to: null };
}

export function invoicePath(id, action = "") {
  return `/api/invoices/${id}${action}`;
}

export function publicInvoicePath(token, action = "") {
  return `/api/public/invoices/${encodeURIComponent(token)}${action}`;
}

// Whether a payment has a page in the Stripe Dashboard: an online Stripe payment with its
// PaymentIntent id. Mock and hand-recorded payments do not.
export function opensInStripe(payment) {
  return payment.provider === "stripe" && Boolean(payment.payment_intent_id);
}

// The Stripe mode a payment's own ids say it was taken in: true for live, false for test,
// null when none says. Stripe writes the mode into some ids, right after the prefix:
// Checkout Session ids start cs_test_ or cs_live_ (any other id written that way counts
// too, such as pi_test_). A PaymentIntent id is pi_ and random letters, so it says
// nothing, and no payment stores its mode otherwise.
export function paymentLive(payment) {
  for (const id of [payment.checkout_session_id, payment.payment_intent_id]) {
    const mode = /^[a-z]+_(test|live)_/.exec(id ?? "")?.[1];
    if (mode) return mode === "live";
  }
  return null;
}

// Whether a payment's Stripe link needs the server's mode: a Stripe payment whose own ids
// do not say which mode it was taken in.
export function needsServerMode(payment) {
  return opensInStripe(payment) && paymentLive(payment) === null;
}

// The server's Stripe mode from its GET /api/business/stripe answer, read the way Settings
// reads it: the live flag counts only while Stripe is configured, when Settings shows Live,
// Test mode, or Mock mode. true or false then. null with no answer, or while Stripe is not
// configured (unset, or refused, say live mode set with a test key): no mode is in use.
export function stripeLiveFrom(status) {
  return status?.configured ? (status.live ?? null) : null;
}

// The Stripe Dashboard page for a payment, so a flagged one can be refunded: in the test
// dashboard when the payment was taken in test mode, the live one for a live payment. The
// payment's own ids decide (paymentLive). When they do not say, serverLive does: the
// server's Stripe mode (stripeLiveFrom, through useStripeLive in hooks.js), where only
// false, the server saying test mode, gives the test dashboard; true, or no mode known,
// the live one.
export function stripePaymentUrl(payment, serverLive) {
  const live = paymentLive(payment) ?? serverLive;
  const mode = live === false ? "test/" : "";
  return `https://dashboard.stripe.com/${mode}payments/${encodeURIComponent(payment.payment_intent_id)}`;
}

// Why a client could not pay an invoice online right now, from the answer of
// GET /api/business/stripe, by the same rule the pay page uses on the server
// (online_payment_problem in routes/public_invoices.py). null when they can, and null
// while the answer is not in yet, so nothing is claimed that is not known.
// "unavailable": online payments are not set up on Capleki's side.
// "not_connected": the owner has not connected Stripe (or must connect it again).
// "not_ready": Stripe is connected but cannot take payments yet.
export function onlinePaymentProblem(stripe) {
  if (!stripe) return null;
  if (!stripe.configured) return "unavailable";
  if (!stripe.connected || !stripe.account_usable) return "not_connected";
  if (!stripe.charges_enabled) return "not_ready";
  return null;
}

// The warning's words for the owner: what is wrong, and whether Settings is where to fix it.
export function onlinePaymentWarning(stripe) {
  const problem = onlinePaymentProblem(stripe);
  if (!problem) return null;
  const why = {
    unavailable: "Online payment is not set up yet.",
    not_connected: "Stripe is not connected.",
    not_ready: "Stripe has not finished setting up your account.",
  }[problem];
  return {
    problem,
    title: "Your client cannot pay this online",
    text: `${why} The pay link will tell them to contact you. You can still send it and take cash or a check.`,
    fixInSettings: problem !== "unavailable",
  };
}
