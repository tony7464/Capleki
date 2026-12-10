// Run with: npm test. Landing page and website builder review findings (R-122 to R-141):
// each rule as a plain function, and the pages that show it drawn by the real app on the server.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { PUBLIC_PAGES, SITE_ORIGIN, applyPageHead, pageHeadHtml } from "../src/config/publicPages.js";
import { mainHeading, priceText } from "../src/site/siteUtils.js";
import { PANEL_INPUT } from "../src/site/panelStyles.js";
import {
  INTERVALS,
  PICKED_PLAN_KEY,
  WEBSITE_ADDON_MONTHLY,
  forgetPickedPlan,
  pickedPlan,
  rememberPickedPlan,
  websiteLine,
} from "../src/utils/billing.js";
import { SCENE_QUERY, wantsScene } from "../src/utils/landing.js";
import { code, part, startVite, words } from "./ssr.js";

let app;
let LandingPage;
let SiteView;
let PublicSitePage;

before(async () => {
  app = await startVite();
  ({ default: LandingPage } = await app.load("/src/pages/landing/LandingPage.jsx"));
  ({ default: SiteView } = await app.load("/src/site/SiteView.jsx"));
  ({ default: PublicSitePage } = await app.load("/src/pages/PublicSitePage.jsx"));
});

after(async () => {
  await app?.close();
});

