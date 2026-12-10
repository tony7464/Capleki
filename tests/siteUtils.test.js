import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  contrast,
  FONTS,
  isAppName,
  linkProblem,
  mailHref,
  pagePath,
  paragraphs,
  priceText,
  readableAs,
  readableOn,
  resolveLink,
  safeHref,
  slugProblem,
  slugify,
  starterPages,
  telHref,
  themeVars,
  typedSlug,
  webHref,
  withDefaults,
} from "../src/site/siteUtils.js";
import { PRESETS } from "../src/site/styles.js";

test("only ordinary links are ever drawn", () => {
  for (const good of ["https://example.com/a?b=1#c", "http://example.com", "mailto:ann@example.com", "tel:+14025550101", " https://example.com "]) {
    assert.equal(safeHref(good), good.trim());
  }
  const bad = ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "/relative", "example.com", "https://exa mple.com", 'https://x.com/"on', `https://${"x".repeat(2000)}`, "", null, 5, undefined];
  for (const value of bad) assert.equal(safeHref(value), null, String(value));

  assert.equal(telHref("(402) 555-0101"), "tel:4025550101");
  assert.equal(telHref("+1 402 555 0101"), "tel:+14025550101");
  assert.equal(telHref("555"), null);
  assert.equal(telHref(""), null);
  // An extension stays in the words shown; the link dials the number alone.
  assert.equal(telHref("(402) 555-0101 x12"), "tel:4025550101");
  assert.equal(telHref("+44 20 7946 0958 X 12"), "tel:+442079460958");
  // Never two numbers run together, or more digits than a phone number has.
  assert.equal(telHref("402-555-0101 402-555-0102"), null);
  assert.equal(telHref("402+555+0101"), "tel:4025550101");
  assert.equal(mailHref(" ann@example.com "), "mailto:ann@example.com");
  for (const value of ["not an email", 'a"b@example.com', "a@b", "", null]) assert.equal(mailHref(value), null, String(value));
});

test("a button goes where its action says, or nowhere", () => {
  const site = {
    slug: "ann-co",
    pages: [
      { slug: "", title: "Home" },
      { slug: "about", title: "About" },
    ],
    request_url: "https://crewjobtrack.com/request/abc",
    settings: { phone: "(402) 555-0101", email: "ann@example.com" },
  };
  assert.deepEqual(resolveLink({ action: "request" }, site), { href: "https://crewjobtrack.com/request/abc?from=website", internal: false });
  assert.deepEqual(resolveLink({}, site), { href: "https://crewjobtrack.com/request/abc?from=website", internal: false });
  assert.deepEqual(resolveLink({ action: "call" }, site), { href: "tel:4025550101", internal: false });
  assert.deepEqual(resolveLink({ action: "email" }, site), { href: "mailto:ann@example.com", internal: false });
  assert.deepEqual(resolveLink({ action: "page", page: "about" }, site), { href: "/site/ann-co/about", internal: true });
  assert.deepEqual(resolveLink({ action: "page", page: "" }, site), { href: "/site/ann-co", internal: true });
  assert.deepEqual(resolveLink({ action: "link", href: "https://example.com" }, site), { href: "https://example.com", internal: false });
  // Nowhere to go: a page that is gone, a link that is not a link, no phone.
  assert.equal(resolveLink({ action: "page", page: "gone" }, site), null);
  assert.equal(resolveLink({ action: "link", href: "javascript:alert(1)" }, site), null);
  const bare = { ...site, request_url: null, settings: { phone: "", email: "" } };
  assert.equal(resolveLink({ action: "request" }, bare), null);
  assert.equal(resolveLink({ action: "call" }, bare), null);
  assert.equal(resolveLink({ action: "email" }, bare), null);
  // With no request form, a request button calls instead.
  assert.deepEqual(resolveLink({ action: "request" }, { ...site, request_url: null }), { href: "tel:4025550101", internal: false });
  // In the editor, a button with nowhere to go says what to do about it.
  assert.equal(linkProblem({ action: "request" }, site), null);
  assert.match(linkProblem({ action: "page", page: "gone" }, site), /page it went to is gone/);
  assert.match(linkProblem({ action: "link", href: "" }, site), /needs a web address/);
  assert.match(linkProblem({ action: "link", href: "example,com" }, site), /does not work/);
  // An address typed without https:// works, the way the server saves it.
  assert.deepEqual(resolveLink({ action: "link", href: " Example.com/prices " }, site), { href: "https://Example.com/prices", internal: false });
  assert.equal(webHref("www.example.co.uk"), "https://www.example.co.uk");
  for (const bad of ["javascript:alert(1)", "ann@example.com", "example", "example.com:8080", "//example.com", "https://", "", null]) {
    assert.equal(webHref(bad), null, String(bad));
  }
  assert.match(linkProblem({ action: "call" }, bare), /phone under Site settings/);
  assert.match(linkProblem({ action: "email" }, bare), /email under Site settings/);
  assert.match(linkProblem({}, bare), /request form/);
  assert.equal(pagePath({ slug: "ann-co" }, ""), "/site/ann-co");
  // The owner's preview keeps its links inside the preview.
  assert.equal(pagePath({ slug: "ann-co", base: "/website/preview" }, "about"), "/website/preview/about");
  assert.deepEqual(resolveLink({ action: "page", page: "" }, { ...site, base: "/website/preview" }), { href: "/website/preview", internal: true });
});

