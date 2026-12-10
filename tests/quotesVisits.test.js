// Run with: npm test. The "Quotes and visits" review findings (R-040 to R-053) on the
// website: each rule as a plain function, and the screens drawn by the real app on the server.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { createBackGuard, createLeaveDesk } from "../src/utils/leaveGuard.js";
import { DELETE_ITEM_WARNING } from "../src/utils/priceBook.js";
import { REVISED_NOTICE, REVISE_WARNING, canSendAgain, newQuoteStart, quoteFromConflict, sendAgainHint } from "../src/utils/quotes.js";
import { visitQuoteTotal } from "../src/utils/visits.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let nothingTyped;
let visitBackTarget;
let DraftEditor;
let SentNote;
let CallBusiness;

before(async () => {
  app = await startVite();
  ({ nothingTyped, visitBackTarget } = await app.load("/src/utils/booking.js"));
  ({ DraftEditor, SentNote } = await app.load("/src/components/quotes/VisitQuoteCard.jsx"));
  ({ CallBusiness } = await app.load("/src/components/PublicPage.jsx"));
});

after(async () => {
  await app?.close();
});

const SAM = { id: 7, name: "Sam", role: "employee", can_quote: true, companies: [{ id: 1, role: "employee" }] };
const DRAFT = {
  id: 31,
  status: "draft",
  version: 4,
  title: "Gutters",
  customer_name: "Pat Rivera",
  customer_email: "pat@example.com",
  customer_phone: "(512) 555-0199",
  notes: "",
  tax_rate: "0.00",
  tax_rate_bp: 0,
  items: [{ id: 1, description: "Clean gutters", quantity: "1.00", unit_price: "180.00" }],
  photos: [{ id: 5, url: "/api/quotes/31/photos/5/file", thumb_url: "/api/quotes/31/photos/5/file?size=thumb", caption: "North side" }],
  photos_enabled: true,
  max_photos: 10,
};

// ---- R-040: "Reload their changes" ----