// A storage that keeps things in memory, like localStorage.
function memoryStorage() {
  const kept = new Map();
  return {
    getItem: (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => kept.set(key, String(value)),
    removeItem: (key) => kept.delete(key),
    kept,
  };
}

const PLANS = { solo: { id: "solo" }, crew: { id: "crew" }, pro: { id: "pro" } };
const known = (id) => Object.hasOwn(PLANS, id);

// ---- R-122: the website on the pricing page ----

test("R-122: pricing no longer says every plan has every feature, and names the website on each plan", async () => {
  assert.equal(websiteLine({ id: "pro" }), "Your website included");
  assert.equal(websiteLine({ id: "solo" }), `Your website: +$${WEBSITE_ADDON_MONTHLY} a month`);
  const html = await app.render(h(LandingPage, { section: "pricing" }), { path: "/pricing" });
  const text = words(html);
  assert.doesNotMatch(text, /Every plan includes every feature/);
  assert.equal(text.match(/Your website: \+\$15 a month/g).length, 2);
  assert.equal(text.match(/Your website included/g).length, 1);
  // A feature card for the website builder.
  assert.match(part(html, "li", "Your own website"), /drag/);
});

// ---- R-123: the plan picked on the pricing page ----

test("R-123: the plan and period picked before sign-up are the billing card's starting choice, then forgotten", () => {
  const storage = memoryStorage();
  assert.equal(pickedPlan(storage, known), null);
  rememberPickedPlan(storage, "pro", true);
  assert.equal(PICKED_PLAN_KEY, "capleki:plan");
  assert.deepEqual(pickedPlan(storage, known), { plan: "pro", interval: "year", website: false });
  rememberPickedPlan(storage, "solo", false);
  assert.deepEqual(pickedPlan(storage, known), { plan: "solo", interval: "month", website: false });
  // Anything odd is no choice at all.
  storage.setItem(PICKED_PLAN_KEY, JSON.stringify({ plan: "gold", yearly: true }));
  assert.equal(pickedPlan(storage, known), null);
  storage.setItem(PICKED_PLAN_KEY, "{not json");
  assert.equal(pickedPlan(storage, known), null);
  forgetPickedPlan(storage);
  assert.equal(storage.kept.size, 0);
  // No storage (turned off): nothing breaks.
  rememberPickedPlan(undefined, "pro", true);
  assert.equal(pickedPlan(undefined, known), null);
  const throwing = { getItem() { throw new Error("off"); }, setItem() { throw new Error("off"); }, removeItem() { throw new Error("off"); } };
  rememberPickedPlan(throwing, "pro", true);
  assert.equal(pickedPlan(throwing, known), null);
  forgetPickedPlan(throwing);

  const signup = code("src/pages/SignupPage.jsx");
  assert.match(signup, /rememberPickedPlan\(globalThis\.localStorage, plan\.id, yearly\)/);
  assert.doesNotMatch(signup, /cjt:plan/);
  const card = code("src/pages/SettingsBillingCard.jsx");
  assert.match(card, /pickedPlan\(globalThis\.localStorage/);
  assert.match(card, /if \(hasPlan\) forgetPickedPlan\(globalThis\.localStorage\)/);
});

// ---- R-124: each public page's own head ----

test("R-124: the build gives each public page its own title and address, and the page keeps them right", () => {
  const shell = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const [path, page] of Object.entries(PUBLIC_PAGES)) {
    const html = pageHeadHtml(shell, path);
    assert.match(html, new RegExp(`<title>${page.title}</title>`));
    assert.match(html, new RegExp(`<link rel="canonical" href="${SITE_ORIGIN}${path}" />`));
    assert.match(html, new RegExp(`<meta property="og:url" content="${SITE_ORIGIN}${path}" />`));
    assert.match(html, new RegExp(`<meta property="og:title" content="${page.title}" />`));
    assert.equal(html.match(/rel="canonical"/g).length, 1);
    assert.match(html, /<div id="root"><\/div>/);
  }
  assert.equal(pageHeadHtml(shell, "/login"), null);
  assert.deepEqual(Object.keys(PUBLIC_PAGES), ["/pricing", "/terms", "/privacy", "/sms-consent"]);

  // In the browser: the tags follow the page, and go back after.
  const tag = (value) => ({ value, getAttribute() { return this.value; }, setAttribute(_name, next) { this.value = next; } });
  const canonical = tag("https://capleki.com/");
  const ogUrl = tag("https://capleki.com/");
  const doc = { querySelector: (selector) => (selector.includes("canonical") ? canonical : ogUrl) };
  const undo = applyPageHead(doc, "/terms");
  assert.equal(canonical.value, "https://capleki.com/terms");
  assert.equal(ogUrl.value, "https://capleki.com/terms");
  undo();
  assert.equal(canonical.value, "https://capleki.com/");
  applyPageHead(doc, "/");
  assert.equal(canonical.value, "https://capleki.com/");

  const config = code("vite.config.js");
  assert.match(config, /fileName: `\$\{path\.slice\(1\)\}\/index\.html`/);
  assert.match(code("src/App.jsx"), /<PublicPageHead \/>/);
  assert.match(code("src/pages/landing/LandingPage.jsx"), /PUBLIC_PAGES\["\/pricing"\]\.title/);
});

// ---- R-126, R-135, R-136: a business's website as visitors see it ----

const SITE = {
  slug: "ann-co",
  name: "Ann Co",
  url: "https://capleki.com/site/ann-co",
  settings: { phone: "(402) 555-0101", email: "ann@example.com", show_phone: true, cta: "none" },
  pages: [
    { slug: "", title: "Home", in_menu: true },
    { slug: "services", title: "Services", in_menu: true },
  ],
  request_url: null,
  services: [],
  images: {},
};

const block = (type, props) => ({ type, props: { id: `${type}-1`, ...props } });

function drawSite(content, site = SITE) {
  return app.render(h(SiteView, { site, page: { slug: "services", title: "Services", data: { content } } }), { path: "/site/ann-co/services" });
}

test("R-126: menu, phone, email and FAQ rows are 44px places to tap", async () => {
  const html = await drawSite([block("Faq", { title: "Questions", items: [{ question: "Free quotes?", answer: "Yes." }] })]);
  assert.match(part(html, "nav"), /min-h-11/);
  for (const link of part(html, "nav").match(/<a\b[^>]*>/g)) assert.match(link, /min-h-11/);
  assert.match(html, /<a href="tel:[^"]*" class="inline-flex min-h-11/);
  assert.match(html, /<a href="mailto:[^"]*" class="inline-flex min-h-11/);
  assert.match(part(html, "summary", "Free quotes?"), /min-h-11/);
});

