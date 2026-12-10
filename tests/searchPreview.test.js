import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  counter,
  DESCRIPTION_LIMIT,
  pageDescription,
  pageTitle,
  pageWords,
  sharePhoto,
  shareTitle,
  shorten,
  shownAddress,
  shownHost,
  standardTitle,
  suggestedTitle,
  TITLE_LIMIT,
} from "../src/site/seo.js";
import { startVite, words } from "./ssr.js";

// Page settings: a page's own search title, words and share photo (track 4, piece 5a). The
// cut-off rules here must match the server's (server/site_content.py shorten, SEO limits).

const PHOTO = "a".repeat(32);
const OTHER = "b".repeat(32);
const page = (content, root = {}) => ({ schema_version: 1, content, root: { props: root } });
const block = (type, props) => ({ type, props: { id: `${type}-1`, ...props } });

let app;
before(async () => {
  app = await startVite();
});
after(async () => {
  await app?.close();
});

test("words are cut at a word, with …, the same as the server cuts them", () => {
  // The server's own answers for these (site_content.shorten).
  assert.equal(
    shorten("Drain cleaning and water heaters in Omaha, Bellevue and Papillion, by Ann Co", 70),
    "Drain cleaning and water heaters in Omaha, Bellevue and Papillion…",
  );
  assert.equal(shorten("a".repeat(100), 70), `${"a".repeat(69)}…`);
  assert.equal(shorten("Plumbing, drains, heaters. And much more work in town", 40), "Plumbing, drains, heaters. And much…");
  // An emoji counts as one character, as it does on the server.
  assert.equal(shorten("😀".repeat(80), 70), `${"😀".repeat(69)}…`);
  assert.equal(shorten("Short", 70), "Short");
  assert.equal([TITLE_LIMIT, DESCRIPTION_LIMIT].join(), "70,160");
});

test("the counter says how many of the limit, and when Google may cut it", () => {
  assert.deepEqual(counter("x".repeat(52), 70), { label: "52 of 70", over: false });
  assert.deepEqual(counter("x".repeat(70), 70), { label: "70 of 70", over: false });
  assert.deepEqual(counter("x".repeat(71), 70), { label: "71 of 70", over: true });
  // Counted the way the head has it: on one line.
  assert.deepEqual(counter("  two\n\nlines  ", 160), { label: "9 of 160", over: false });
  assert.deepEqual(counter(undefined, 160), { label: "0 of 160", over: false });
});

test("the title is the page's own when written, cut to 70, and today's otherwise", () => {
  const plain = page([]);
  assert.equal(pageTitle({ data: plain, name: "Ann Co", pageTitle: "Home", home: true }), "Ann Co");
  assert.equal(pageTitle({ data: plain, name: "Ann Co", pageTitle: "About us", home: false }), "About us · Ann Co");
  assert.equal(pageTitle({ data: plain, name: "", pageTitle: "Home", home: true }), "Home");
  assert.equal(standardTitle({ name: "Ann Co", pageTitle: "About us", home: false }), "About us · Ann Co");
  const own = page([], { seo_title: "  Plumber in   Omaha  " });
  assert.equal(pageTitle({ data: own, name: "Ann Co", pageTitle: "Home", home: true }), "Plumber in Omaha");
  const long = page([], { seo_title: "Drain cleaning and water heaters in Omaha, Bellevue and Papillion, by Ann Co" });
  assert.equal(pageTitle({ data: long, name: "Ann Co", pageTitle: "Home", home: true }), "Drain cleaning and water heaters in Omaha, Bellevue and Papillion…");
  // A link preview shows the page's own name beside the site's, or the title written for it.
  assert.equal(shareTitle({ data: plain, name: "Ann Co", pageTitle: "About us", home: false }), "About us");
  assert.equal(shareTitle({ data: own, name: "Ann Co", pageTitle: "About us", home: false }), "Plumber in Omaha");
});

test("the description is the page's own words first, then today's rule", () => {
  const content = [block("Columns", { first: [block("Text", { html: "<p>Family <strong>owned</strong> since 2010.</p>" })] })];
  assert.equal(pageWords(content), "Family owned since 2010.");
  assert.equal(pageDescription({ data: page(content), siteDescription: "Window cleaning.", home: true }), "Window cleaning.");
  assert.equal(pageDescription({ data: page(content), siteDescription: "Window cleaning.", home: false }), "Family owned since 2010.");
  const own = page(content, { seo_description: `${"Drains and heaters in Omaha. ".repeat(10)}` });
  const said = pageDescription({ data: own, siteDescription: "Window cleaning.", home: true });
  assert.ok(said.startsWith("Drains and heaters in Omaha.") && said.endsWith("…") && Array.from(said).length <= 160);
  assert.equal(pageDescription({ data: page([]), siteDescription: "", home: false }), "");
});