test("a site's look comes from its settings, with sensible defaults", () => {
  const defaults = withDefaults(null, "Ann Co");
  assert.equal(defaults.name, "Ann Co");
  assert.equal(defaults.cta, "request");
  assert.equal(defaults.show_prices, false);
  const mine = withDefaults({ name: "Ann and Co", color: "#111111", show_phone: false, tagline: null }, "Ann Co");
  assert.deepEqual([mine.name, mine.color, mine.show_phone, mine.tagline], ["Ann and Co", "#111111", false, ""]);

  const light = themeVars(withDefaults({ color: "#facc15" }));
  assert.equal(light["--site-color"], "#facc15");
  // Dark text on a light color, white on a dark one.
  assert.equal(light["--site-on-color"], "#111827");
  assert.equal(readableOn("#1e3a8a"), "#ffffff");
  assert.equal(light["--site-bg"], "#ffffff");
  const dark = themeVars(withDefaults({ mode: "dark", color: "not a color", font: "classic" }));
  assert.equal(dark["--site-bg"], "#0f172a");
  assert.equal(dark["--site-color"], "#2563eb");
  assert.match(dark.fontFamily, /Georgia/);
  assert.match(themeVars(withDefaults({ font: "comic" })).fontFamily, /Inter/);
});

// themeVars({}) as it was before corners, space, header and heading letters could be picked.
const FIRST_LOOK = {
  "--site-color": "#2563eb",
  "--site-on-color": "#ffffff",
  "--site-accent": "#2563eb",
  "--site-bg": "#ffffff",
  "--site-alt": "#f8fafc",
  "--site-fg": "#0f172a",
  "--site-muted": "#475569",
  "--site-border": "#e2e8f0",
  fontFamily: '"Inter Variable", "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
};