test("R-040: after a refused save the visit editor starts again from the quote the server sent", () => {
  const theirs = { ...DRAFT, version: 5, items: [] };
  assert.equal(quoteFromConflict({ status: 409, data: { errors: { quote: ["Someone else changed this quote"] }, quote: theirs } }), theirs);
  // A refusal without the quote (not a draft any more), or another error, is an ordinary error.
  assert.equal(quoteFromConflict({ status: 409, data: { errors: { status: ["Only drafts can be edited."] } } }), null);
  assert.equal(quoteFromConflict({ status: 400, data: { quote: theirs } }), null);
  assert.equal(quoteFromConflict(null), null);

  const card = code("src/components/quotes/VisitQuoteCard.jsx");
  // The button hands that quote up; the card shows it and starts a new editor from it, so
  // the next save carries their version. Nothing waits on a second fetch.
  assert.match(card, /onClick=\{\(\) => onReload\(conflict\)\}>\s*Reload their changes/);
  assert.match(card, /onReload=\{\(fresh\) => \{\s*setData\(fresh\);\s*setNotice\(null\);\s*setEditorKey\(\(key\) => key \+ 1\);/);
  assert.match(card, /key=\{`\$\{quote\.id\}-\$\{editorKey\}`\}/);
  assert.doesNotMatch(card, /reloadKey/);
});

// ---- R-042: the phone number on a new quote ----

test("R-042: a quote made from a client or a request starts with their phone number", () => {
  const client = { id: 4, name: "Pat Rivera", email: "pat@example.com", phone: " (512) 555-0199 ", address: "12 Oak St" };
  assert.deepEqual(newQuoteStart("client", client), {
    title: "",
    customer_name: "Pat Rivera",
    customer_email: "pat@example.com",
    customer_phone: "(512) 555-0199",
    customer_address: "12 Oak St",
  });
  const request = { id: 9, name: "Quinn", email: null, phone: "512-555-0177", address: "2 Side St", service_type: "Gutters" };
  assert.equal(newQuoteStart("request", request).customer_phone, "512-555-0177");
  assert.equal(newQuoteStart("request", request).title, "Gutters");
  // No number, or free text the quote would refuse: the box starts empty, never an error.
  assert.equal(newQuoteStart("client", { ...client, phone: null }).customer_phone, "");
  assert.equal(newQuoteStart("client", { ...client, phone: "call after 5" }).customer_phone, "");
  assert.match(code("src/pages/QuoteDetail.jsx"), /formFromQuote\(newQuoteStart\(kind, source\)\)/);
});

// ---- R-043: "Change the quote" on the visit page ----

test("R-043: Change the quote on the visit page warns first, in the owner page's words", () => {
  assert.equal(REVISE_WARNING, "The link stops working until you send the quote again, so the client cannot accept it while you edit.");
  assert.equal(REVISED_NOTICE, "Moved back to draft. The link works again once you send it.");
  const card = code("src/components/quotes/VisitQuoteCard.jsx");
  // The first tap only opens the question; the second one moves it to draft.
  assert.match(card, /onClick=\{\(\) => setConfirmRevise\(true\)\}>\s*Change the quote/);
  assert.match(card, /<Alert tone="warning">\{REVISE_WARNING\}<\/Alert>/);
  assert.match(card, /setNotice\(REVISED_NOTICE\)/);
  const page = code("src/pages/QuoteDetail.jsx");
  assert.match(page, /<Alert tone="warning">\{REVISE_WARNING\}<\/Alert>/);
  assert.match(page, /setNotice\(REVISED_NOTICE\)/);
});

// ---- R-044: Back, Log out and the company switcher ----

// A browser's history and its "popstate" event, as far as the guard uses them. Listeners
// run capture first, then in the order they were added; go() lands a moment later.
function fakeWindow(at = 2) {
  const listeners = [];
  const win = {
    moves: [],
    history: {
      state: { idx: at },
      go(delta) {
        win.moves.push(delta);
        win.pending = (win.pending || Promise.resolve()).then(() => win.press(delta));
      },
    },
    addEventListener(type, run, capture = false) {
      if (type === "popstate") listeners.push({ run, capture: Boolean(capture) });
      if (type === "pageshow") win.shown = run;
    },
    // The person (or history.go) moves delta entries.
    press(delta, state) {
      win.history.state = state === undefined ? { idx: win.history.state.idx + delta } : state;
      let stopped = false;
      const event = { state: win.history.state, stopImmediatePropagation: () => { stopped = true; } };
      for (const listener of [...listeners.filter((one) => one.capture), ...listeners.filter((one) => !one.capture)]) {
        if (stopped) break;
        listener.run(event);
      }
    },
  };
  return win;
}

test("R-044: a page brought back by the browser after leaving the app asks again on the next Back", async () => {
  const win = fakeWindow(2);
  const seenByRouter = [];
  const asked = [];
  const guard = createBackGuard();
  guard.install(win);
  win.addEventListener("popstate", (event) => seenByRouter.push(event.state.idx));
  guard.hold((delta) => asked.push(delta));
  // "Leave" made a move that left the app, so no popstate came for it. Later the browser
  // restores the page as it was (the back-forward cache).
  win.history.go = () => {};
  guard.leave(-1);
  win.shown({ persisted: false });
  win.shown({ persisted: true });
  // The next Back is stopped and asked about, not waved through.
  const moves = [];
  win.history.go = (delta) => {
    moves.push(delta);
    win.press(delta);
  };
  win.press(-1);
  assert.deepEqual(moves, [1]);
  assert.deepEqual(asked, [-1]);
  assert.deepEqual(seenByRouter, []);
});

test("R-044: Back with unsaved work is undone and asked about; leaving makes the same move again", async () => {
  const win = fakeWindow(2);
  const seenByRouter = [];
  const guard = createBackGuard();
  guard.install(win);
  // The router starts listening after the guard, as in main.jsx.
  win.addEventListener("popstate", (event) => seenByRouter.push(event.state.idx));

  // Nothing unsaved: Back is the router's business.
  win.press(-1);
  win.press(1);
  assert.deepEqual(seenByRouter, [1, 2]);
  assert.deepEqual(win.moves, []);

  const asked = [];
  const release = guard.hold((delta) => asked.push(delta));
  win.press(-1);
  await win.pending;
  // The router never heard of it, the page is back on the editor's entry, and the question is up.
  assert.deepEqual(seenByRouter, [1, 2]);
  assert.deepEqual(win.moves, [1]);
  assert.equal(win.history.state.idx, 2);
  assert.deepEqual(asked, [-1]);

  // "Keep editing": nothing more happens. Forward is guarded the same way.
  win.press(1);
  await win.pending;
  assert.deepEqual(asked, [-1, 1]);
  assert.equal(win.history.state.idx, 2);
  assert.deepEqual(seenByRouter, [1, 2]);

  // "Leave without saving": the same move again, and this time the router gets it.
  guard.leave(-1);
  await win.pending;
  assert.equal(win.history.state.idx, 1);
  assert.deepEqual(seenByRouter, [1, 2, 1]);
  assert.deepEqual(asked, [-1, 1]);

  // Saved, or the editor is gone: Back is free again.
  release();
  win.press(-1);
  assert.deepEqual(seenByRouter, [1, 2, 1, 0]);
});

test("R-044: a move the guard cannot measure is let through, and it does nothing before it is installed", async () => {
  const win = fakeWindow(3);
  const seenByRouter = [];
  const guard = createBackGuard();
  // Not installed (a page drawn on the server): holding and leaving are harmless.
  guard.hold(() => {})();
  guard.leave(-1);
  guard.install(win);
  guard.install(win);
  win.addEventListener("popstate", (event) => seenByRouter.push(event.state));

  const asked = [];
  guard.hold((delta) => asked.push(delta));
  // An entry the router did not make has no position: not ours to stop.
  win.press(0, null);
  win.press(0, { other: true });
  assert.deepEqual(seenByRouter, [null, { other: true }]);
  assert.deepEqual([asked, win.moves], [[], []]);
});

test("R-044: Log out and the company switcher ask before they throw unsaved work away", async () => {
  const desk = createLeaveDesk();
  assert.equal(await desk.mayLeave(), true, "nothing unsaved: no question");

  let pending = null;
  const ask = (answer) => { pending = answer; };
  const release = desk.hold(ask);
  const stayed = desk.mayLeave();
  pending(false);
  assert.equal(await stayed, false);
  const left = desk.mayLeave();
  pending(true);
  assert.equal(await left, true);
  release();
  assert.equal(await desk.mayLeave(), true);

  // Both Log out buttons go through the hook, and the switcher asks before it calls the server.
  assert.match(code("src/components/useLogout.js"), /runLogout\(\{ logout, mayLeave: \(\) => leaveDesk\.mayLeave\(\), setBusy, setProblem, navigate \}\)/);
  assert.match(code("src/components/CompanySwitcher.jsx"), /if \(!\(await leaveDesk\.mayLeave\(\)\)\) return;\s*setBusy\(true\);/);
  const guard = code("src/components/LeaveGuard.jsx");
  assert.match(guard, /backGuard\.hold\(\(delta\) => setHeld\(\{ delta \}\)\)/);
  assert.match(guard, /leaveDesk\.hold\(\(answer\) => \{\s*waiting\.current = answer;\s*setHeld\(\{ answer \}\);/);
  assert.match(guard, /else if \(held\.delta\) backGuard\.leave\(held\.delta\);/);
  // The guard is installed before the router is drawn, so it hears of Back first.
  const main = code("src/main.jsx");
  assert.ok(main.indexOf("backGuard.install(window)") > 0);
  assert.ok(main.indexOf("backGuard.install(window)") < main.indexOf("createRoot("));
});

// ---- R-045: the customer's quote page ----

test("R-045: the customer's quote page gives the business's number where it says to contact them", async () => {
  const link = await app.render(h(CallBusiness, { name: "Boss Gutters", phone: "(512) 555-0100" }));
  assert.match(link, /href="tel:5125550100"/);
  assert.equal(words(link), "Call Boss Gutters: (512) 555-0100");
  assert.equal(await app.render(h(CallBusiness, { name: "Boss Gutters", phone: null })), "");
  const page = code("src/pages/PublicQuotePage.jsx");
  assert.equal(page.match(/<CallBusiness name=\{quote\.business_name\} phone=\{quote\.business_phone\}/g).length, 2, "declined and expired");
});

// ---- R-046: "Send it again" ----

test("R-046: Send it again is offered for an email or a phone that can get texts, and says it texts", () => {
  assert.equal(canSendAgain({ customer_email: "pat@example.com", customer_phone: null }), true);
  assert.equal(canSendAgain({ customer_email: null, customer_phone: "(512) 555-0199" }), true);
  assert.equal(canSendAgain({ customer_email: null, customer_phone: "555-0199" }), false, "too short to text");
  assert.equal(canSendAgain({ customer_email: null, customer_phone: null }), false);
  assert.equal(canSendAgain({ customer_email: "pat@example.com", closed_reason: "expired" }), false);
  const page = code("src/pages/QuoteDetail.jsx");
  assert.match(page, /"Send it again"/);
  assert.doesNotMatch(page, /Email it again/);
  // The line says what really happens: no "emails the link" for a quote with no email.
  assert.equal(sendAgainHint({ customer_email: "pat@example.com" }), "Send it again emails the link, and texts it too if they agreed to job texts.");
  assert.equal(
    sendAgainHint({ customer_email: null, customer_phone: "(512) 555-0199" }),
    "Send it again texts the link if they agreed to job texts. There is no email on this quote.",
  );
  assert.match(page, /canResend && <p className="text-xs text-muted">\{sendAgainHint\(quote\)\}<\/p>/);
});

// ---- R-047 and R-048: the visit page's quote ----

test("R-047: the visit page shows the photos already on the quote, where they can be removed", async () => {
  const html = await app.render(h(DraftEditor, { quote: DRAFT, visitId: 12, onSaved() {}, onSent() {}, onReload() {} }), {
    auth: { user: SAM, loading: false },
  });
  assert.match(words(html), /Photos on the quote \(1\)/);
  assert.match(html, /aria-label="Open photo 1: North side"/);
  assert.match(html, /photos\/5\/file\?size=thumb/);
  assert.match(words(html), /Photos from this visit/);
  // Opened, a photo can be captioned or removed: the same editable grid as the owner's page.
  assert.match(code("src/components/quotes/VisitQuoteCard.jsx"), /<QuotePhotos\s+photos=\{photos\}\s+quoteId=\{quote\.id\}\s+editable/);
  // The notes box has the same limit as the owner's.
  assert.match(part(html, "textarea"), /maxLength="2000"/i);
});

test("R-048: the visit page says what really happened to the email and the text", async () => {
  const draw = (result) => app.render(h(SentNote, { result: { quote: DRAFT, ...result } }), { auth: { user: SAM, loading: false } });
  const sent = words(await draw({ email: "queued", email_delivery: "resend", sms: "queued", sms_delivery: "twilio" }));
  assert.match(sent, /We emailed the link to pat@example\.com\./);
  assert.match(sent, /The link was also texted to \(512\) 555-0199\./);

  // Email is not set up: it is not called emailed.
  const logged = words(await draw({ email: "queued", email_delivery: "log", sms: "skipped_no_consent", sms_delivery: "log" }));
  assert.match(logged, /Quote sent, but not emailed/);
  // Crew get plain words, not the name of a server setting only the owner could change.
  assert.match(logged, /Email is not set up yet, so nothing was sent to pat@example\.com\./);
  assert.doesNotMatch(logged, /RESEND_API_KEY/);
  const forOwner = await app.render(
    h(SentNote, { result: { quote: DRAFT, email: "queued", email_delivery: "log", sms: "skipped_no_phone" } }),
    { auth: { user: { id: 1, name: "Jo", role: "owner", companies: [{ id: 1, role: "owner" }] }, loading: false } },
  );
  // R-114: the owner is not shown the setting's name either.
  assert.match(words(forOwner), /Capleki's email is not set up yet, so nothing was sent/);
  assert.doesNotMatch(forOwner, /RESEND_API_KEY/);
  assert.doesNotMatch(logged, /We emailed/);
  assert.match(logged, /Not texted: they have not agreed to job texts at this number\./);

  // Each reason a text did not go has its own line.
  assert.match(words(await draw({ email: "skipped_no_email", sms: "limit" })), /Not texted: today's text limit for your business is used up\./);
  assert.match(words(await draw({ email: "skipped_no_email", sms: "skipped_opted_out" })), /Not texted: they are marked not to be texted\./);
  assert.match(words(await draw({ email: "failed", sms: "skipped_no_phone" })), /The email could not be sent\./);
});

// ---- R-049: tap targets ----

test("R-049: the price book's filter chips have a 44px tap area", () => {
  for (const path of ["src/components/quotes/PriceBookPicker.jsx", "src/pages/PriceBookPage.jsx"]) {
    assert.match(code(path), /"tap-target rounded-full border px-3 py-1\.5 text-sm font-medium"/, path);
  }
});

// ---- R-050 and R-053: the New quote steps ----

test("R-050: Back on a visit started from a request or a client returns there", () => {
  const request = { id: 9, name: "Quinn" };
  const client = { id: 4, name: "Pat" };
  assert.deepEqual(visitBackTarget({ presetRequest: "9", presetClient: null, serviceRequest: request, chosen: null }), {
    to: "/requests/9",
    label: "Back to the request",
  });
  assert.deepEqual(visitBackTarget({ presetRequest: null, presetClient: "4", serviceRequest: null, chosen: client }), {
    to: "/clients/4",
    label: "Back to the client",
  });
  // Started with nobody picked, or someone else chosen since: Back is the customer step.
  assert.equal(visitBackTarget({ presetRequest: null, presetClient: null, serviceRequest: null, chosen: client }), null);
  assert.equal(visitBackTarget({ presetRequest: null, presetClient: "4", serviceRequest: null, chosen: { id: 5 } }), null);
  assert.equal(visitBackTarget({ presetRequest: "9", presetClient: null, serviceRequest: null, chosen: null }), null);
  const page = code("src/pages/NewVisitPage.jsx");
  assert.match(page, /leaveTo=\{visitBackTarget\(\{ presetRequest, presetClient, serviceRequest, chosen \}\)\}/);
  assert.match(page, /<ButtonLink variant="ghost" to=\{leaveTo\.to\}>\s*\{leaveTo\.label\}\s*<\/ButtonLink>/);
});

test("R-053: the link to quote without a visit says who it is for, and goes once a customer is typed", () => {
  const empty = { name: "", phone: "", sms_consent: false, address: "", email: "", notes: "" };
  assert.equal(nothingTyped(empty), true);
  assert.equal(nothingTyped({ ...empty, name: "  " }), true);
  assert.equal(nothingTyped({ ...empty, name: "Pat" }), false);
  assert.equal(nothingTyped({ ...empty, sms_consent: true }), false);
  const page = code("src/pages/NewVisitPage.jsx");
  assert.match(page, /canSkipVisit && nothingTyped\(customer\) \?/);
  assert.match(page, /No visit needed\? Quote a client you already have/);
  assert.doesNotMatch(page, /Skip the visit and write the quote now/);
});

// ---- R-051: deleting from the price book ----

test("R-051: a price book item can be deleted from its edit form, after a question", () => {
  assert.equal(
    DELETE_ITEM_WARNING,
    "Quotes and invoices that already use it keep their line. This cannot be undone. To keep it for later, use Hide instead.",
  );
  const page = code("src/pages/PriceBookPage.jsx");
  // The first tap only opens the question.
  assert.match(page, /<Button variant="danger-outline" size="sm" onClick=\{\(\) => setConfirming\(true\)\}>\s*Delete\s*<\/Button>/);
  assert.match(page, /await api\(`\/api\/price_book\/\$\{item\.id\}`, \{ method: "DELETE" \}\);\s*onDeleted\(item\.id\);/);
  assert.match(page, /<DeleteItem item=\{item\} onDeleted=\{onDeleted\} \/>/);
  // A long name with no spaces wraps instead of pushing the question off a phone screen.
  assert.match(page, /<p className="font-medium text-fg \[overflow-wrap:anywhere\]">Delete \{item\.name\}\?<\/p>/);
  assert.match(page, /const remove = \(id\) => setData\(\(current\) => current\.filter\(\(item\) => item\.id !== id\)\);/);
});

// ---- R-052: the visit card ----

test("R-052: the visit card writes the quote total and status as every other page does", () => {
  assert.equal(visitQuoteTotal({ status: "sent", total: "12500.00", total_cents: 1250000 }), "$12,500.00");
  assert.equal(visitQuoteTotal({ status: "accepted", total_cents: 0 }), "$0.00");
  // A draft shows no total, and neither does someone the server sends no price to.
  assert.equal(visitQuoteTotal({ status: "draft", total_cents: 1250000 }), "");
  assert.equal(visitQuoteTotal({ status: "sent" }), "");
  assert.equal(visitQuoteTotal(null), "");
  for (const path of ["src/components/VisitCard.jsx", "src/components/quotes/VisitQuoteCard.jsx"]) {
    assert.match(code(path), /<QuoteStatusBadge quote=\{quote\} \/>/, path);
  }
  assert.doesNotMatch(code("src/components/VisitCard.jsx"), /\$\{quote\.total\}/);
});
