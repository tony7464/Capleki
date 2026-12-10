// Run with: npm test. Track 4, piece 6b: visit and tap counts with no tracking, the request
// form drawn on the website itself, the owner's Results card, and "From your website" on
// requests.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { code, startVite, words } from "./ssr.js";

let app;
let blocks;
let SiteContext;
let SiteView;
let count;

before(async () => {
  app = await startVite();
  blocks = await app.load("/src/site/blocks.jsx");
  ({ SiteContext } = await app.load("/src/site/SiteContext.js"));
  ({ default: SiteView } = await app.load("/src/site/SiteView.jsx"));
  count = await app.load("/src/site/countHit.js");
});

after(async () => {
  await app?.close();
});

const TOKEN = "AbC-123_xyz";
const SITE = {
  slug: "ann-co",
  name: "Ann Co",
  settings: { phone: "555-201-3344", email: "ann@example.com", show_phone: true, cta: "request", cta_label: "" },
  pages: [{ slug: "", title: "Home", in_menu: true }],
  request_url: `https://capleki.com/request/${TOKEN}`,
  services: [],
  images: {},
};
const LIVE = { site: SITE, editing: false, preview: false, pageId: 7 };
const BAND = { title: "Ready to start?", text: "Tell us about the job.", buttonLabel: "Request a quote" };

// What the band drew before it had the choice (captured before piece 6b): the link must stay so.
// The one change since: the link carries "from=website" (siteUtils.requestHref), so a request
// made through it counts as one from the site. It looks and works the same.
const MARKED = `${SITE.request_url}?from=website`;
const LINK_LIVE =
  '<section class="px-4 sm:px-6 py-[calc(2.5rem*var(--site-space,1))] sm:py-[calc(3.5rem*var(--site-space,1))]" style="background:var(--site-color);color:var(--site-on-color)"><div class="mx-auto max-w-3xl"><div class="text-center"><h2 class="[font-family:var(--site-heading-font)] [font-weight:var(--site-heading-weight,700)] [text-transform:var(--site-heading-case,none)] tracking-tight text-2xl sm:text-3xl">Ready to start?</h2><p class="mt-3 whitespace-pre-line text-lg opacity-90">Tell us about the job.</p><div class="mt-6"><a href="https://capleki.com/request/AbC-123_xyz?from=website" class="rounded-[var(--site-button-radius,1.05rem)] inline-flex min-h-11 items-center justify-center px-6 py-2.5 text-base font-semibold no-underline" style="background:var(--site-on-color);color:var(--site-color)" target="_blank" rel="noopener noreferrer nofollow ugc">Request a quote</a></div></div></div></section>';
const LINK_EDITING =
  '<section class="px-4 sm:px-6 py-[calc(2.5rem*var(--site-space,1))] sm:py-[calc(3.5rem*var(--site-space,1))]" style="background:var(--site-color);color:var(--site-on-color)"><div class="mx-auto max-w-3xl"><div class="text-center"><h2 class="[font-family:var(--site-heading-font)] [font-weight:var(--site-heading-weight,700)] [text-transform:var(--site-heading-case,none)] tracking-tight text-2xl sm:text-3xl">Ready to start?</h2><p class="mt-3 whitespace-pre-line text-lg opacity-90">Tell us about the job.</p><div class="mt-6"><span class="rounded-[var(--site-button-radius,1.05rem)] inline-flex min-h-11 items-center justify-center px-6 py-2.5 text-base font-semibold no-underline" style="background:var(--site-on-color);color:var(--site-color)">Request a quote</span></div></div></div></section>';

function band(props, context) {
  return app.render(h(SiteContext.Provider, { value: context }, h(blocks.RequestQuote, props)));
}

// A stand-in for fetch that keeps what it was asked.
function recorder() {
  const calls = [];
  const send = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve({ status: 204 });
  };
  return { calls, send };
}

// --- Counting ----------------------------------------------------------------------------

test("countHit sends nothing from the editor, the owner's preview, or without a page", () => {
  const { calls, send } = recorder();
  for (const context of [
    { ...LIVE, editing: true },
    { ...LIVE, preview: true },
    { ...LIVE, pageId: undefined },
    { ...LIVE, pageId: "7" },
    { ...LIVE, site: { ...SITE, slug: "" } },
    null,
  ]) {
    assert.equal(count.countHit(context, "view", send), false);
  }
  assert.equal(count.countHit(LIVE, "visit", send), false, "only the four kinds");
  assert.equal(calls.length, 0);
});