test("a site with none of the new look settings keeps exactly the look it had", () => {
  const modern = FIRST_LOOK.fontFamily;
  // The first look's corners (rounded-2xl cards, rounded-xl buttons), room (1 times what it
  // was), and headings (bold, in the site's own letters).
  const today = {
    ...FIRST_LOOK,
    "--site-radius": "1.4rem",
    "--site-button-radius": "1.05rem",
    "--site-space": "1",
    "--site-heading-font": modern,
    "--site-heading-weight": "700",
    "--site-heading-case": "none",
  };
  assert.deepEqual(themeVars({}), today);
  // Those corners are the app's own rounded-2xl and rounded-xl, which the blocks used before.
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  assert.equal(css.match(/--radius-2xl:\s*([^;]+);/)[1], today["--site-radius"]);
  assert.equal(css.match(/--radius-xl:\s*([^;]+);/)[1], today["--site-button-radius"]);
  assert.deepEqual(themeVars(withDefaults({})), today);
  // The colours and letters it had are untouched by the new keys.
  for (const [key, value] of Object.entries(FIRST_LOOK)) assert.equal(themeVars({})[key], value, key);
  // An old site's settings, as the server holds them, are filled in with the first look.
  const old = withDefaults({ name: "Ann Co", color: "#7c3aed", font: "classic" });
  assert.deepEqual([old.shape, old.spacing, old.header, old.style], ["rounded", "roomy", "left", undefined]);
  assert.deepEqual(themeVars(old)["--site-heading-font"], themeVars(old).fontFamily);
  // Unknown values are the first look too, never a broken one.
  const odd = themeVars({ shape: "blob", spacing: "huge", font: "comic", header: "right" });
  assert.deepEqual(
    [odd["--site-radius"], odd["--site-button-radius"], odd["--site-space"], odd["--site-heading-weight"], odd.fontFamily],
    ["1.4rem", "1.05rem", "1", "700", modern],
  );
  assert.equal(themeVars({ shape: "constructor", spacing: "toString" })["--site-radius"], "1.4rem");
  assert.equal(themeVars({ spacing: "toString" })["--site-space"], "1");
});

test("corners, room and heading letters follow the site's settings", () => {
  assert.deepEqual(FONTS.map(([value]) => value), ["modern", "classic", "friendly", "strong", "clean"]);
  assert.deepEqual(FONTS.find(([value]) => value === "strong"), ["strong", "Strong"]);
  const soft = themeVars({ shape: "soft" });
  assert.deepEqual([soft["--site-radius"], soft["--site-button-radius"]], ["0.5rem", "0.375rem"]);
  const square = themeVars({ shape: "square", spacing: "snug" });
  assert.deepEqual([square["--site-radius"], square["--site-button-radius"], square["--site-space"]], ["0px", "0px", "0.75"]);
  // Every corner is a length with a unit, so calc(var(--site-radius) * 0.75) on gallery tiles is a valid length.
  for (const shape of ["rounded", "soft", "square"]) {
    const vars = themeVars({ shape });
    for (const key of ["--site-radius", "--site-button-radius"]) assert.match(vars[key], /^\d+(\.\d+)?(px|rem)$/, `${shape} ${key}`);
  }
  assert.equal(themeVars({ spacing: "roomy" })["--site-space"], "1");
  // Strong: the app's own Bricolage Grotesque for headings, a little heavier; Inter for words.
  const strong = themeVars({ font: "strong" });
  assert.match(strong["--site-heading-font"], /^"Bricolage Grotesque Variable"/);
  assert.equal(strong["--site-heading-weight"], "800");
  assert.equal(strong.fontFamily, FIRST_LOOK.fontFamily);
  // Clean: the letters every computer has, for headings and words alike.
  const clean = themeVars({ font: "clean" });
  assert.match(clean.fontFamily, /Helvetica.*Arial/);
  assert.equal(clean["--site-heading-font"], clean.fontFamily);
  assert.equal(themeVars({ font: "classic" })["--site-heading-font"], themeVars({ font: "classic" }).fontFamily);
});

