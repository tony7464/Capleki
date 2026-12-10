// Run with: npm test. The "fix first" review findings on the website: each rule as a plain
// function, and the screens that show it drawn by the real app on the server.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { onlinePaymentProblem, onlinePaymentWarning } from "../src/utils/invoices.js";
import { linkBeingFollowed, warnBeforeUnload } from "../src/utils/leaveGuard.js";
import { closeStep, holdOpen, isBackdropClick, isFormEntry, onBackdrop } from "../src/utils/modal.js";
import { saveThenSend } from "../src/utils/quotes.js";
import { clockOutProblem, clockProblemFor, problemShown } from "../src/utils/timeEntries.js";
import { cancelQuestion, cancelVisitBody, cancelledNotice, tellWays } from "../src/utils/visits.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let bookingFailure;
let CompaniesCard;
let ClockBannerView;
let CancelVisitConfirm;
let OnlinePaymentWarning;
let JoinError;

before(async () => {
  app = await startVite();
  // Through Vite, as the page loads it (it reads other app files).
  ({ bookingFailure } = await app.load("/src/utils/booking.js"));
  ({ default: CompaniesCard } = await app.load("/src/pages/AccountCompanies.jsx"));
  ({ ClockBannerView } = await app.load("/src/components/time/ClockBanner.jsx"));
  ({ CancelVisitConfirm } = await app.load("/src/components/VisitCard.jsx"));
  ({ default: OnlinePaymentWarning } = await app.load("/src/components/OnlinePaymentWarning.jsx"));
  ({ JoinError } = await app.load("/src/pages/AcceptInvitePage.jsx"));
});

after(async () => {
  await app?.close();
});

const failed = (status, errors, extra = {}) =>
  Object.assign(new Error("x"), { status, data: errors ? { errors, ...extra } : extra });
const noSignal = new TypeError("Failed to fetch");

// ---- R-016: an employer-given password and a second company ----

test("the Companies card says to choose your own password first, and offers no way to join or start", async () => {
  const company = { id: 1, business_name: "Ann Co", role: "employee", current: true, pending: false, usable: true };
  const eli = { id: 2, name: "Eli", role: "employee", companies: [company] };
  const auth = (user) => ({ user, loading: false, refresh: async () => {}, switchCompany: async () => {} });

  const held = await app.render(h(CompaniesCard), { path: "/account", auth: auth({ ...eli, needs_own_password: true }) });
  assert.match(words(held), /Choose your own password first\. Your employer set the one you use now\./);
  assert.match(held, /href="#change-password"/);
  assert.doesNotMatch(words(held), /Ask to join|Start my company/);

  const free = await app.render(h(CompaniesCard), { path: "/account", auth: auth({ ...eli, needs_own_password: false }) });
  assert.match(words(free), /Ask to join/);
  assert.match(words(free), /Start my company/);
  assert.doesNotMatch(words(free), /Choose your own password first/);
});

test("the invite page sends someone on an employer-given password to where they can change it", async () => {
  const words403 = "Choose your own password first. Your employer set the one you use now.";
  const refused = Object.assign(new Error(words403), { status: 403, data: { code: "needs_own_password" } });
  const html = await app.render(h(JoinError, { error: refused }), { path: "/invite/abc" });
  assert.match(words(html), /Choose your own password first\. Your employer set the one you use now\. Change password/);
  assert.match(html, /href="\/account#change-password"/);
  // Any other refusal is only its own sentence.
  const other = await app.render(h(JoinError, { error: Object.assign(new Error("Wrong email or password"), { status: 401, data: {} }) }), { path: "/invite/abc" });
  assert.equal(words(other), "Wrong email or password");
  assert.doesNotMatch(other, /change-password/);
  assert.equal(await app.render(h(JoinError, { error: null }), { path: "/invite/abc" }), "");
});

// ---- R-090 and R-091: the "On the clock" bar ----