test("R-135: a page with no Hero gets its first Heading as its one h1, and an empty heading draws nothing", async () => {
  const content = [
    block("Heading", { text: "", level: 2 }),
    block("Heading", { text: "Our services", level: 2 }),
    block("Heading", { text: "Prices", level: 3 }),
  ];
  assert.equal(mainHeading(content), content[1]);
  assert.equal(mainHeading([block("Hero", { title: "Welcome" }), ...content]), null);
  // A Hero with no title draws no h1, so the heading is the main one.
  assert.equal(mainHeading([block("Hero", { title: " " }), ...content]), content[1]);
  // Inside columns too.
  const nested = [block("Columns", { count: 2, first: [block("Heading", { text: "Inside" })], second: [] })];
  assert.equal(mainHeading(nested), nested[0].props.first[0]);
  assert.equal(mainHeading(undefined), null);

  const html = await drawSite(content);
  assert.equal(html.match(/<h1\b/g).length, 1);
  assert.match(part(html, "h1"), /Our services/);
  assert.match(part(html, "h3"), /Prices/);
  assert.doesNotMatch(html, /<h2[^>]*><\/h2>/);
  const hero = await drawSite([block("Hero", { title: "" })]);
  assert.doesNotMatch(hero, /<h1/);
});

test("R-136: empty lists and a request band with nowhere to go are left off the live site", async () => {
  const content = [
    block("Features", { title: "Why us", items: [] }),
    block("Reviews", { title: "What customers say", items: [] }),
    block("Faq", { title: "Questions", items: [] }),
    block("RequestQuote", { title: "Ready to get started?", text: "Send us a few details.", buttonLabel: "Request a quote" }),
  ];
  const noWay = { ...SITE, settings: { ...SITE.settings, phone: "", show_phone: false } };
  const html = await drawSite(content, noWay);
  for (const gone of ["Why us", "What customers say", "Questions", "Ready to get started?"]) assert.doesNotMatch(html, new RegExp(gone));
  // With a request form, the band is back, with its button.
  const withForm = await drawSite(content, { ...noWay, request_url: "https://capleki.com/request/abc" });
  assert.match(withForm, /Ready to get started\?/);
  assert.match(withForm, /href="https:\/\/capleki.com\/request\/abc\?from=website"/);
});

// ---- R-127, R-138, R-141: the landing page on a phone ----

test("R-127: the landing page's main buttons, switch and section links are 44px on a phone", async () => {
  const html = await app.render(h(LandingPage), { path: "/" });
  const header = part(html, "header");
  assert.match(header, /<a[^>]*class="[^"]*h-11[^"]*"[^>]*href="\/login"|href="\/login"[^>]*class="[^"]*h-11/);
  assert.match(header, /href="\/signup"[^>]*class="[^"]*max-sm:h-11|class="[^"]*max-sm:h-11[^"]*"[^>]*href="\/signup"/);
  const sections = html.match(/<nav[^>]*aria-label="Sections"[^>]*>[\s\S]*?<\/nav>/)[0];
  assert.match(sections, /md:hidden/);
  assert.deepEqual(words(sections).split(" "), ["Features", "Pricing", "FAQ"]);
  for (const link of sections.match(/<a\b[^>]*>/g)) assert.match(link, /h-11/);
  for (const button of part(html, "div", "Monthly").match(/<button\b[^>]*>/g)) assert.match(button, /min-h-11/);
});

test("R-138: a tapped step of How it works stays put", () => {
  const page = code("src/pages/landing/LandingPage.jsx");
  assert.match(page, /const moving = !paused && !still && !picked;/);
  assert.match(page, /setPicked\(true\);\s*setActive\(index\);/);
});