test("the share photo is the one picked, else the page's first photo", () => {
  const content = [block("Text", { html: "<p>Hi</p>" }), block("Gallery", { items: [{ image: OTHER, caption: "" }] })];
  assert.equal(sharePhoto(page(content, { share_image: PHOTO })), PHOTO);
  assert.equal(sharePhoto(page(content)), OTHER);
  assert.equal(sharePhoto(page([block("Hero", { title: PHOTO })], { share_image: "nope" })), "");
});

test("addresses are shown the way Google and a text message show them", () => {
  assert.equal(shownAddress("https://capleki.com/site/ann-co/about-us"), "capleki.com › site › ann-co › about-us");
  assert.equal(shownAddress("https://www.annco.com"), "www.annco.com");
  assert.equal(shownHost("https://www.annco.com/about-us"), "www.annco.com");
});

test("the title idea uses only the saved trade, city and state", () => {
  assert.equal(suggestedTitle({ trade: "Plumbing", city: "Omaha", region: "NE", name: "Ann Co", pageTitle: "Home", home: true }), "Plumbing in Omaha, NE · Ann Co");
  assert.equal(suggestedTitle({ trade: "Plumbing", city: "Omaha", region: "", name: "", pageTitle: "Home", home: true }), "Plumbing in Omaha");
  assert.equal(suggestedTitle({ trade: "Plumbing", city: "Omaha", region: "NE", name: "Ann Co", pageTitle: "About us", home: false }), "About us · Plumbing in Omaha, NE");
  // Nothing is made up: no trade or no city, no idea.
  assert.equal(suggestedTitle({ trade: "", city: "Omaha", region: "NE", name: "Ann Co", home: true }), "");
  assert.equal(suggestedTitle({ trade: "Plumbing", city: "", region: "NE", name: "Ann Co", home: true }), "");
});

test("the previews show the title, address, words and photo as they will be", async () => {
  const { SearchPreview, Counter, OVER } = await app.load("/src/site/editor/SearchPreview.jsx");
  const data = page([block("Text", { html: "<p>We clean windows.</p>" })], { seo_title: "Window cleaning in Omaha", share_image: PHOTO });
  const html = await app.render(
    h(SearchPreview, { data, site: { name: "Ann Co", url: "https://capleki.com/site/ann-co", description: "" }, page: { slug: "about-us", title: "About us", home: false } }),
  );
  const said = words(html);
  assert.ok(said.includes("On Google") && said.includes("In a text message"), said);
  assert.ok(said.includes("capleki.com › site › ann-co › about-us") && said.includes("Window cleaning in Omaha"), said);
  assert.ok(said.includes("We clean windows.") && said.includes("capleki.com"), said);
  assert.match(html, new RegExp(`/api/public/site-images/${PHOTO}\\?size=thumb`));
  // No words and no photo: a nudge, and the site's first letter in place of a photo.
  const bare = words(await app.render(h(SearchPreview, { data: page([]), site: { name: "Ann Co", url: "https://x.example", description: "" }, page: { slug: "", title: "Home", home: true } })));
  assert.ok(bare.includes("Add a short description") && bare.includes("A"), bare);

  const fine = words(await app.render(h(Counter, { text: "x".repeat(52), limit: 70 })));
  assert.equal(fine, "52 of 70");
  const over = await app.render(h(Counter, { text: "x".repeat(71), limit: 70 }));
  assert.equal(words(over), `71 of 70. ${OVER}`);
  assert.match(over, /text-amber-700/);
  assert.equal(OVER, "Google may cut this.");
});

test("Search and sharing in the side panel holds the three search settings", async () => {
  const { buildConfig } = await app.load("/src/site/puckConfig.jsx");
  const config = buildConfig({ pages: [{ slug: "", title: "Home" }, { slug: "about", title: "About" }], current: "about" });
  // Not "Page settings": that is the dialog with the page's name and address.
  assert.equal(config.root.label, "Search and sharing");
  const fields = config.root.fields;
  assert.deepEqual(
    Object.entries(fields).map(([name, field]) => [name, field.type, field.label]),
    [
      ["seo_title", "custom", "Title in Google"],
      ["seo_description", "custom", "Short description"],
      ["share_image", "custom", "Photo when the link is shared"],
    ],
  );
  assert.deepEqual(fields.seo_title.page, { slug: "about", title: "About", home: false });
  assert.equal(buildConfig({ pages: [{ slug: "", title: "Home" }], current: "" }).root.fields.seo_title.page.home, true);
  // The wording the plan gives.
  const source = readFileSync(new URL("../src/site/editor/SearchPreview.jsx", import.meta.url), "utf8");
  for (const line of ["How this page shows in search and texts", "Shows when someone texts or posts your link.", "e.g. Drain cleaning and water heaters in Omaha and Bellevue. Call for a same-week visit."]) {
    assert.ok(source.includes(line), line);
  }
});