test("a clock-out that fails says so, and says the person is still clocked in", () => {
  assert.equal(clockOutProblem(noSignal), "No connection. You are still clocked in. Try again.");
  assert.equal(clockOutProblem(failed(500)), "Could not clock out. You are still clocked in. Try again.");
  assert.equal(clockOutProblem(failed(404)), "Could not clock out. You are still clocked in. Try again.");
  // The server says they are not on the clock: nothing to say, the bar goes away.
  assert.equal(clockOutProblem(failed(409, { clock: ["You are not clocked in."] }, { code: "not_clocked_in" })), null);
});

test("the bar always has Clock out, even for a job that is gone, and shows the problem line", async () => {
  const entry = { id: 5, job_id: null, job_label: "Windows · Pat", clock_in_at: "2026-12-08T15:00:00Z", minutes: 30 };
  const now = Date.parse("2026-12-08T15:30:00Z");
  const gone = await app.render(h(ClockBannerView, { entry, jobPath: null, now, busy: false, problem: null }));
  assert.match(words(part(gone, "button")), /^Clock out$/);
  assert.doesNotMatch(words(gone), /Open job/);
  assert.doesNotMatch(gone, /role="alert"/);

  const problem = "No connection. You are still clocked in. Try again.";
  const stuck = await app.render(
    h(ClockBannerView, { entry: { ...entry, job_id: 9 }, jobPath: "/my-jobs/9", now, busy: false, problem }),
  );
  assert.match(words(stuck), /Open job/);
  assert.equal(words(part(stuck, "p", "No connection")), problem);
  assert.match(part(stuck, "p", "No connection"), /role="alert"/);

  // It stops the person's own clock, whatever the job, and keeps what went wrong.
  const banner = code("src/components/time/ClockBanner.jsx");
  assert.match(banner, /api\("\/api\/me\/clock_out", \{ method: "POST", body: \{ entry_id: entry\.id \} \}\)/);
  assert.match(banner, /setProblem\(clockProblemFor\(entry, error\)\)/);
  assert.match(banner, /problem=\{problemShown\(problem, entry\)\}/);
  assert.doesNotMatch(banner, /catch \{/);
});

test("a clock-out problem belongs to one entry and does not come back on a later shift", () => {
  const morning = { id: 5 };
  const problem = clockProblemFor(morning, noSignal);
  assert.deepEqual(problem, { entryId: 5, text: "No connection. You are still clocked in. Try again." });
  assert.equal(problemShown(problem, morning), problem.text);
  // Clocked out on the job's page, then in to another job later: the old line is not shown.
  assert.equal(problemShown(problem, { id: 6 }), null);
  assert.equal(problemShown(problem, null), null);
  assert.equal(problemShown(null, morning), null);
  // Not on the clock any more: nothing to keep.
  assert.equal(clockProblemFor(morning, failed(409, null, { code: "not_clocked_in" })), null);
  // The bar was a moment old: the person is on another job now. Nothing was stopped, and
  // the line goes with the entry the bar shows next.
  const switched = failed(409, { clock: ["You are now clocked in to Gutters."] }, { code: "clock_changed", entry: { id: 8 } });
  const moved = clockProblemFor(morning, switched);
  assert.deepEqual(moved, { entryId: 8, text: "You are on a different job now. Tap Clock out again to stop it." });
  assert.equal(problemShown(moved, { id: 8 }), moved.text);
});

// ---- R-038: Save and send ----

test("save and send: one result at the end, a failed send after a save is reported, never thrown away", async () => {
  const calls = [];
  const save = async () => (calls.push("save"), { id: 1, updated_at: "new" });
  const send = async () => (calls.push("send"), { quote: { id: 1, status: "sent" } });
  const refuse = async () => {
    calls.push("send");
    throw failed(403, { email: ["Verify your email first."] });
  };

  // Edited: saved, then sent.
  assert.deepEqual(await saveThenSend({ dirty: true, save, send }), {
    saved: { id: 1, updated_at: "new" }, sent: { quote: { id: 1, status: "sent" } }, sendError: null,
  });
  assert.deepEqual(calls.splice(0), ["save", "send"]);
  // Not edited: only sent.
  assert.equal((await saveThenSend({ dirty: false, save, send })).saved, null);
  assert.deepEqual(calls.splice(0), ["send"]);
  // Saved, but the send was refused: the page is told both, so it can say "Saved as a draft, but not sent".
  const half = await saveThenSend({ dirty: true, save, send: refuse });
  assert.deepEqual(half.saved, { id: 1, updated_at: "new" });
  assert.equal(half.sent, null);
  assert.equal(half.sendError.status, 403);
  // Nothing saved and the send refused, or the save itself refused: the form shows the error.
  await assert.rejects(saveThenSend({ dirty: false, save, send: refuse }), { status: 403 });
  calls.splice(0);
  await assert.rejects(saveThenSend({ dirty: true, save: async () => { throw failed(400, { title: ["Too long"] }); }, send }), { status: 400 });
  assert.deepEqual(calls, [], "nothing is sent when the save fails");
});

test("the quote and invoice pages redraw once, after the send, and show a failed send at the top", () => {
  for (const [path, key] of [["src/pages/QuoteDetail.jsx", "quote"], ["src/pages/InvoiceDetail.jsx", "invoice"]]) {
    const page = code(path);
    const send = page.slice(page.indexOf("async function send(body, dirty)"), page.indexOf("async function resend()"));
    assert.match(send, /await saveThenSend\(\{/);
    // The draft is not put on screen between the save and the send: that brought the Send button back.
    assert.equal(send.match(/setData\(/g).length, 1, path);
    assert.match(send, new RegExp(`setData\\(sent \\? sent\\.${key} : saved\\)`));
    assert.match(send, /setSendError\(failed \? failed\.message : null\)/);
    assert.match(page, /\{sendError && <Alert tone="danger" title="Saved as a draft, but not sent">\{sendError\}<\/Alert>\}/);
  }
});

// ---- R-039: Book the visit ----

test("a refused booking always shows somewhere: beside its box, or as a message on the step", () => {
  // The owner has not verified their email: no box for that on the visit step.
  const unverified = failed(403, { email: ["Verify your email to add clients and jobs."] }, { code: "email_unverified" });
  const first = bookingFailure(unverified);
  assert.deepEqual([first.step, first.errors], ["visit", {}]);
  assert.equal(first.general, unverified, "shown whole, so the page can offer Resend");

  // A box on the visit step: the message sits beside it, and nothing is said twice.
  const past = bookingFailure(failed(400, { date: ["Pick today or a later day."] }));
  assert.deepEqual(past, { step: "visit", errors: { date: "Pick today or a later day." }, general: null });

  // One with a box and one without: both are shown.
  const mixed = bookingFailure(failed(400, { time: ["Pick a time."], request_id: ["This request was deleted."] }));
  assert.deepEqual(mixed.errors, { time: "Pick a time." });
  assert.equal(mixed.general.message, "This request was deleted.");

  // The new customer's details: back to the customer step, each beside its box.
  const customer = bookingFailure(failed(400, { client: { phone: ["Enter a phone number."] } }));
  assert.deepEqual(customer, { step: "customer", errors: { phone: "Enter a phone number." }, general: null });
  // A customer detail with no box (the consent tick): a message on the customer step, in plain words.
  const consent = bookingFailure(failed(400, { client: { sms_consent: ["A phone number is needed to agree to texts."] } }));
  assert.deepEqual([consent.step, consent.errors], ["customer", {}]);
  assert.equal(consent.general.message, "A phone number is needed to agree to texts.");

  // No signal, or a server error with no details: the error itself.
  assert.equal(bookingFailure(noSignal).general, noSignal);
  assert.equal(bookingFailure(failed(500)).general.status, 500);

  // The page draws the message on both steps, and no longer hides it behind other errors.
  const page = code("src/pages/NewVisitPage.jsx");
  assert.equal(page.match(/<ErrorMessage error=\{submitError\} \/>/g).length, 2);
  assert.doesNotMatch(page, /submitError && !Object\.keys\(errors\)\.length/);
});

// ---- R-044: leaving a quote or invoice with unsaved edits ----

function click(href, { attrs = {}, ...event } = {}) {
  const link = href === null ? null : {
    getAttribute: (name) => (name === "href" ? href : attrs[name] ?? null),
    hasAttribute: (name) => name in attrs,
  };
  return { button: 0, defaultPrevented: false, target: { closest: () => link }, ...event };
}
const HERE = { origin: "https://app.capleki.test", pathname: "/quotes/new", search: "?client_id=4" };

test("a tap on a link away from unsaved work is held; other clicks are left alone", () => {
  assert.equal(linkBeingFollowed(click("/jobs"), HERE), "/jobs");
  assert.equal(linkBeingFollowed(click("/price-book?kind=service#top"), HERE), "/price-book?kind=service#top");
  assert.equal(linkBeingFollowed(click("https://app.capleki.test/clients/4"), HERE), "/clients/4");
  // Not a link, not a plain click, a new tab, a download, another site, or this same page.
  assert.equal(linkBeingFollowed(click(null), HERE), null);
  assert.equal(linkBeingFollowed(click("/jobs", { button: 1 }), HERE), null);
  assert.equal(linkBeingFollowed(click("/jobs", { metaKey: true }), HERE), null);
  assert.equal(linkBeingFollowed(click("/jobs", { ctrlKey: true }), HERE), null);
  assert.equal(linkBeingFollowed(click("/jobs", { defaultPrevented: true }), HERE), null);
  assert.equal(linkBeingFollowed(click("/price-book", { attrs: { target: "_blank" } }), HERE), null);
  assert.equal(linkBeingFollowed(click("/file.csv", { attrs: { download: "" } }), HERE), null);
  assert.equal(linkBeingFollowed(click("https://stripe.com/docs"), HERE), null);
  assert.equal(linkBeingFollowed(click("mailto:pat@example.com"), HERE), null);
  assert.equal(linkBeingFollowed(click("#items"), HERE), null);
  assert.equal(linkBeingFollowed(click("/quotes/new?client_id=4"), HERE), null);

  // Closing or reloading the tab: the browser's own warning.
  const unload = { prevented: false, preventDefault() { this.prevented = true; } };
  warnBeforeUnload(unload);
  assert.deepEqual([unload.prevented, unload.returnValue], [true, ""]);
});

test("both editors guard unsaved edits, and the price book link opens in a new tab", () => {
  for (const path of ["src/pages/QuoteDetail.jsx", "src/pages/InvoiceDetail.jsx"]) {
    assert.match(code(path), /<LeaveGuard when=\{dirty && touched\} what="(quote|invoice) changes" \/>/, path);
  }
  const guard = code("src/components/LeaveGuard.jsx");
  assert.match(guard, /document\.addEventListener\("click", onClick, true\)/);
  assert.match(guard, /window\.addEventListener\("beforeunload", warnBeforeUnload\)/);
  assert.match(guard, /Leave without saving\?/);
  assert.match(code("src/components/quotes/PriceBookPicker.jsx"), /<Link to="\/price-book" target="_blank" rel="noopener noreferrer"/);
});

// ---- R-142: pop-ups ----

test("a pop-up closes on the dark area only when the press started there too", () => {
  const dialog = { tagName: "DIALOG" };
  const input = { tagName: "INPUT", type: "text" };
  const onDark = { target: dialog, currentTarget: dialog };
  const inside = { target: input, currentTarget: dialog };
  assert.equal(onBackdrop(onDark), true);
  assert.equal(onBackdrop(inside), false);
  // Press and let go on the dark area: a real click outside.
  assert.equal(isBackdropClick(onDark, onBackdrop(onDark)), true);
  // Press in a text box, drag to select, let go outside: the click lands on the dialog, but must not close it.
  assert.equal(isBackdropClick(onDark, onBackdrop(inside)), false);
  // Press outside, let go inside: not a click outside either.
  assert.equal(isBackdropClick(inside, true), false);
});

test("once something is typed, a click outside or Escape asks before throwing it away", () => {
  assert.equal(closeStep({ typed: false }), "close");
  assert.equal(closeStep({ typed: true }), "ask");
  // A form that says for itself wins either way.
  assert.equal(closeStep({ dirty: false, typed: true }), "close");
  assert.equal(closeStep({ dirty: true, typed: false }), "ask");

  for (const target of [{ tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "INPUT" }, { tagName: "INPUT", type: "date" }, { tagName: "INPUT", type: "checkbox" }]) {
    assert.equal(isFormEntry(target), true, JSON.stringify(target));
  }
  for (const target of [{ tagName: "INPUT", type: "search" }, { tagName: "INPUT", type: "file" }, { tagName: "BUTTON" }, { tagName: "DIV" }, null]) {
    assert.equal(isFormEntry(target), false, JSON.stringify(target));
  }
  // The client picker's box only looks a client up: searching is not unsaved work.
  const withAttributes = (attributes) => ({ tagName: "INPUT", type: "text", getAttribute: (name) => attributes[name] ?? null });
  assert.equal(isFormEntry(withAttributes({ inputmode: "search" })), false);
  assert.equal(isFormEntry(withAttributes({ role: "combobox" })), false);
  assert.equal(isFormEntry(withAttributes({})), true);
  assert.match(code("src/components/ClientSearchPicker.jsx"), /inputMode="search"/);

  const modal = code("src/components/ui/Modal.jsx");
  assert.match(modal, /pressedBackdrop\.current = onBackdrop\(event\)/);
  assert.match(modal, /isBackdropClick\(event, pressedBackdrop\.current\)/);
  assert.match(modal, /closeStep\(\{ dirty, typed: typed\.current \}\) === "ask"/);
  assert.match(modal, /Discard changes\?/);
  assert.match(modal, /Keep editing/);
  // The old rule, a click that merely ends on the dialog, is gone.
  assert.doesNotMatch(modal, /if \(event\.target === event\.currentTarget\) onClose\(\)/);
});

test("going back to the customer step drops what the server said about the visit step", () => {
  const page = code("src/pages/NewVisitPage.jsx");
  assert.match(page, /onBack=\{\(\) => \{[^}]*setSubmitError\(null\);\s*setErrors\(\{\}\);\s*setStep\("customer"\);/);
  // A link held by the leave question is let go once the work is saved.
  assert.match(code("src/components/LeaveGuard.jsx"), /removeEventListener\("beforeunload", warnBeforeUnload\);[^}]*setHeld\(null\);/);
});

// Checked in a real browser too (Chromium, 9 Dec 2026): Escape, Escape on a dialog whose
// cancel is held back closes it on the second press; with holdOpen it comes straight back
// as a modal with the typed text still in the box.
test("a pop-up the browser closes on its own is opened again while it is still wanted", () => {
  const calls = [];
  const listeners = new Set();
  const dialog = {
    open: false,
    showModal() { this.open = true; calls.push("show"); },
    close() { this.open = false; calls.push("close"); },
    addEventListener(name, fn) { if (name === "close") listeners.add(fn); },
    removeEventListener(name, fn) { if (name === "close") listeners.delete(fn); },
  };
  const browserCloses = () => { dialog.open = false; for (const fn of [...listeners]) fn(); };
  const undo = holdOpen(dialog);
  assert.deepEqual(calls, ["show"]);
  // A second Escape in Chrome: the dialog closes whatever the page said.
  browserCloses();
  assert.equal(dialog.open, true, "back on screen");
  browserCloses();
  assert.equal(dialog.open, true, "every time");
  // Taken away by the app: closed, and it stays closed.
  undo();
  assert.equal(dialog.open, false);
  assert.equal(listeners.size, 0);
  assert.deepEqual(calls, ["show", "show", "show", "close"]);

  // Opened once (R-157 also moves focus to the first field there), undone when taken away.
  assert.match(code("src/components/ui/Modal.jsx"), /const undo = holdOpen\(ref\.current\);[\s\S]*?return undo;\s*\}, \[\]\);/);
  // The two pop-ups that stay open after a save say for themselves what is unsaved.
  assert.match(code("src/components/photos/PhotoLightbox.jsx"), /<Modal[^>]*dirty=\{unsaved\}/);
  assert.match(code("src/components/photos/PhotoLightbox.jsx"), /onDirty\?\.\(changed\)/);
  assert.match(code("src/chat/GroupDetails.jsx"), /dirty=\{trimmed !== \(conversation\.name \|\| ""\) \|\| picked\.size > 0\}/);
});

// ---- R-041: Cancel visit ----

test("cancelling a visit asks first, says the client will be told, and can leave them out", async () => {
  assert.deepEqual(cancelVisitBody(true), { status: "cancelled", notify: true });
  assert.deepEqual(cancelVisitBody(false), { status: "cancelled", notify: false });

  const html = await app.render(h(CancelVisitConfirm, { busy: false, onKeep() {}, onConfirm() {} }));
  assert.match(words(html), /Cancel this visit\?/);
  // How they can be reached is not known yet: nothing is promised.
  assert.match(words(html), /We will text or email the client if we can\./);
  assert.match(part(html, "label", "Tell the client"), /type="checkbox"[^>]*checked/);
  assert.match(words(part(html, "button", "Keep")), /^Keep the visit$/);
  assert.match(words(part(html, "button", "Cancel and")), /^Cancel and tell the client$/);
  for (const name of ["Keep", "Cancel and"]) assert.match(part(html, "button", name), /min-h-11/, "a 44px tap target");

  // The first tap only opens the question: nothing is cancelled or sent by it.
  const card = code("src/components/VisitCard.jsx");
  assert.match(card, /onClick=\{\(\) => setCancelling\(true\)\}>\s*Cancel visit/);
  assert.match(card, /onConfirm=\{\(tell\) => patch\(cancelVisitBody\(tell\)\)\}/);
  assert.doesNotMatch(card, /patch\(\{ status: "cancelled" \}\)/);
});

test("the cancel question only promises what can be sent, and the result says what went", async () => {
  const both = { sms: "ok", email: "ok" };
  const none = { sms: "no_consent", email: "no_email" };
  assert.equal(tellWays(both), "by text and email");
  assert.equal(tellWays({ sms: "ok", email: "no_email" }), "by text");
  assert.equal(tellWays({ sms: "opted_out", email: "ok" }), "by email");
  assert.equal(tellWays(none), null);
  assert.equal(tellWays(null), undefined);
  assert.equal(cancelQuestion(both, true), "The client will be told by text and email that it is cancelled.");
  assert.equal(cancelQuestion({ sms: "no_phone", email: "ok" }, true), "The client will be told by email that it is cancelled.");
  assert.equal(cancelQuestion(both, false), "The client will not be told. Let them know yourself.");
  assert.equal(cancelQuestion(none, true), "We have no way to reach this client. Let them know yourself.");

  const reachable = await app.render(h(CancelVisitConfirm, { busy: false, channels: { sms: "no_consent", email: "ok" }, onKeep() {}, onConfirm() {} }));
  assert.match(words(reachable), /The client will be told by email that it is cancelled\./);
  assert.match(words(part(reachable, "button", "Cancel and")), /^Cancel and tell the client$/);

  // No phone they agreed to be texted on and no email: no promise, no tick box.
  const alone = await app.render(h(CancelVisitConfirm, { busy: false, channels: none, onKeep() {}, onConfirm() {} }));
  assert.match(words(alone), /We have no way to reach this client\. Let them know yourself\./);
  assert.doesNotMatch(alone, /type="checkbox"/);
  assert.doesNotMatch(words(alone), /tell the client/i);
  assert.match(words(part(alone, "button", "Cancel the")), /^Cancel the visit$/);

  assert.equal(cancelledNotice({ sms: "queued", email: "queued" }), "The visit is cancelled. The client was told by text and email.");
  assert.equal(cancelledNotice({ sms: "skipped_no_consent", email: "queued" }), "The visit is cancelled. The client was told by email.");
  assert.equal(cancelledNotice({ sms: "queued", email: "skipped_no_email" }), "The visit is cancelled. The client was told by text.");
  const nothing = "The visit is cancelled. Nothing was sent to the client. Let them know yourself.";
  assert.equal(cancelledNotice({ sms: "skipped_no_consent", email: "skipped_no_email" }), nothing);
  assert.equal(cancelledNotice({ sms: "limit", email: "skipped_no_email" }), nothing);
  // Cancelled with "Tell the customer" unticked: the server sends no messages at all.
  assert.equal(cancelledNotice(undefined), nothing);

  const card = code("src/components/VisitCard.jsx");
  assert.match(card, /saved\.cancelled \? cancelledNotice\(saved\.messages\)/);
  assert.match(card, /onChannels=\{setChannels\}/);
});

// ---- R-077: an invoice the client cannot pay online ----

test("the owner is warned when a client could not pay an invoice online", async () => {
  const ready = { configured: true, connected: true, account_usable: true, charges_enabled: true };
  assert.equal(onlinePaymentProblem(ready), null);
  // Not known yet: nothing is claimed.
  assert.equal(onlinePaymentProblem(null), null);
  assert.equal(onlinePaymentWarning(undefined), null);
  assert.equal(onlinePaymentProblem({ ...ready, connected: false, account_usable: false }), "not_connected");
  assert.equal(onlinePaymentProblem({ ...ready, account_usable: false }), "not_connected");
  assert.equal(onlinePaymentProblem({ ...ready, charges_enabled: false }), "not_ready");
  assert.equal(onlinePaymentProblem({ ...ready, configured: false }), "unavailable");
  assert.equal(onlinePaymentWarning({ ...ready, configured: false }).fixInSettings, false);

  const none = { configured: true, connected: false, account_usable: false, charges_enabled: false };
  const html = await app.render(h(OnlinePaymentWarning, { stripe: none }));
  assert.match(words(html), /Your client cannot pay this online/);
  assert.match(words(html), /Stripe is not connected\. The pay link will tell them to contact you\. You can still send it and take cash or a check\./);
  assert.match(html, /href="\/settings"/);
  assert.doesNotMatch(words(html), /—/);
  assert.equal(await app.render(h(OnlinePaymentWarning, { stripe: ready })), "");
  assert.equal(await app.render(h(OnlinePaymentWarning, { stripe: null })), "");

  // On the invoice page: above Send on a draft, and beside the pay link once sent. Send stays allowed.
  const page = code("src/pages/InvoiceDetail.jsx");
  assert.match(page, /<OnlinePaymentWarning stripe=\{stripe\} className="mt-3" \/>\s*<div className="mt-4 flex flex-col gap-2">\s*<Button size="lg" block onClick=\{\(\) => run\("send"\)\} disabled=\{disabled\}>/);
  assert.match(page, /\{invoice\.status === "sent" && <OnlinePaymentWarning stripe=\{stripe\} className="mt-3" \/>\}/);
  assert.match(page, /useStripeStatus\(payable \|\| /);
});