test("the site's color is readable wherever it is used for words", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
  assert.equal(contrast("#2563eb", "#2563eb"), 1);
  // The words on the color are whichever of white and near-black reads better.
  for (const color of ["#facc15", "#22c55e", "#38bdf8", "#f97316", "#1e3a8a", "#2563eb", "#808080", "#000000", "#ffffff"]) {
    const on = readableOn(color);
    assert.ok(contrast(on, color) >= contrast(on === "#ffffff" ? "#111827" : "#ffffff", color), color);
    for (const mode of ["light", "dark"]) {
      const vars = themeVars(withDefaults({ color, mode }));
      // As words on the page (prices, the phone, the current menu page), on both backgrounds.
      for (const background of [vars["--site-bg"], vars["--site-alt"]]) {
        assert.ok(contrast(vars["--site-accent"], background) >= 4.5, `${color} on ${background} (${mode})`);
      }
      // As a background, the color is the owner's own.
      assert.equal(vars["--site-color"], color);
    }
  }
  // A color that already reads well is left alone; one that does not keeps its hue.
  assert.equal(themeVars(withDefaults({ color: "#1d4ed8" }))["--site-accent"], "#1d4ed8");
  const gold = themeVars(withDefaults({ color: "#facc15" }))["--site-accent"];
  assert.notEqual(gold, "#facc15");
  assert.notEqual(gold, "#0f172a");
  assert.equal(readableAs("#facc15", "#0f172a", ["#ffffff"], 100), "#0f172a");
});

test("every ready-made look reads well: its color as words on both backgrounds, and the words on its buttons", () => {
  assert.deepEqual(PRESETS.map((preset) => preset.id), ["plain", "bold", "classic", "friendly", "sharp"]);
  for (const preset of PRESETS) {
    const vars = themeVars(withDefaults(preset.settings));
    for (const background of [vars["--site-bg"], vars["--site-alt"]]) {
      assert.ok(contrast(vars["--site-accent"], background) >= 4.5, `${preset.id}: words on ${background}`);
    }
    assert.ok(contrast(vars["--site-on-color"], vars["--site-color"]) >= 4.5, `${preset.id}: words on its buttons`);
  }
  // Plain is the look every site had first, exactly.
  assert.deepEqual(themeVars(withDefaults(PRESETS[0].settings)), themeVars({}));
});

test("typed text becomes paragraphs, and names become addresses", () => {
  assert.deepEqual(paragraphs("One.\n\nTwo\nstill two.\n\n\n  Three  "), ["One.", "Two\nstill two.", "Three"]);
  assert.deepEqual(paragraphs(""), []);
  assert.deepEqual(paragraphs(null), []);
  assert.equal(slugify("Ann's Window & Gutter Co."), "anns-window-gutter-co");
  assert.equal(slugify("  ---  "), "");
  assert.equal(slugify("x".repeat(80)).length, 40);
  // Typing an address: a hyphen at the end stays, so the next word can follow it.
  assert.equal(typedSlug("Acme "), "acme-");
  assert.equal(typedSlug("acme-"), "acme-");
  assert.equal(typedSlug("Ann's  Window & Gutter"), "anns-window-gutter");
  assert.equal(typedSlug("-acme"), "acme");
  assert.equal(typedSlug("x".repeat(60)).length, 40);
  let typed = "";
  for (const key of "ann-co windows") typed = typedSlug(typed + key);
  assert.equal(typed, "ann-co-windows");
  assert.equal(isAppName("Crew Job Tracker Pros"), true);
  assert.equal(isAppName("crewjobtrack"), true);
  assert.equal(isAppName("Capleki"), true);
  assert.equal(isAppName("capleki-billing"), true);
  assert.equal(isAppName("my-capleki"), true);
  assert.equal(isAppName("Crew Cuts"), false);
  assert.equal(isAppName(null), false);
  assert.equal(slugProblem("acme-windows"), null);
  for (const bad of ["ab", "Acme", "acme_windows", "-acme", "acme--co", "x".repeat(41), ""]) assert.ok(slugProblem(bad), bad);
  assert.equal(priceText({ price: "8.50", unit: "window" }), "$8.50 per window");
  assert.equal(priceText({ price: "150.00", unit: "" }), "$150.00");
  assert.equal(priceText({ name: "No price" }), "");
});

