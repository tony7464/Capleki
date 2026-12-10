// Run with: npm test. Polish pass 4 close-out: what the review of the Settings, website
// builder and consistency fixes found, each as a plain rule or as the real app draws it.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { EDITOR_NO_ANSWER, editorLoadFailure } from "../src/site/siteUtils.js";
import { jobsListFilter, withParam, withoutNewJob } from "../src/utils/jobs.js";
import { closeMenuOutside } from "../src/utils/modal.js";
import { businessNameProblem } from "../src/utils/settings.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let TimeZoneCard;
let SiteView;

before(async () => {
  app = await startVite();
  ({ TimeZoneCard } = await app.load("/src/pages/SettingsBusinessCards.jsx"));
  ({ default: SiteView } = await app.load("/src/site/SiteView.jsx"));
});

after(async () => {
  await app?.close();
});

const OWNER = { id: 1, name: "Ann Owner", role: "owner", timezone: "America/Chicago", companies: [{ id: 1, role: "owner" }] };
const loaded = (data) => ({ data, setData() {}, error: null, retry() {}, retrying: false });

// A stand-in for the page's document: listeners by event name, and a dispatch.
function fakeDocument() {
  const listeners = {};
  return {
    listeners,
    addEventListener: (name, fn) => (listeners[name] = [...(listeners[name] || []), fn]),
    removeEventListener: (name, fn) => (listeners[name] = (listeners[name] || []).filter((one) => one !== fn)),
    fire: (name, event) => (listeners[name] || []).forEach((fn) => fn(event)),
  };
}

function fakeMenu() {
  const inside = { name: "inside" };
  const summary = { focused: false, focus() { this.focused = true; } };
  return {
    open: true,
    inside,
    summary,
    contains: (node) => node === inside,
    removeAttribute(name) {
      if (name === "open") this.open = false;
    },
    querySelector: (selector) => (selector === "summary" ? summary : null),
  };
}

// ---- Time zone: saved with a button, not on every change ----