test("the live site's browser tab uses the page's own search title", () => {
  const source = readFileSync(new URL("../src/pages/PublicSitePage.jsx", import.meta.url), "utf8");
  assert.match(source, /document\.title = pageTitle\(\{ data: data\.page\.data/);
});

test("the server cuts to the same limits", { skip: !existsSync(new URL("../../server/site_content.py", import.meta.url)) }, () => {
  const server = readFileSync(new URL("../../server/site_content.py", import.meta.url), "utf8");
  assert.match(server, new RegExp(`SEO_TITLE_LIMIT = ${TITLE_LIMIT}\\b`));
  assert.match(server, new RegExp(`SEO_DESCRIPTION_LIMIT = ${DESCRIPTION_LIMIT}\\b`));
});

// --- Inside the editor ---------------------------------------------------------------
// The editor gives every block and field { editing, site, covers } (WebsitePage.jsx). These
// draw the search fields inside that, the way the editor does.

const EDITOR_SITE = {
  slug: "ann-co",
  url: "https://capleki.com/site/ann-co",
  name: "Ann Co",
  settings: { description: "Drains and heaters in Omaha." },
  trade: "plumbing",
  business: { city: "Omaha", region: "NE", towns: ["Omaha", "Bellevue"] },
};

async function inEditor(element, site = EDITOR_SITE) {
  const { SiteContext, PhotosContext } = await app.load("/src/site/SiteContext.js");
  const photos = { images: [], choose: async () => null };
  return app.render(
    h(SiteContext.Provider, { value: { editing: true, site, covers: {} } }, h(PhotosContext.Provider, { value: photos }, element)),
  );
}

test("the title field reads the editor's site: the idea from Business details and the business name", async () => {
  const { SeoTitleField } = await app.load("/src/site/editor/SearchPreview.jsx");
  const field = (page) => ({ label: "Title in Google", page });
  const home = await inEditor(h(SeoTitleField, { field: field({ slug: "", title: "Home", home: true }), value: "", onChange() {} }));
  const said = words(home);
  assert.ok(said.includes("Idea from your Business details: Plumbing in Omaha, NE · Ann Co"), said);
  assert.ok(said.includes("Use this"), said);
  // The button says what it does for someone who hears it on its own.
  assert.match(home, /aria-label="Use this title: Plumbing in Omaha, NE · Ann Co"/);
  // The home page goes by the business's name until a title is typed.
  assert.match(home, /placeholder="Ann Co"/);

  const about = words(await inEditor(h(SeoTitleField, { field: field({ slug: "about-us", title: "About us", home: false }), value: "", onChange() {} })));
  assert.ok(about.includes("Idea from your Business details: About us · Plumbing in Omaha, NE"), about);
  // No trade saved: no idea, nothing made up.
  const plain = words(await inEditor(h(SeoTitleField, { field: field({ slug: "", title: "Home", home: true }), value: "", onChange() {} }), { ...EDITOR_SITE, trade: "" }));
  assert.ok(!plain.includes("Idea"), plain);
});

test("the share photo field's previews read the editor's site: its address, name and description", async () => {
  const { SharePhotoParts } = await app.load("/src/site/editor/SearchPreview.jsx");
  const html = await inEditor(
    h(SharePhotoParts, { field: { label: "Photo when the link is shared", page: { slug: "", title: "Home", home: true } }, value: "", onChange() {}, data: page([]) }),
  );
  const said = words(html);
  assert.ok(said.includes("capleki.com › site › ann-co"), said);
  assert.ok(said.includes("Drains and heaters in Omaha."), said);
  assert.ok(!said.includes("Add a short description"), said);
  // The site's first letter stands in for a photo, and the text preview shows the host.
  assert.ok(said.includes(" A Ann Co capleki.com"), said);
});

test("Search and sharing's town tip reads the editor's site", async () => {
  const { PageTip } = await app.load("/src/site/editor/BlockTip.jsx");
  const tip = (data, site) => inEditor(h(PageTip, { data, page: { slug: "", title: "Home", home: true } }), site).then(words);
  assert.equal(await tip(page([])), "Tip: add a town, like Plumbing in Omaha.");
  // The title names a town already: no tip.
  assert.equal(await tip(page([], { seo_title: "Ann Co plumbers in Bellevue" })), "");
  // No trade: the other wording.
  assert.equal(await tip(page([]), { ...EDITOR_SITE, trade: "" }), "Tip: add a town to your title, like Omaha.");
});

test("editor code reads the site from the editor's { editing, site, covers }, never as the site itself", () => {
  const files = ["src/site/editor/SearchPreview.jsx", "src/site/editor/BlockTip.jsx"];
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /=\s*useSite\(\);/, file);
  }
});