test("countHit sends a small JSON POST that outlives the page, with only the page and what happened", () => {
  const { calls, send } = recorder();
  for (const kind of ["view", "call", "email", "quote"]) assert.equal(count.countHit(LIVE, kind, send), true);
  assert.equal(calls.length, 4);
  const [{ url, options }] = calls;
  assert.match(url, /\/api\/public\/sites\/ann-co\/count$/);
  assert.equal(options.method, "POST");
  assert.equal(options.keepalive, true);
  // The session goes along on the app's addresses, so the business's own visits are left out.
  assert.equal(options.credentials, "include");
  assert.deepEqual(options.headers, { "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(options.body), { page_id: 7, kind: "view" });
  assert.deepEqual(calls.map((call) => JSON.parse(call.body ?? call.options.body).kind), ["view", "call", "email", "quote"]);
  // A count that fails is not counted, and nothing is thrown.
  assert.equal(count.countHit(LIVE, "view", () => Promise.reject(new Error("blocked"))), true);
  assert.equal(count.countHit(LIVE, "view", () => { throw new Error("no"); }), false);
});

test("countHit keeps nothing in the browser: no storage, no cookies of its own", () => {
  const source = code("src/site/countHit.js");
  for (const banned of [/localStorage/, /sessionStorage/, /document\.cookie/, /indexedDB/, /navigator\.userAgent/, /referrer/]) {
    assert.doesNotMatch(source, banned);
  }
});

test("a tap counts as a call, an email or a quote, and the editor still goes nowhere", () => {
  assert.equal(count.tapKind("tel:5552013344", SITE), "call");
  assert.equal(count.tapKind("mailto:ann@example.com", SITE), "email");
  assert.equal(count.tapKind(MARKED, SITE), "quote");
  // The site's links to the request form all carry the marker, so the bare link is not one of them.
  assert.equal(count.tapKind(SITE.request_url, SITE), null);
  assert.equal(count.tapKind("https://example.com", SITE), null);
  assert.equal(count.tapKind(undefined, SITE), null);
  let stopped = false;
  count.onLinkClick({ ...LIVE, editing: true }, "call")({ preventDefault: () => (stopped = true) });
  assert.ok(stopped);
  assert.equal(count.onLinkClick(LIVE, null), undefined);
  assert.equal(typeof count.onLinkClick(LIVE, "call"), "function");
});

test("the request buttons, phone and email links, and the call bar count their taps", () => {
  const button = code("src/site/blocks.jsx");
  assert.match(button, /onClick=\{onLinkClick\(context, tapKind\(target\.href, site\)\)\}/);
  assert.match(button, /href=\{call\} onClick=\{onLinkClick\(context, "call"\)\}/);
  assert.match(button, /href=\{mail\} onClick=\{onLinkClick\(context, "email"\)\}/);
  const bar = code("src/site/CallBar.jsx");
  assert.match(bar, /href=\{call\} onClick=\{onLinkClick\(context, "call"\)\}/);
  assert.match(bar, /onClick=\{onLinkClick\(context, "quote"\)\}/);
  const frame = code("src/site/SiteFrame.jsx");
  assert.equal(frame.match(/onClick=\{callTap\}/g).length, 2);
  assert.equal(frame.match(/onClick=\{mailTap\}/g).length, 1);
});

test("a page view is counted once per page shown, and never from the preview", () => {
  const view = code("src/site/SiteView.jsx");
  assert.match(view, /preview: Boolean\(preview\)/);
  assert.match(view, /pageId: page\.id/);
  assert.match(view, /countHit\(value, "view"\)/);
  assert.match(code("src/pages/PublicSitePage.jsx"), /<SiteView site=\{site\} page=\{data\.page\} preview=\{preview\} \/>/);
});

test("the website's request form loads only on a page that has one", () => {
  const source = code("src/site/blocks.jsx");
  assert.match(source, /const QuoteForm = lazy\(\(\) => import\("\.\/QuoteForm"\)\);/);
  assert.doesNotMatch(source, /import QuoteForm/);
});

// --- The request band ----------------------------------------------------------------------

test("RequestQuote: as a link it draws exactly what it drew before, with or without the setting", async () => {
  assert.equal(await band(BAND, LIVE), LINK_LIVE);
  assert.equal(await band({ ...BAND, mode: "link" }, LIVE), LINK_LIVE);
  assert.equal(await band(BAND, { ...LIVE, editing: true }), LINK_EDITING);
  assert.equal(await band({ ...BAND, mode: "link" }, { ...LIVE, editing: true }), LINK_EDITING);
  // Asked to show the form with no request form to show: the link, as before, on the live site.
  const noForm = { ...LIVE, site: { ...SITE, request_url: null, settings: { ...SITE.settings, phone: "" } } };
  assert.equal(await band({ ...BAND, mode: "form" }, noForm), await band(BAND, noForm));
});

test("RequestQuote set to the form while the request form is off: the editor says why it is a button", async () => {
  const { FORM_OFF_NOTE } = blocks;
  assert.equal(FORM_OFF_NOTE, "Your request form is turned off, so this shows a button. Turn it on under Settings to show the form here.");
  const off = { ...SITE, request_url: null };
  // In the editor: the note, and the button (a call, here) with the band's own words.
  const editing = words(await band({ ...BAND, buttonLabel: "Call us now", mode: "form" }, { ...LIVE, site: off, editing: true }));
  assert.ok(editing.startsWith(FORM_OFF_NOTE), editing);
  assert.ok(editing.includes("Call us now"));
  // On the live site the note is never shown; the button is, with the owner's words.
  const live = await band({ ...BAND, buttonLabel: "Call us now", mode: "form" }, { ...LIVE, site: off });
  assert.ok(!words(live).includes(FORM_OFF_NOTE));
  assert.match(live, /href="tel:5552013344"[^>]*>Call us now</);
  // A link band never has the note.
  assert.ok(!words(await band(BAND, { ...LIVE, site: off, editing: true })).includes(FORM_OFF_NOTE));
});

test("the site's links to the request form are marked, and the request page sends the mark on", async () => {
  const { requestHref, resolveLink, WEBSITE_MARK } = await app.load("/src/site/siteUtils.js");
  assert.equal(WEBSITE_MARK, "from=website");
  assert.equal(requestHref(SITE), MARKED);
  assert.equal(requestHref({ request_url: "https://capleki.com/request/a?x=1" }), "https://capleki.com/request/a?x=1&from=website");
  assert.equal(requestHref({ request_url: null }), null);
  assert.equal(requestHref({ request_url: "javascript:alert(1)" }), null);
  assert.deepEqual(resolveLink({ action: "request" }, SITE), { href: MARKED, internal: false });
  // The call bar's quote button too.
  const { default: CallBar } = await app.load("/src/site/CallBar.jsx");
  const barSite = { ...SITE, settings: { ...SITE.settings, call_bar: true } };
  const bar = await app.render(h(SiteContext.Provider, { value: { ...LIVE, site: barSite } }, h(CallBar)));
  assert.ok(bar.includes(`href="${MARKED}"`));
  // The request page reads the mark and sends it as came_from; nothing else turns it on.
  const page = code("src/pages/PublicRequestPage.jsx");
  assert.match(page, /const cameFrom = params\.get\("from"\) === "website" \? "website" : undefined;/);
  assert.match(page, /<RequestForm\s+key=\{round\}\s+token=\{token\}\s+form=\{form\}\s+cameFrom=\{cameFrom\}/);
});

test("a server from before came_from: the form sends again without it, once", async () => {
  const { onlyCameFromRefused } = await app.load("/src/utils/requestForm.js");
  const refused = (errors, status = 400) => Object.assign(new Error("x"), { status, data: { errors } });
  assert.equal(onlyCameFromRefused(refused({ came_from: ["Unknown field."] })), true);
  assert.equal(onlyCameFromRefused(refused({ came_from: ["Unknown field."], name: ["Add your name."] })), false);
  assert.equal(onlyCameFromRefused(refused({ name: ["Add your name."] })), false);
  assert.equal(onlyCameFromRefused(refused({ came_from: ["x"] }, 429)), false);
  assert.equal(onlyCameFromRefused(new Error("offline")), false);
  const page = code("src/pages/PublicRequestPage.jsx");
  assert.match(page, /await send\(cameFrom\);/);
  assert.match(page, /if \(!cameFrom \|\| !onlyCameFromRefused\(err\)\) throw err;\s+await send\(undefined\);/);
});

test("RequestQuote renders on a live site through SiteView, as a link and as the form", async () => {
  const page = (props) => ({ id: 7, slug: "", title: "Home", data: { content: [{ type: "RequestQuote", props: { id: "RequestQuote-1", ...props } }] } });
  const link = await app.render(h(SiteView, { site: SITE, page: page(BAND) }), { path: "/site/ann-co" });
  assert.match(link, /href="https:\/\/capleki\.com\/request\/AbC-123_xyz\?from=website"/);
  const form = await app.render(h(SiteView, { site: SITE, page: page({ ...BAND, mode: "form" }) }), { path: "/site/ann-co" });
  // The form loads in the visitor's browser; until then the band says so, under its heading,
  // with its own button, so a slow connection still has a way to ask.
  assert.match(words(form), /Ready to start\? Tell us about the job\. Loading the form… Request a quote/);
  assert.ok(form.includes(`href="${MARKED}"`));
  // The empty heading gets the form's own name.
  const untitled = await app.render(h(SiteView, { site: SITE, page: page({ ...BAND, title: "", mode: "form" }) }), { path: "/site/ann-co" });
  assert.match(untitled, /<h2[^>]*>Ask for a quote<\/h2>/);
});

test("in the editor and the preview the form is there to see, cannot be sent, and has the same consent box", async () => {
  const { default: SmsConsentCheckbox } = await app.load("/src/components/SmsConsentCheckbox.jsx");
  const consent = words(await app.render(h(SmsConsentCheckbox, { businessName: "Ann Co", checked: false, onChange() {}, links: true })));
  for (const context of [{ ...LIVE, editing: true }, { ...LIVE, preview: true }]) {
    const html = await band({ ...BAND, mode: "form" }, context);
    const text = words(html);
    assert.match(text, /The form works on your live site\./);
    for (const label of ["Name", "Phone", "Email", "Address", "Service", "Notes", "Send request"]) assert.ok(text.includes(label), label);
    // The consent words are the request page's own, for this business.
    // (The request page puts its hint between the box's words and its links, here as there.)
    for (const piece of consent.split(" See our ")) assert.ok(text.includes(piece), "the consent box's words");
    assert.match(html, /<fieldset disabled=""/);
    assert.match(html, /<button type="submit"[^>]*disabled=""/);
    // The site's own colors on Send, and the band's link is not drawn too.
    assert.match(html, /style="background:var\(--site-color\);color:var\(--site-on-color\);border-radius:var\(--site-button-radius,1\.05rem\)"/);
    assert.doesNotMatch(html, /href="https:\/\/capleki\.com\/request/);
  }
});

test("the form follows the site's light or dark look, not the app's theme", async () => {
  const light = await band({ ...BAND, mode: "form" }, { ...LIVE, editing: true });
  assert.match(light, /class="site-light"/);
  const darkSite = { ...SITE, settings: { ...SITE.settings, mode: "dark" } };
  const dark = await band({ ...BAND, mode: "form" }, { ...LIVE, site: darkSite, editing: true });
  assert.match(dark, /class="dark"/);
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  assert.match(css, /\.dark \.site-light,\s*\.dark \.editor-light,\s*:root\s*\{/);
});

test("the form on the site is the request page's form, sent as from the website", () => {
  const quote = code("src/site/QuoteForm.jsx");
  assert.match(quote, /import \{ RequestForm \} from "\.\.\/pages\/PublicRequestPage";/);
  assert.match(quote, /cameFrom="website"/);
  // No consent words of its own: they come with the shared form.
  assert.doesNotMatch(quote, /sms|consent|text messages/i);
  assert.match(quote, /\/api\/public\/requests\/\$\{encodeURIComponent\(token\)\}/);
  const page = code("src/pages/PublicRequestPage.jsx");
  assert.match(page, /export function RequestForm\(/);
  assert.match(page, /<RequestForm\s+key=\{round\}/);
  assert.match(page, /body: requestBody\(values, \{ windows, photos, formToken: form\.form_token, cameFrom: from \}\)/);
});

test("the request page still shows its form, with the same parts", async () => {
  const { RequestForm } = await app.load("/src/pages/PublicRequestPage.jsx");
  const form = { business_name: "Ann Co", service_types: ["Gutters", "Roofs"], form_token: "t" };
  const html = await app.render(h(RequestForm, { token: TOKEN, form, onReload: async () => null, onSent() {} }));
  const text = words(html);
  for (const part of ["Your details", "The job", "When works for you", "Anything else", "Gutters", "Roofs", "Send request", "Your details go only to Ann Co"]) {
    assert.ok(text.includes(part), part);
  }
  assert.match(html, /class="space-y-5 rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-6"/);
  assert.doesNotMatch(html, /<fieldset disabled=""/);
  assert.match(html, /name="capleki_leave_blank"/);
});

test("after sending, the thanks is brought into view and given the focus", () => {
  const quote = code("src/site/QuoteForm.jsx");
  assert.match(quote, /<div ref=\{thanks\} tabIndex=\{-1\} role="status"/);
  assert.match(quote, /if \(state\.status !== "sent" \|\| !thanks\.current\) return;\s+thanks\.current\.scrollIntoView\?\.\(\{ block: "center" \}\);\s+thanks\.current\.focus\?\.\(\{ preventScroll: true \}\);/);
});

test("when the open form is loaded again and is now off or out of reach, what was typed stays", async () => {
  const quote = code("src/site/QuoteForm.jsx");
  const reload = quote.slice(quote.indexOf("async function reload()"), quote.indexOf("if (demo) {"));
  // The form is never swapped for the button here: only a note and the button are added under it.
  assert.doesNotMatch(reload, /status: "(failed|closed)"/);
  assert.match(reload, /stuck: !form\.accepting/);
  assert.match(reload, /stuck: true/);
  assert.match(quote, /\{state\.stuck && \(\s+<div className="mt-4 space-y-4 text-center">\s+<Alert tone="warning">\{STUCK_NOTE\}<\/Alert>\s+\{fallback\}/);
  const { STUCK_NOTE } = await app.load("/src/site/QuoteForm.jsx");
  assert.equal(STUCK_NOTE, "The form cannot take your request just now. What you typed is still here.");
});

test("two forms on one page do not share an element id", async () => {
  const { RequestForm } = await app.load("/src/pages/PublicRequestPage.jsx");
  const form = { business_name: "Ann Co", service_types: [], form_token: "t" };
  const one = () => h(RequestForm, { token: TOKEN, form, onReload: async () => null, onSent() {} });
  const html = await app.render(h("div", null, one(), one()));
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  const shared = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.ok(!shared.includes("capleki_leave_blank"), "the bot trap has no fixed id");
});

test("what the form sends: came_from only from the website", async () => {
  const { EMPTY_REQUEST, requestBody } = await app.load("/src/utils/requestForm.js");
  const filled = { ...EMPTY_REQUEST, name: "Q", address: "A", service_type: "S" };
  const sent = { windows: [], photos: [], formToken: "t" };
  assert.ok(!("came_from" in requestBody(filled, sent)));
  assert.equal(requestBody(filled, { ...sent, cameFrom: "website" }).came_from, "website");
});

test("the form's token is read from the request form's link, and nothing else", async () => {
  const { quoteThanks, requestToken } = await app.load("/src/site/siteUtils.js");
  assert.equal(requestToken(`https://capleki.com/request/${TOKEN}`), TOKEN);
  assert.equal(requestToken(`http://localhost:5173/request/${TOKEN}/`), TOKEN);
  for (const bad of [null, "", "/request/abc", "https://capleki.com/request/", "https://capleki.com/request/a b", "javascript:alert(1)", "https://x.com/request/abc/more"]) {
    assert.equal(requestToken(bad), null, String(bad));
  }
  assert.equal(quoteThanks("Ann Co"), "Thanks. Ann Co got your request and will be in touch.");
  assert.equal(quoteThanks(""), "Thanks. We got your request and will be in touch.");
});

test("the editor offers how visitors ask, with its help, and a link stays the start", async () => {
  const { buildConfig } = await app.load("/src/site/puckConfig.jsx");
  const { RequestQuote } = buildConfig({ pages: [{ slug: "", title: "Home" }], current: "" }).components;
  assert.equal(RequestQuote.fields.mode.label, "How visitors ask");
  assert.deepEqual(RequestQuote.fields.mode.options, [
    { value: "link", label: "Open the request form page" },
    { value: "form", label: "Show the form on this page" },
  ]);
  assert.deepEqual(RequestQuote.fields.mode.notes, ["The form takes name, phone, address, what they need and up to 5 photos. It lands in your Requests."]);
  assert.equal(RequestQuote.fields.mode.link, false);
  assert.equal(RequestQuote.defaultProps.mode, "link");
  const fields = RequestQuote.fields;
  assert.equal(RequestQuote.resolveFields({ props: { mode: "link" } }, { fields }).buttonLabel.label, "Button words");
  assert.equal(RequestQuote.resolveFields({ props: {} }, { fields }).buttonLabel.label, "Button words");
  // In form mode the words stay editable: the button shows while the form loads, when it
  // cannot load, and when the request form is off.
  const formFields = RequestQuote.resolveFields({ props: { mode: "form" } }, { fields });
  assert.equal(formFields.buttonLabel.label, "Button words, when the form cannot show");
  assert.equal(formFields.buttonLabel.type, "text");
  assert.equal(fields.buttonLabel.label, "Button words");
  // The choice is drawn without the Business details link the other choices have.
  const { SourceField } = await app.load("/src/site/sourceField.jsx");
  const drawn = await app.render(h(SourceField, { field: RequestQuote.fields.mode, name: "mode", value: undefined, onChange() {} }));
  assert.doesNotMatch(drawn, /Open Business details/);
  assert.match(drawn, /checked="" value="link"/);
});

test("both copies of the page format have the band's choice", (t) => {
  const client = JSON.parse(readFileSync(new URL("../src/site/blockSchema.json", import.meta.url), "utf8"));
  assert.deepEqual(client.blocks.RequestQuote.mode, { kind: "choice", values: ["link", "form"] });
  const server = new URL("../../server/site_shared/blockSchema.json", import.meta.url);
  // The website-only copy of the repo has no server folder.
  if (!existsSync(server)) return t.skip("no server folder here");
  assert.deepEqual(JSON.parse(readFileSync(server, "utf8")).blocks.RequestQuote.mode, client.blocks.RequestQuote.mode);
});

// --- Results ---------------------------------------------------------------------------------

const RESULTS = {
  days: 30,
  visits: 214,
  call_taps: 9,
  email_taps: 2,
  quote_taps: 6,
  requests: 5,
  quotes_sent: 4,
  jobs_won: 2,
  won_cents: 184000,
  top_pages: [
    { page_id: 1, title: "Home", visits: 150 },
    { page_id: null, title: "Pages you removed", visits: 4 },
  ],
};

test("the Results card's numbers in plain words", async () => {
  const results = await app.load("/src/site/editor/results.js");
  assert.deepEqual(results.resultLines(RESULTS).map((line) => line.words), [
    "214 visits",
    "9 calls tapped",
    "5 quote requests from your site",
    "2 jobs won, $1,840",
  ]);
  assert.deepEqual(results.resultLines(RESULTS).map((line) => line.label), ["visits", "calls tapped", "quote requests from your site", "jobs won, $1,840"]);
  const one = { visits: 1, call_taps: 1, requests: 1, jobs_won: 1, won_cents: 12345 };
  assert.deepEqual(results.resultLines(one).map((line) => line.words), ["1 visit", "1 call tapped", "1 quote request from your site", "1 job won, $123.45"]);
  assert.deepEqual(results.resultLines({}).map((line) => line.words), ["0 visits", "0 calls tapped", "0 quote requests from your site", "0 jobs won"]);
  assert.equal(results.resultsTitle(30), "Your website, last 30 days");
  assert.deepEqual(results.PERIODS.map(results.periodLabel), ["7 days", "30 days", "90 days"]);
  assert.ok(results.isEmpty({ ...RESULTS, visits: 0, call_taps: 0, email_taps: 0, quote_taps: 0, requests: 0, jobs_won: 0 }));
  assert.ok(!results.isEmpty({ requests: 1 }));
});

test("the Results card: numbers, pages, the period switch and the plain notes", async () => {
  const { ResultsBody } = await app.load("/src/site/editor/ResultsCard.jsx");
  const html = await app.render(h(ResultsBody, { days: 30, current: { data: RESULTS }, onDays() {}, onRetry() {}, siteUrl: "https://capleki.com/site/ann-co", ownAddress: false }));
  const text = words(html);
  assert.match(text, /^Your website, last 30 days 7 days 30 days 90 days/);
  for (const part of ["214 visits", "9 calls tapped", "5 quote requests from your site", "2 jobs won, $1,840", "Most visited pages", "Home 150", "Pages you removed 4"]) {
    assert.ok(text.includes(part), part);
  }
  assert.ok(text.includes("Calls tapped counts taps on your phone number. We cannot see if the call went through."));
  assert.ok(text.includes("We do not keep who visited. Counts have no cookies. Numbers are a guide."));
  assert.ok(!text.includes("Visits you make to your own web address are counted too."));
  assert.match(html, /aria-pressed="true"[^>]*>30 days</);
  assert.equal(html.match(/aria-pressed="false"/g).length, 2);
  // 44px tall on phones.
  assert.match(html, /max-md:min-h-11/);
  assert.doesNotMatch(text, /—/);

  const own = await app.render(h(ResultsBody, { days: 7, current: { data: RESULTS }, onDays() {}, onRetry() {}, ownAddress: true }));
  assert.ok(words(own).includes("Visits you make to your own web address are counted too."));
  assert.match(words(own), /last 7 days/);
});

test("the Results card when there is nothing yet, while it loads, and when it cannot load", async () => {
  const { ResultsBody } = await app.load("/src/site/editor/ResultsCard.jsx");
  const zero = { ...RESULTS, visits: 0, call_taps: 0, email_taps: 0, quote_taps: 0, requests: 0, quotes_sent: 0, jobs_won: 0, won_cents: 0, top_pages: [] };
  const empty = words(await app.render(h(ResultsBody, { days: 30, current: { data: zero }, onDays() {}, onRetry() {}, siteUrl: "https://capleki.com/site/ann-co" })));
  assert.ok(empty.includes("No visits yet. Share your link to get your first ones. Copy link"));
  // No link to copy while the site is not live, and no asking to share one.
  const offline = words(await app.render(h(ResultsBody, { days: 30, current: { data: zero }, onDays() {}, onRetry() {}, siteUrl: null })));
  assert.ok(!offline.includes("Copy link"));
  assert.ok(!offline.includes("Share your link"));
  assert.ok(offline.includes("Your site is not live yet. Publish it to start counting visits."));
  const loading = words(await app.render(h(ResultsBody, { days: 30, current: null, onDays() {}, onRetry() {} })));
  assert.ok(loading.includes("Loading…"));
  const failed = words(await app.render(h(ResultsBody, { days: 30, current: { error: new Error("x") }, onDays() {}, onRetry() {} })));
  assert.ok(failed.includes("The results could not be loaded. Try again"));
});

test("Results is in the editor's bar and on the dashboard while the site is live", () => {
  assert.match(code("src/site/editor/EditorBar.jsx"), /onClick=\{\(\) => onDialog\("results"\)\}>\{RESULTS_BUTTON\}/);
  const dialogs = code("src/site/editor/EditorDialogs.jsx");
  assert.match(dialogs, /dialog === "results" &&/);
  assert.match(dialogs, /<ResultsCard siteUrl=\{site\.published && !site\.taken_down \? site\.url : null\} ownAddress=\{Boolean\(site\.domain\?\.connected\)\} \/>/);
  const dashboard = code("src/pages/DashboardPage.jsx");
  assert.match(dashboard, /<WebsiteResults \/>/);
  assert.match(dashboard, /if \(!site\?\.published \|\| site\.taken_down\) return null;/);
  assert.match(code("src/site/editor/ResultsCard.jsx"), /load\(`\/api\/site\/results\?days=\$\{days\}`\)/);
});

test("the dashboard shows nothing for a site until it is known to be live", async () => {
  const { WebsiteResults } = await app.load("/src/pages/DashboardPage.jsx");
  const html = await app.render(h(WebsiteResults, { load: async () => ({ site: { published: true, url: "https://x" } }) }));
  assert.equal(html, "");
});

// --- Requests ----------------------------------------------------------------------------------

test("a request from the website has a small From your website tag; others have none", async () => {
  const { FromWebsite } = await app.load("/src/pages/RequestsPage.jsx");
  assert.equal(words(await app.render(h(FromWebsite, { request: { came_from: "website" } }))), "From your website");
  assert.equal(await app.render(h(FromWebsite, { request: { came_from: null } })), "");
  assert.equal(await app.render(h(FromWebsite, { request: {} })), "");
  // The phone list shows it too.
  assert.match(code("src/pages/RequestsPage.jsx"), /request\.came_from === "website" && \(/);
});