test("a new site starts with four pages of blocks the site knows", () => {
  const pages = starterPages("Ann Co");
  assert.deepEqual(pages.map((page) => page.title), ["Home", "Services", "About", "Contact"]);
  const known = new Set(["Hero", "Heading", "Text", "Button", "Services", "Features", "Reviews", "Faq", "Contact", "RequestQuote", "Columns", "Spacer", "Divider"]);
  const ids = new Set();
  for (const page of pages) {
    assert.deepEqual(page.data.root, { props: {} });
    for (const block of page.data.content) {
      assert.ok(known.has(block.type), block.type);
      assert.ok(block.props.id.startsWith(`${block.type}-`));
      ids.add(block.props.id);
    }
  }
  // Every block has its own id.
  assert.equal(ids.size, pages.reduce((count, page) => count + page.data.content.length, 0));
  assert.match(pages[0].data.content[0].props.title, /Ann Co/);
  assert.equal(starterPages("").at(0).data.content[0].props.title, "Welcome");
  // Nothing made up: no review from a customer who does not exist, no opening hours nobody gave.
  const blocks = pages.flatMap((page) => page.data.content);
  assert.equal(blocks.some((block) => block.type === "Reviews"), false);
  assert.ok(blocks.filter((block) => block.type === "Contact").every((block) => block.props.hours === ""));
  assert.ok(!JSON.stringify(pages).includes("happy customer"));
});

test("a site's pages are found wherever the site lives", () => {
  const site = { slug: "ann-co" };
  assert.equal(pagePath(site, ""), "/site/ann-co");
  assert.equal(pagePath(site, "about"), "/site/ann-co/about");
  // The owner's preview of drafts.
  assert.equal(pagePath({ ...site, base: "/website/preview" }, "about"), "/website/preview/about");
  // The business's own web address: the home page is the address itself.
  assert.equal(pagePath({ ...site, base: "" }, ""), "/");
  assert.equal(pagePath({ ...site, base: "" }, "about"), "/about");
});

test("a new site's text is formatted text, and its settings have a place for a logo and a description", () => {
  const text = starterPages({ line: "Family run." }, { business: { name: "Ann Co" } })
    .flatMap((page) => page.data.content)
    .filter((block) => block.type === "Text");
  assert.ok(text.length >= 1);
  for (const block of text) {
    assert.match(block.props.html, /^<p>.*<\/p>$/);
    assert.equal("text" in block.props, false);
  }
  const settings = withDefaults({});
  assert.deepEqual([settings.logo, settings.logo_only, settings.description], ["", false, ""]);
  // Links keep out what cannot be seen, as the server does.
  assert.equal(safeHref("https://exam\u0001ple.com/"), null);
  assert.equal(webHref("exam\u0000ple.com"), null);
});

// Piece 2c: the phone bar is off on a site made before it existed, and on for a new one.
test("the phone bar is off unless the site turns it on, and a new site starts with it on", () => {
  assert.equal(withDefaults({}).call_bar, false);
  assert.equal(withDefaults({ name: "Ann Co", color: "#7c3aed" }).call_bar, false);
  assert.equal(withDefaults({ call_bar: true }).call_bar, true);
  // The look does not depend on it.
  assert.deepEqual(themeVars(withDefaults({ call_bar: true })), themeVars({}));
  const start = readFileSync(new URL("../src/site/editor/StartSite.jsx", import.meta.url), "utf8");
  assert.match(start, /withDefaults\(\{ call_bar: true \}, /);
  const settings = readFileSync(new URL("../src/site/editor/SiteSettingsDialog.jsx", import.meta.url), "utf8");
  assert.match(settings, />Phone bar</);
  assert.match(settings, /label="Show a Call and Get a quote bar at the bottom of phones"/);
  assert.match(settings, /description="It stays on screen while visitors scroll\. It shows only on phones\."/);
  assert.match(settings, /checked=\{Boolean\(values\.call_bar\)\}/);
  // The switch is part of the settings, which are still saved whole and only when changed.
  assert.match(settings, /if \(JSON\.stringify\(values\) !== JSON\.stringify\(start\)\) body\.settings = values;/);
});