test("time zone: a change is only picked; Save sends it, and the select is never disabled", async () => {
  const html = await app.render(h(TimeZoneCard, { business: loaded({ timezone: "America/Chicago" }) }), {
    path: "/settings",
    auth: { user: OWNER, loading: false, refresh: async () => OWNER },
  });
  const select = part(html, "select");
  assert.doesNotMatch(select.match(/<select\b[^>]*>/)[0], /disabled/);
  // Nothing has changed yet, so Save waits.
  assert.match(html, /<button[^>]*type="submit"[^>]*disabled=""[^>]*>Save<\/button>/);
  const card = code("src/pages/SettingsBusinessCards.jsx");
  const zone = card.slice(card.indexOf("export function TimeZoneCard"), card.indexOf("export function YourDataCard"));
  assert.doesNotMatch(zone, /onChange=\{\(event\) => change\(/);
  assert.match(zone, /<form onSubmit=\{submit\}/);
  assert.doesNotMatch(zone, /disabled=\{saving\}\s*onChange/);
});

// ---- Tax: Remove asks in the house order, and keeps focus ----

test("tax remove: Keep it comes first, then a solid red Remove; the Remove button is not held back while asking", () => {
  const card = code("src/pages/SettingsTaxCard.jsx");
  const question = card.slice(card.indexOf("{asking && ("), card.indexOf("</Alert>"));
  assert.ok(question.indexOf("Keep it") < question.indexOf("Remove {row.postal_code}"));
  assert.match(question, /variant="danger"\s/);
  assert.doesNotMatch(card, /disabled=\{busy \|\| asking\}/);
});

// ---- One sentence for a missing business name ----

test("business name: the website says Clients, as the server does", () => {
  assert.match(businessNameProblem("  "), /^Enter your business name\. Clients see it/);
  assert.doesNotMatch(businessNameProblem(""), /Customers/);
});

// ---- Admin: a failed page can be tried again; a failed search keeps its old title ----

test("admin: activity can retry a page that failed, and the list's title follows the search it shows", () => {
  const page = code("src/pages/AdminPage.jsx");
  const activity = page.slice(page.indexOf("function RecentActivity"));
  assert.match(activity, /useRetryAsync\(api, `\/api\/admin\/events/);
  assert.match(activity, /<TryAgain error=\{error\} onRetry=\{retry\} retrying=\{retrying\} \/>/);
  assert.match(activity, /next === page \? retry\(\) : setPage\(next\)/);
  const list = page.slice(page.indexOf("function Businesses"), page.indexOf("function WaitingAddresses"));
  assert.match(list, /setResult\(\{ \.\.\.data, query \}\)/);
  assert.match(list, /title=\{result\.query \? `\$\{result\.total\} found` : "Newest first"\}/);
});

// ---- Checklist hint ----

test("checklist hint names Estimate visit as the service to type", () => {
  assert.match(code("src/pages/SettingsChecklistsCard.jsx"), /use the service "\$\{ESTIMATE_VISIT\}" and list what to look at and photograph\./);
});

// ---- The live site: FAQ triangle, and a band with no button words ----

const SITE = {
  slug: "ann-co",
  name: "Ann Co",
  url: "https://capleki.com/site/ann-co",
  settings: { phone: "", email: "ann@example.com", show_phone: false, cta: "none" },
  pages: [{ slug: "", title: "Home", in_menu: true }],
  request_url: null,
  services: [],
  images: {},
};
const block = (type, props) => ({ type, props: { id: `${type}-1`, ...props } });
const drawSite = (content) => app.render(h(SiteView, { site: SITE, page: { slug: "", title: "Home", data: { content } } }), { path: "/site/ann-co" });

test("FAQ rows keep the open/close triangle: the summary is a list-item, not a flex box", async () => {
  const html = await drawSite([block("Faq", { title: "Questions", items: [{ question: "Free quotes?", answer: "Yes." }] })]);
  const summary = part(html, "summary", "Free quotes?").match(/<summary\b[^>]*>/)[0];
  assert.match(summary, /list-item/);
  assert.match(summary, /min-h-11/);
  assert.doesNotMatch(summary, /\bflex\b/);
});

test("a request band whose button words were cleared still shows its headline; one with words and nowhere to go does not", async () => {
  const headline = await drawSite([block("RequestQuote", { title: "We do it right", text: "Since 1999.", buttonLabel: "" })]);
  assert.match(words(headline), /We do it right/);
  const nowhere = await drawSite([block("RequestQuote", { title: "Ready to start?", text: "", buttonLabel: "Request a quote" })]);
  assert.doesNotMatch(words(nowhere), /Ready to start/);
});

// ---- Website editor ----

test("site settings: taking the site down or back up keeps the dialog open when something above is not saved", () => {
  const page = code("src/site/editor/SiteSettingsDialog.jsx");
  const live = page.slice(page.indexOf("async function liveChange"), page.indexOf("return (", page.indexOf("async function liveChange")));
  assert.match(live, /if \(!unsaved\) return onClose\(\);/);
  assert.match(live, /setLiveDone\(/);
  assert.match(page, /\{liveDone && <Alert tone="success">\{liveDone\}<\/Alert>\}/);
  // Keep it up comes before Take it down, as every question does.
  const ask = page.slice(page.indexOf('title="Take your site down?"'));
  assert.ok(ask.indexOf("Keep it up") < ask.indexOf("Take it down"));
});

test("the phone's More menu closes on a press outside it and on Escape", () => {
  const doc = fakeDocument();
  const menu = fakeMenu();
  const undo = closeMenuOutside(doc, menu);
  doc.fire("pointerdown", { target: menu.inside });
  assert.equal(menu.open, true, "a press inside leaves it open");
  doc.fire("pointerdown", { target: { name: "editor" } });
  assert.equal(menu.open, false);
  menu.open = true;
  doc.fire("keydown", { key: "a" });
  assert.equal(menu.open, true);
  doc.fire("keydown", { key: "Escape" });
  assert.equal(menu.open, false);
  assert.equal(menu.summary.focused, true, "focus goes back to More");
  undo();
  assert.equal(doc.listeners.pointerdown.length, 0);
  assert.equal(doc.listeners.keydown.length, 0);
  assert.match(code("src/site/editor/EditorBar.jsx"), /closeMenuOutside\(document, moreMenu\.current\)/);
});

test("an editor page that fails to load blames the connection only when no answer came", () => {
  assert.deepEqual(editorLoadFailure({ status: undefined }), { hint: EDITOR_NO_ANSWER, reloadSite: false });
  assert.deepEqual(editorLoadFailure({ status: 502, message: "Bad gateway" }), { hint: EDITOR_NO_ANSWER, reloadSite: false });
  assert.deepEqual(editorLoadFailure({ status: 404, message: "Page not found." }), { hint: "Page not found.", reloadSite: true });
  assert.equal(editorLoadFailure({ status: 404 }).hint, "This page is not there any more.");
  assert.equal(editorLoadFailure(null).reloadSite, false);
  const page = code("src/pages/WebsitePage.jsx");
  assert.match(page, /setLoaded\(\{ id: page\.id, failed: true, status: error\?\.status, message: error\?\.message \}\)/);
  assert.match(page, /<p className="mt-1 text-sm text-muted">\{failure\.hint\}<\/p>/);
});

// ---- R-157 follow-up: the photo pop-up keeps the arrow keys ----

test("the photo pop-up does not move focus into its Kind box, so the arrow keys still change the photo", () => {
  const modal = code("src/components/ui/Modal.jsx");
  assert.match(modal, /focusField = true \}\) \{/);
  assert.match(modal, /if \(!focusField\) return undo;/);
  assert.match(code("src/components/photos/PhotoLightbox.jsx"), /focusField=\{false\}/);
});

// ---- R-154 follow-up: a confirm that removes nothing is not red ----

test("ConfirmButton's second button is red unless told otherwise; making a first calendar link is not", () => {
  const button = code("src/components/ConfirmButton.jsx");
  assert.match(button, /confirmVariant = "danger",/);
  assert.match(button, /<Button variant=\{confirmVariant\} size="sm" onClick=\{confirm\}/);
  const links = code("src/components/CalendarLinks.jsx");
  const create = links.slice(links.indexOf('label="Create calendar link"'), links.indexOf("/>", links.indexOf('label="Create calendar link"')));
  assert.match(create, /confirmVariant="primary"/);
});

// ---- R-153 follow-up: the Jobs status and search live in the address ----

test("jobs: ?status= and ?q= are read back, odd statuses ignored, and closing the new-job form keeps them", () => {
  assert.deepEqual(jobsListFilter(new URLSearchParams("status=completed&q=%20oak%20")), { status: "completed", q: "oak" });
  assert.deepEqual(jobsListFilter(new URLSearchParams("status=bogus")), { status: "", q: "" });
  assert.equal(withParam(new URLSearchParams("q=oak&new=1"), "q", "").toString(), "new=1");
  assert.equal(withParam(new URLSearchParams("new=1"), "status", "scheduled").toString(), "new=1&status=scheduled");
  assert.equal(withoutNewJob(new URLSearchParams("new=1&client=4&status=completed&q=oak")).toString(), "status=completed&q=oak");
  const page = code("src/pages/JobsPage.jsx");
  assert.match(page, /const \{ status, q \} = jobsListFilter\(searchParams\);/);
  assert.doesNotMatch(page, /setSearchParams\(\{\}/);
});