test("R-141: the 3D scene loads only on a wide screen, and not when saving data", async () => {
  assert.equal(SCENE_QUERY, "(min-width: 1024px)");
  assert.equal(wantsScene(true, { connection: { saveData: false } }), true);
  assert.equal(wantsScene(true, {}), true);
  assert.equal(wantsScene(true, undefined), true);
  assert.equal(wantsScene(false, {}), false);
  assert.equal(wantsScene(true, { connection: { saveData: true } }), false);
  // Drawn on the server (no wide screen known): the still picture, not the scene.
  const html = await app.render(h(LandingPage), { path: "/" });
  assert.match(html, /src="\/marketing\/employee-my-jobs-mobile\.webp"/);
  assert.match(code("src/pages/landing/LandingPage.jsx"), /\{scene \? \(/);
});

// ---- R-139: Yearly, everywhere ----

test("R-139: billing says Yearly, as pricing does", () => {
  assert.deepEqual(INTERVALS.map((one) => one.label), ["Monthly", "Yearly"]);
  const card = code("src/pages/SettingsBillingCard.jsx");
  assert.doesNotMatch(card, /Annual|annual/);
  assert.match(card, /Yearly gives you/);
});

// ---- R-130: prices on a site ----

test("R-130: a price of 0 is left out, and larger prices get a thousands separator", () => {
  assert.equal(priceText({ price: "0.00", unit: "job" }), "");
  assert.equal(priceText({ price: "1250.00", unit: "job" }), "$1,250.00 per job");
  assert.equal(priceText({ price: "8.5", unit: "" }), "$8.50");
  assert.equal(priceText({ price: "abc" }), "");
});

// ---- R-134: a page that is not there, or did not load ----

test("R-134: a missing page offers the home page, a failed load offers Try again, in plain colors", async () => {
  // On a business's own address, a path no page can have: the home page there is /.
  const html = await app.render(h(PublicSitePage, { host: "ann-co", missing: true }), { path: "/about/old" });
  assert.match(part(html, "h1"), /This page is not here/);
  assert.match(html, /href="\/"[^>]*>Go to the home page/);
  assert.match(html, /bg-white/);
  assert.doesNotMatch(html, /Try again/);
  const page = code("src/pages/PublicSitePage.jsx");
  assert.match(page, /const home = host \? "\/" : `\/site\/\$\{slug\}`;/);
  assert.match(page, /This page could not be loaded/);
  assert.match(page, /setTries\(\(value\) => value \+ 1\)/);
});

// ---- R-128, R-129, R-131, R-132, R-133: the website editor ----

test("R-128: on a phone the editor says editing works there, folds its tools into More, and shows the save state", () => {
  const editor = code("src/pages/WebsitePage.jsx");
  const bar = code("src/site/editor/EditorBar.jsx");
  assert.match(editor, /Editing works on a phone\. A bigger screen is easier for long pages\./);
  assert.match(bar, /<div className="hidden md:contents">\{tools\}<\/div>/);
  assert.match(bar, /<MoreIcon className="h-4 w-4" \/> More/);
  assert.match(code("src/site/editor/HeaderActions.jsx"), /<span className="text-xs text-muted" role="status">\{STATUS_TEXT\[status\]\}<\/span>/);
  assert.match(PANEL_INPUT, /text-base/);
  assert.match(PANEL_INPUT, /md:text-sm/);
});

test("R-129: a failed load says so with Try again, and never stands in an empty photo list or request form", () => {
  const editor = code("src/pages/WebsitePage.jsx");
  const photos = code("src/site/editor/usePhotoLibrary.js");
  for (const source of [editor, photos]) {
    assert.doesNotMatch(source, /\{ images: \[\], max: 0, enabled: false \}/);
    assert.doesNotMatch(source, /\{ request_url: null, services: \[\] \}/);
  }
  assert.match(editor, /This page of the editor could not be loaded\./);
  assert.match(editor, /<Button className="mt-4" onClick=\{retryLoad\}>Try again<\/Button>/);
  assert.match(editor, /setLoaded\(\{ id: page\.id, failed: true, status: error\?\.status, message: error\?\.message \}\)/);
});

test("R-131, R-132, R-133: taking the site down asks first, it goes back up as it was, and Publish says how long", () => {
  const editor = code("src/pages/WebsitePage.jsx");
  const settings = code("src/site/editor/SiteSettingsDialog.jsx");
  assert.match(settings, /Take your site down\?/);
  assert.match(settings, /liveChange\("\/api\/site\/unpublish", TAKEN_DOWN_NOTICE\)/);
  assert.match(settings, /liveChange\("\/api\/site\/relaunch", BACK_UP_NOTICE\)/);
  assert.match(settings, /Put the site back up/);
  assert.match(code("src/site/editor/HeaderActions.jsx"), /site\.published && !site\.has_changes && status === "saved"/);
  assert.match(editor, /It can take up to a minute for visitors to see the changes\./);
});

// ---- R-137: deleting a photo ----

test("R-137: a photo's Delete is its own row under it, and the photo is a button only when picking", () => {
  const library = code("src/site/PhotoLibrary.jsx");
  assert.doesNotMatch(library, /h-7 w-7/);
  assert.match(library, /onPick=\{choosing \? \(\) => onPick\(image\.id\) : undefined\}/);
  assert.match(library, /<TrashIcon className="h-4 w-4" \/> Delete/);
  assert.match(library, /\{onPick \? \(/);
});
