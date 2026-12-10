// Run with: npm test. Every block a business's website can have, drawn as the real site and
// the editor draw it: with nothing filled in, and with everything filled in.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, mock, test } from "node:test";
import { createElement as h } from "react";
import { code, startVite, words } from "./ssr.js";

const SCHEMA = JSON.parse(readFileSync(new URL("../src/site/blockSchema.json", import.meta.url), "utf8"));
const NAMES = Object.keys(SCHEMA.blocks);

let app;
let blocks;
let SiteContext;
let SiteView;

before(async () => {
  app = await startVite();
  blocks = await app.load("/src/site/blocks.jsx");
  ({ SiteContext } = await app.load("/src/site/SiteContext.js"));
  ({ default: SiteView } = await app.load("/src/site/SiteView.jsx"));
});

after(async () => {
  await app?.close();
});

const PHOTO = "0123456789abcdef0123456789abcdef";
const OTHER_PHOTO = "fedcba9876543210fedcba9876543210";

// A site with nothing filled in, and one with everything.
const BARE_SITE = {
  slug: "ann-co",
  name: "Ann Co",
  settings: { phone: "", email: "", show_phone: false, cta: "none", cta_label: "" },
  pages: [{ slug: "", title: "Home", in_menu: true }],
  request_url: null,
  services: [],
  images: {},
};
const FULL_SITE = {
  slug: "ann-co",
  name: "Ann Co",
  settings: { phone: "555-201-3344", email: "ann@example.com", show_phone: true, cta: "request", cta_label: "Get a quote" },
  pages: [
    { slug: "", title: "Home", in_menu: true },
    { slug: "about", title: "About", in_menu: true },
  ],
  request_url: "/request/ann-co",
  services: [{ name: "Gutter cleaning", description: "Front and back.", price: "120.00", unit: "each" }],
  images: { [PHOTO]: { width: 1200, height: 800 }, [OTHER_PHOTO]: { width: 800, height: 800 } },
  business: {
    hours: {
      mon: [{ open: "08:00", close: "17:00" }],
      tue: [{ open: "08:00", close: "17:00" }],
      wed: [{ open: "08:00", close: "17:00" }],
      thu: [{ open: "08:00", close: "17:00" }],
      fri: [{ open: "08:00", close: "17:00" }],
      sat: [{ open: "09:00", close: "12:00" }],
      sun: [],
    },
    timezone: "America/Chicago",
    emergency_calls: true,
    towns: ["Bellevue", "Papillion"],
    city: "Omaha",
    region: "NE",
  },
};

const button = { buttonLabel: "Ask for a quote", action: "request" };
// Every setting of every block, filled in (blockSchema.json lists them).
const FULL = {
  Hero: { title: "Gutters done right", text: "Cleaned and fixed.", ...button, align: "center", tone: "brand", image: PHOTO },
  Heading: { text: "Our work", level: 2, align: "left" },
  Text: { html: "<p>We clean gutters.</p><ul><li><p>Fast</p></li></ul>", align: "left", size: "large" },
  Image: { image: PHOTO, alt: "A clean gutter", caption: "Done last week", size: "medium", shape: "landscape", align: "center" },
  PhotoText: { image: PHOTO, alt: "A roof", side: "right", title: "Who we are", html: "<p>Two brothers.</p>", buttonLabel: "About us", action: "page", page: "about" },
  Gallery: { title: "Photos", items: [{ image: PHOTO, caption: "Before" }, { image: OTHER_PHOTO, caption: "After" }], columns: 2 },
  BeforeAfter: { title: "Before and after", items: [{ before: PHOTO, after: OTHER_PHOTO, caption: "Moss cleared off a roof" }] },
  Team: { title: "Meet the team", items: [{ name: "Sam", role: "Lead roofer", photo: OTHER_PHOTO, text: "Ten years on roofs." }] },
  Credentials: { title: "License and insurance", items: [{ label: "License", text: "NE 12345" }, { label: "Insured", text: "" }] },
  Services: { title: "Services", intro: "What we do.", source: "custom", items: [{ name: "Gutter repair", description: "Seams and leaks." }], columns: 2 },
  Features: { title: "Why us", items: [{ title: "On time", text: "We show up when we say." }] },
  Reviews: { title: "What people say", items: [{ quote: "Great job.", name: "Sam", place: "Austin" }] },
  Faq: { title: "Questions", items: [{ question: "Free quotes?", answer: "Yes." }] },
  RequestQuote: { title: "Ready to start?", text: "Tell us about the job.", buttonLabel: "Request a quote" },
  Contact: { title: "Get in touch", text: "We answer fast.", hours: "Mon to Fri, 8 to 5", area: "Austin and nearby" },
  Hours: { title: "Opening hours", source: "business", custom: "Call to book.", show_open_now: "yes", emergency_note: "After hours, leave a message." },
  ServiceArea: { title: "Towns we serve", intro: "And places nearby.", source: "business", towns: [{ name: "Ralston" }], maps_link: "yes" },
  Button: { label: "Call us", action: "call", align: "center", variant: "outline" },
  Columns: { count: 3 },
  Spacer: { size: "large" },
  Divider: {},
};
// The words each block shows when filled in, so a block that quietly draws nothing is caught.
const SHOWS = {
  Hero: "Gutters done right",
  Heading: "Our work",
  Text: "We clean gutters.",
  Image: "Done last week",
  PhotoText: "Two brothers.",
  Gallery: "Photos",
  BeforeAfter: "Moss cleared off a roof",
  Team: "Sam Lead roofer Ten years on roofs.",
  Credentials: "License NE 12345 Insured",
  Services: "Gutter repair",
  Features: "We show up when we say.",
  Reviews: "Great job.",
  Faq: "Free quotes?",
  RequestQuote: "Tell us about the job.",
  Contact: "Mon to Fri, 8 to 5",
  Hours: "Monday to Friday 8:00 AM to 5:00 PM",
  ServiceArea: "Bellevue Papillion",
  Button: "Call us",
  Columns: "",
  Spacer: "",
  Divider: "",
};

// Columns are handed what goes in them, already drawn (SiteView does that on the live site).
function propsFor(name, props) {
  if (name !== "Columns") return props;
  const column = (text) => h("p", null, text);
  return props.count ? { ...props, first: column("One"), second: column("Two"), third: column("Three") } : props;
}

function draw(name, props, { site, editing }) {
  return app.render(h(SiteContext.Provider, { value: { site, editing } }, h(blocks[name], propsFor(name, props))));
}

// A tag for words that holds none: what an emptied setting must never leave on a live site.
// Layout boxes are not checked: some blocks keep an empty box (the space above a button that
// has nowhere to go, or a band with nothing filled in), and taking it out would move live
// sites by a few pixels before their owners change anything.
const EMPTY_TAG = /<(h1|h2|h3|p|span|a|figcaption|blockquote|li|dt|dd|summary)\b[^>]*>\s*<\/\1>/;
// Blocks whose whole point is an empty box: space, a line, empty columns.
const SHAPE_ONLY = new Set(["Spacer", "Divider", "Columns"]);

test("the test covers the 21 blocks a site may have", () => {
  assert.equal(NAMES.length, 21);
  assert.deepEqual(Object.keys(FULL).sort(), [...NAMES].sort());
  for (const name of NAMES) assert.equal(typeof blocks[name], "function", `${name} is a block`);
});

for (const name of NAMES) {
  test(`${name}: draws with nothing filled in and with everything, on the live site and in the editor`, async () => {
    for (const editing of [false, true]) {
      await draw(name, {}, { site: BARE_SITE, editing });
      await draw(name, {}, { site: FULL_SITE, editing });
      await draw(name, FULL[name], { site: BARE_SITE, editing });
      const full = await draw(name, FULL[name], { site: FULL_SITE, editing });
      if (SHOWS[name]) assert.match(words(full), new RegExp(SHOWS[name].replace(/[.?]/g, "\\$&")), `${name} shows its words (editing: ${editing})`);
    }
  });

  test(`${name}: settings left empty leave no empty tags on the live site`, async () => {
    if (SHAPE_ONLY.has(name)) return;
    for (const site of [BARE_SITE, FULL_SITE]) {
      const html = await draw(name, {}, { site, editing: false });
      assert.doesNotMatch(html, EMPTY_TAG, `${name} with nothing filled in: ${html}`);
      // Every text setting emptied one at a time, the rest filled in.
      for (const [key, field] of Object.entries(SCHEMA.blocks[name])) {
        if (field.kind !== "text") continue;
        const emptied = await draw(name, { ...FULL[name], [key]: "" }, { site, editing: false });
        assert.doesNotMatch(emptied, EMPTY_TAG, `${name} with ${key} empty: ${emptied}`);
      }
    }
  });
}

test("every block in the schema is drawn on the live site, not skipped", async () => {
  // SiteView skips a name it does not know: a block missing there shows in the editor only.
  for (const name of NAMES) {
    if (!SHOWS[name]) continue;
    const content = [{ type: name, props: { id: `${name}-1`, ...FULL[name] } }];
    const html = await app.render(h(SiteView, { site: { ...FULL_SITE, url: "https://capleki.com/site/ann-co" }, page: { slug: "", title: "Home", data: { content } } }), { path: "/site/ann-co" });
    assert.match(words(html), new RegExp(SHOWS[name].replace(/[.?]/g, "\\$&")), `${name} is drawn by SiteView`);
  }
});

// Piece 2a: corners, room and heading letters come from the site's CSS variables, each with
// the first look as its fallback, so a site that never picked them looks as it did.
test("blocks take their corners, room and heading letters from the site's look", async () => {
  const card = await draw("Features", FULL.Features, { site: FULL_SITE, editing: false });
  assert.match(card, /rounded-\[var\(--site-radius,1\.4rem\)\]/);
  assert.match(card, /py-\[calc\(2\.5rem\*var\(--site-space,1\)\)\] sm:py-\[calc\(3\.5rem\*var\(--site-space,1\)\)\]/);
  assert.match(card, /<h2 class="[^"]*\[font-weight:var\(--site-heading-weight,700\)\]/);
  assert.doesNotMatch(card, /rounded-2xl|font-bold/);
  const button = await draw("Button", { label: "Call us", action: "call" }, { site: FULL_SITE, editing: false });
  assert.match(button, /<a [^>]*class="[^"]*rounded-\[var\(--site-button-radius,1\.05rem\)\]/);
  // A hero with a photo has more room than one without, as before.
  const hero = await draw("Hero", FULL.Hero, { site: FULL_SITE, editing: false });
  assert.match(hero, /sm:py-\[calc\(8rem\*var\(--site-space,1\)\)\]/);
  assert.doesNotMatch(hero, /sm:py-\[calc\(6rem/);
  const plainHero = await draw("Hero", { ...FULL.Hero, image: "" }, { site: FULL_SITE, editing: false });
  assert.match(plainHero, /sm:py-\[calc\(6rem\*var\(--site-space,1\)\)\]/);
  const gallery = await draw("Gallery", FULL.Gallery, { site: FULL_SITE, editing: false });
  assert.match(gallery, /rounded-\[calc\(var\(--site-radius,1\.4rem\)\*0\.75\)\]/);
});

test("the header has the name on the left unless the site puts it in the middle", async () => {
  const page = { slug: "", title: "Home", data: { content: [] } };
  const render = (settings) =>
    app.render(h(SiteView, { site: { ...FULL_SITE, settings: { ...FULL_SITE.settings, ...settings } }, page }), { path: "/site/ann-co" });
  const header = (html) => html.match(/<header[\s\S]*<\/header>/)[0];
  const left = header(await render({}));
  assert.doesNotMatch(left, /items-center gap-3 text-center/);
  assert.match(left, /<nav aria-label="Pages" class="[^"]*order-last/);
  assert.match(left, /ml-auto/);
  const middle = header(await render({ header: "center" }));
  assert.match(middle, /flex-col items-center gap-3 text-center/);
  assert.match(middle, /<nav aria-label="Pages" class="[^"]*justify-center/);
  assert.doesNotMatch(middle, /ml-auto/);
  // The site's name is lettered like its headings.
  assert.match(middle, /<span class="\[font-family:var\(--site-heading-font\)\][^"]*">Ann Co<\/span>/);
  // The page's outer element carries the new variables, at the first look when none are set.
  const html = await render({});
  for (const variable of ["--site-radius:1.4rem", "--site-button-radius:1.05rem", "--site-space:1", "--site-heading-weight:700"]) {
    assert.ok(html.includes(variable), variable);
  }
});

// Piece 2c: the phone bar along the bottom of phones (settings.call_bar).
test("the phone bar shows Call and Get a quote only where they lead somewhere", async () => {
  const { default: CallBar } = await app.load("/src/site/CallBar.jsx");
  const FORM = "https://capleki.com/request/abc123";
  const bar = (settings, { request_url = FORM, editing = false } = {}) =>
    app.render(
      h(SiteContext.Provider, { value: { site: { ...FULL_SITE, request_url, settings: { ...FULL_SITE.settings, call_bar: true, ...settings } }, editing } }, h(CallBar)),
    );
  // Off, or left out as on a site made before it existed: nothing at all.
  assert.equal(await bar({ call_bar: false }), "");
  assert.equal(await bar({ call_bar: undefined }), "");
  // No phone and no request link: no bar.
  assert.equal(await bar({ phone: "" }, { request_url: null }), "");
  assert.equal(await bar({ show_phone: false }, { request_url: null }), "");
  assert.equal(await bar({}, { request_url: "javascript:alert(1)" }).then((html) => html.includes("javascript")), false);

  // Both: Call dials the number; the quote button opens the request form with the header button's words.
  const both = await bar({});
  assert.match(both, /<a href="tel:5552013344"[^>]*><span class="truncate">Call<\/span><\/a>/);
  assert.match(both, /<a href="https:\/\/capleki\.com\/request\/abc123\?from=website" target="_blank" rel="noopener noreferrer"[^>]*><span class="truncate">Get a quote<\/span><\/a>/);
  // Fixed to the bottom of phones only, above the iPhone's home bar, with room left under the footer.
  assert.match(both, /data-call-bar="" class="[^"]*sm:hidden fixed inset-x-0 bottom-0/);
  assert.match(both, /padding-bottom:calc\(0\.75rem \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(both, /<div aria-hidden="true" class="h-\[calc\(4\.5rem\+env\(safe-area-inset-bottom\)\)\] sm:hidden"><\/div>/);
  // Buttons are big enough for thumbs and follow the site's corners.
  assert.match(both, /h-12 min-w-0[^"]*rounded-\[var\(--site-button-radius,1\.05rem\)\]/);
  // Long words on the quote button stay on one line, so the bar never grows past the room left
  // for it under the footer (the header button's words may be up to 40 letters).
  const long = await bar({ cta: "request", cta_label: "Request a free estimate for your project" });
  assert.match(long, /class="inline-flex h-12 min-w-0 flex-1[^"]*"[^>]*><span class="truncate">Request a free estimate for your project<\/span>/);
  assert.doesNotMatch(long, /min-h-12/);

  // No request link (the request form is off): Call alone.
  const callOnly = await bar({}, { request_url: null });
  assert.match(words(callOnly), /^Call$/);
  assert.doesNotMatch(callOnly, /request/);
  // No phone, or the phone hidden: the quote button alone.
  for (const settings of [{ phone: "" }, { show_phone: false }]) {
    const quoteOnly = await bar(settings);
    assert.doesNotMatch(quoteOnly, /tel:/);
    assert.match(words(quoteOnly), /^Get a quote$/);
  }
  // The header button's own words only when it also asks for a quote.
  assert.match(words(await bar({ cta: "request", cta_label: "Free estimate" })), /Free estimate/);
  assert.match(words(await bar({ cta: "call", cta_label: "Call us" })), /^Call Get a quote$/);
  assert.match(words(await bar({ cta: "none", cta_label: "" })), /Get a quote/);

  // In the editor it sits at the end of the page, not fixed over the blocks, and leaves no room under it.
  const editing = await bar({}, { editing: true });
  assert.doesNotMatch(editing, /fixed|aria-hidden/);
  assert.match(editing, /data-call-bar="" class="[^"]*sm:hidden"/);
  assert.match(editing, />Call<\/span><\/a>/);
});

test("every live page has the phone bar after its footer when the site turns it on", async () => {
  const page = { slug: "", title: "Home", data: { content: [] } };
  const render = (settings) =>
    app.render(h(SiteView, { site: { ...FULL_SITE, request_url: "https://capleki.com/request/abc123", settings: { ...FULL_SITE.settings, ...settings } }, page }), { path: "/site/ann-co" });
  assert.doesNotMatch(await render({}), /data-call-bar/);
  const on = await render({ call_bar: true });
  assert.match(on, /<\/footer><div aria-hidden="true"[^>]*><\/div><div data-call-bar=""/);
});

// --- Piece 3b: Opening hours and Towns you serve, read from Settings, Business details ----

const NO_BUSINESS = { ...FULL_SITE, business: undefined };
const onPage = (content, site = FULL_SITE) =>
  app.render(h(SiteView, { site: { ...site, url: "https://capleki.com/site/ann-co" }, page: { slug: "", title: "Home", data: { content } } }), { path: "/site/ann-co" });
const one = (type, props) => ({ type, props: { id: `${type}-1`, ...props } });

// Draws at a set moment. Only Date is faked, so the renderer's own timers carry on.
async function drawAt(iso, name, props, context) {
  mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
  try {
    return await draw(name, props, context);
  } finally {
    mock.timers.reset();
  }
}

test("Opening hours: the week from Business details, open now on the business's clock, and emergency calls", async () => {
  const live = { site: FULL_SITE, editing: false };
  // Monday 9:00 AM in Omaha (15:00 UTC in December).
  const open = await drawAt("2026-12-14T15:00:00Z", "Hours", FULL.Hours, live);
  const shown = words(open);
  assert.match(shown, /^Opening hours Open now Monday to Friday 8:00 AM to 5:00 PM Saturday 9:00 AM to 12:00 PM Sunday Closed/);
  assert.match(shown, /Emergency calls: 555-201-3344 After hours, leave a message\.$/);
  assert.match(open, /<a href="tel:5552013344"[^>]*>555-201-3344<\/a>/);
  // The typed words of "Type them here" are not shown while it reads the business's hours.
  assert.doesNotMatch(shown, /Call to book/);
  // Monday 5:30 PM there: closed, and when it opens next.
  assert.match(words(await drawAt("2026-12-14T23:30:00Z", "Hours", FULL.Hours, live)), /Closed now\. Opens Tue at 8:00 AM/);
  // Saturday 1:00 PM: Sunday is closed, so Monday.
  assert.match(words(await drawAt("2026-12-19T19:00:00Z", "Hours", FULL.Hours, live)), /Closed now\. Opens Mon at 8:00 AM/);
  // Monday 7:00 AM: later today.
  assert.match(words(await drawAt("2026-12-14T13:00:00Z", "Hours", FULL.Hours, live)), /Closed now\. Opens today at 8:00 AM/);
  // Turned off: no badge. No emergency calls, or no phone: no emergency line.
  assert.doesNotMatch(words(await draw("Hours", { ...FULL.Hours, show_open_now: "no" }, live)), /Open now|Closed now/);
  const calm = { ...FULL_SITE, business: { ...FULL_SITE.business, emergency_calls: false } };
  assert.doesNotMatch(words(await draw("Hours", FULL.Hours, { site: calm, editing: false })), /Emergency/);
  const noPhone = { ...FULL_SITE, settings: { ...FULL_SITE.settings, phone: "" } };
  assert.doesNotMatch(words(await draw("Hours", FULL.Hours, { site: noPhone, editing: false })), /Emergency/);
  // A visitor on another clock is told whose clock the times are on. One on the same clock is not.
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const away = own === "Asia/Tokyo" ? "Europe/London" : "Asia/Tokyo";
  const other = { ...FULL_SITE, business: { ...FULL_SITE.business, timezone: away } };
  assert.match(words(await draw("Hours", FULL.Hours, { site: other, editing: false })), /Times are [A-Z][\w ]+ Time\./);
  const same = { ...FULL_SITE, business: { ...FULL_SITE.business, timezone: own } };
  assert.doesNotMatch(words(await draw("Hours", FULL.Hours, { site: same, editing: false })), /Times are/);
  // An unknown time zone: the hours still show, with no badge and nothing made up.
  const odd = { ...FULL_SITE, business: { ...FULL_SITE.business, timezone: "Not/AZone" } };
  const oddHtml = words(await draw("Hours", FULL.Hours, { site: odd, editing: false }));
  assert.match(oddHtml, /Monday to Friday/);
  assert.doesNotMatch(oddHtml, /Open now|Closed now|Times are/);
});

test("Opening hours: typed hours, and no hours set", async () => {
  const typed = { ...FULL.Hours, source: "custom", custom: "Weekdays 7 to 4\nWeekends by appointment" };
  const html = await draw("Hours", typed, { site: FULL_SITE, editing: false });
  assert.match(html, /Weekdays 7 to 4\nWeekends by appointment/);
  // Typed hours have no badge and no emergency line: those come from Business details.
  assert.doesNotMatch(words(html), /Open now|Closed now|Emergency calls|Monday/);
  assert.match(words(html), /After hours, leave a message\./);

  // No hours in Business details: nothing on the live site, a pointer to Settings in the editor.
  const bare = { title: "Opening hours", source: "business", show_open_now: "yes" };
  assert.equal(await draw("Hours", bare, { site: NO_BUSINESS, editing: false }), "");
  assert.equal(await draw("Hours", bare, { site: { ...FULL_SITE, business: { ...FULL_SITE.business, hours: null, emergency_calls: false } }, editing: false }), "");
  const hint = await draw("Hours", bare, { site: NO_BUSINESS, editing: true });
  assert.match(words(hint), /Add your hours in Settings, Business details\. Open Business details/);
  assert.match(hint, /<a href="\/settings#business-details" target="_blank" rel="noopener noreferrer"/);
  assert.match(words(await draw("Hours", { source: "custom", custom: "" }, { site: FULL_SITE, editing: true })), /Type your hours in the panel on the right\./);
  // Broken hours are never shown as hours.
  const broken = { ...FULL_SITE, business: { ...FULL_SITE.business, emergency_calls: false, hours: { mon: [{ open: "9", close: "5" }], tue: "x" } } };
  assert.equal(await draw("Hours", { source: "business" }, { site: broken, editing: false }), "");
});

test("Towns you serve: towns from Business details or typed, with plain map links when asked", async () => {
  const live = { site: FULL_SITE, editing: false };
  const html = await draw("ServiceArea", FULL.ServiceArea, live);
  assert.match(words(html), /^Towns we serve And places nearby\. Bellevue Papillion$/);
  // Typed towns are not shown while it reads Business details.
  assert.doesNotMatch(html, /Ralston/);
  // Each town is a plain link to a map search, with the state. No map is put on the page.
  assert.match(html, /<a href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Bellevue%2C%20NE" target="_blank" rel="noopener noreferrer nofollow ugc" title="See on a map" aria-label="Bellevue: see on a map"/);
  assert.doesNotMatch(html, /<iframe|<script/);
  // Tall enough to tap.
  assert.match(html, /min-h-11/);
  // No map links unless asked, and none in the editor, where links go nowhere.
  assert.doesNotMatch(await draw("ServiceArea", { ...FULL.ServiceArea, maps_link: "no" }, live), /<a /);
  assert.doesNotMatch(await draw("ServiceArea", FULL.ServiceArea, { site: FULL_SITE, editing: true }), /<a /);
  // Typed here: those towns, blanks left out, and the map link still adds the business's state.
  const typed = await draw("ServiceArea", { ...FULL.ServiceArea, source: "custom", towns: [{ name: " Ralston " }, { name: "" }, {}, null] }, live);
  assert.match(words(typed), /Ralston$/);
  assert.match(typed, /query=Ralston%2C%20NE"/);
  // Only the state is sent for typed towns; with none saved the search is the town alone.
  const stateOnly = await draw("ServiceArea", { ...FULL.ServiceArea, source: "custom" }, { site: { ...NO_BUSINESS, business: { region: "NE" } }, editing: false });
  assert.match(stateOnly, /query=Ralston%2C%20NE"/);
  assert.match(await draw("ServiceArea", { ...FULL.ServiceArea, source: "custom" }, { site: NO_BUSINESS, editing: false }), /query=Ralston"/);
  // The links are underlined: a phone shows no hover text to say they are links.
  assert.match(html, /<a [^>]*class="[^"]*\bunderline\b[^"]*"/);
  // Nothing to show: nothing on the live site, a pointer in the editor.
  assert.equal(await draw("ServiceArea", { source: "business" }, { site: NO_BUSINESS, editing: false }), "");
  assert.equal(await draw("ServiceArea", { source: "custom", towns: [] }, live), "");
  const hint = await draw("ServiceArea", { source: "business" }, { site: NO_BUSINESS, editing: true });
  assert.match(words(hint), /Add the towns you work in under Settings, Business details\. Open Business details/);
  assert.match(hint, /href="\/settings#business-details"/);
});

test("the Contact block leaves out hours and towns that another block on the page shows", async () => {
  const contact = one("Contact", FULL.Contact);
  // Alone, as on every page made before these blocks: both lines show.
  const alone = words(await onPage([contact]));
  assert.match(alone, /Hours Mon to Fri, 8 to 5/);
  assert.match(alone, /Where we work Austin and nearby/);
  // With Opening hours and Towns you serve on the page (one inside columns): each shows once.
  const columns = one("Columns", { count: 2, first: [one("ServiceArea", FULL.ServiceArea)], second: [] });
  const both = words(await onPage([one("Hours", FULL.Hours), contact, columns]));
  assert.doesNotMatch(both, /Mon to Fri, 8 to 5|Austin and nearby/);
  assert.match(both, /Monday to Friday 8:00 AM to 5:00 PM/);
  assert.match(both, /Bellevue/);
  // The editor's notes are not on the live site.
  assert.doesNotMatch(both, /show in your/);
  // And no empty box is left where they would be.
  const liveContact = await app.render(h(SiteContext.Provider, { value: { site: FULL_SITE, editing: false, covers: { hours: true, area: true } } }, h(blocks.Contact, FULL.Contact)));
  assert.doesNotMatch(liveContact, /<div[^>]*>\s*<\/div>/);
  // A block with nothing to show leaves the Contact block's words alone.
  const empty = words(await onPage([one("Hours", { source: "business" }), one("ServiceArea", { source: "business" }), contact], NO_BUSINESS));
  assert.match(empty, /Hours Mon to Fri, 8 to 5/);
  assert.match(empty, /Where we work Austin and nearby/);
  // In the editor the Contact block says where its lines went.
  const editing = words(await app.render(h(SiteContext.Provider, { value: { site: FULL_SITE, editing: true, covers: { hours: true, area: true } } }, h(blocks.Contact, FULL.Contact))));
  assert.match(editing, /Hours show in your Opening hours block\. Towns show in your Towns you serve block\./);
  assert.doesNotMatch(editing, /Mon to Fri, 8 to 5/);
});

test("the editor offers both blocks under Your business, with where each reads from", async () => {
  const { buildConfig } = await app.load("/src/site/puckConfig.jsx");
  const { SourceField } = await app.load("/src/site/sourceField.jsx");
  const config = buildConfig({ pages: [{ slug: "", title: "Home" }], current: "" });
  assert.deepEqual(config.categories.business, { title: "Your business", components: ["Hours", "ServiceArea", "Team", "Credentials"] });
  const { Hours, ServiceArea } = config.components;
  assert.equal(Hours.label, "Opening hours");
  assert.equal(ServiceArea.label, "Towns you serve");
  // New blocks read Business details, and promise nothing that is not there.
  assert.deepEqual(Hours.defaultProps, { title: "Opening hours", source: "business", custom: "", show_open_now: "yes", emergency_note: "" });
  assert.deepEqual(ServiceArea.defaultProps, { title: "Towns we serve", intro: "", source: "business", towns: [], maps_link: "no" });
  // Only the settings that fit where the block reads from.
  const shown = (block, source) => Object.keys(block.resolveFields({ props: { source } }, { fields: block.fields }));
  assert.deepEqual(shown(Hours, "business"), ["title", "source", "show_open_now", "emergency_note"]);
  assert.deepEqual(shown(Hours, "custom"), ["title", "source", "custom", "emergency_note"]);
  assert.deepEqual(shown(Hours, undefined), shown(Hours, "business"));
  assert.ok(!shown(ServiceArea, "business").includes("towns") && shown(ServiceArea, "custom").includes("towns"));

  // The choice, its help, and the way to Business details.
  const field = await app.render(h(SourceField, { field: ServiceArea.fields.source, name: "source", id: "source", value: undefined, onChange() {} }));
  assert.match(words(field), /Where towns come from My business details Type them here Only town names show\. Never a customer's address\. Changes in Business details show on your live site right away\. Open Business details/);
  // A block saved before it had this setting reads Business details.
  assert.match(field, /<input type="radio"[^>]* name="source" checked="" value="business"\/>/);
  assert.match(field, /href="\/settings#business-details" target="_blank"/);
  // The choices and the link are 44px tall on a phone.
  assert.equal([...field.matchAll(/<label class="[^"]*max-md:min-h-11[^"]*"><input type="radio"/g)].length, 2);
  assert.match(field, /<a [^>]*class="[^"]*inline-flex[^"]*max-md:min-h-11[^"]*">Open Business details<\/a>/);
  const hoursField = words(await app.render(h(SourceField, { field: Hours.fields.source, name: "source", value: "custom", onChange() {} })));
  assert.match(hoursField, /^Where hours come from My business details Type them here Changes in Business details show on your live site right away\./);
});

test("the editor hands the blocks the business details and what the page covers", () => {
  const editor = code("src/pages/WebsitePage.jsx");
  assert.match(editor, /business: data\.site\.business \|\| null/);
  assert.match(editor, /business: extras\?\.business \|\| null/);
  assert.match(editor, /covers: pageCovers\(JSON\.parse\(businessKey\), shown\)/);
  // Kept up to date as the owner adds, changes or removes blocks, and when a page loads.
  assert.equal(editor.match(/noteBusinessBlocks\(data\)/g)?.length, 2);
});

test("coming back to the editor loads Business details again, once", async () => {
  const editor = code("src/pages/WebsitePage.jsx");
  assert.match(editor, /useEffect\(\(\) => watchReturn\(reloadExtras\), \[reloadExtras\]\)/);
  // The same answer keeps the same object, so the editor is not drawn again for nothing.
  assert.match(editor, /JSON\.stringify\(current\) === JSON\.stringify\(next\) \? current : next/);

  const { watchReturn } = await app.load("/src/utils/online.js");
  const target = () => {
    const heard = {};
    return {
      heard,
      visibilityState: "visible",
      addEventListener: (name, fn) => (heard[name] = fn),
      removeEventListener: (name) => delete heard[name],
    };
  };
  const doc = target();
  const win = target();
  let clock = 0;
  let calls = 0;
  const stop = watchReturn(() => calls++, { doc, win, now: () => clock });
  // Hidden: nothing. Shown again: loads. Focus at the same moment: not twice.
  doc.visibilityState = "hidden";
  doc.heard.visibilitychange();
  assert.equal(calls, 0);
  doc.visibilityState = "visible";
  doc.heard.visibilitychange();
  win.heard.focus();
  assert.equal(calls, 1);
  clock = 5000;
  win.heard.focus();
  assert.equal(calls, 2);
  stop();
  assert.deepEqual(Object.keys(doc.heard), []);
  assert.deepEqual(Object.keys(win.heard), []);
});

// --- Piece 3c: Before and after, Your team, License and insurance ----------------------

test("Before and after: a slider over the two photos that works with keys and screen readers", async () => {
  const live = { site: FULL_SITE, editing: false };
  const html = await draw("BeforeAfter", FULL.BeforeAfter, live);
  // "Before" and "After" are marked on the photos (screen readers hear the photos' own names).
  assert.match(words(html), /^Before and after Before After Moss cleared off a roof$/);
  assert.match(html, /<span aria-hidden="true"[^>]*>Before<\/span>/);
  // A range input, named for what it does, over both photos.
  assert.match(html, /<input type="range" min="0" max="100"[^>]* aria-label="Drag to compare before and after" aria-valuetext="50% before"[^>]*value="50"/);
  assert.match(html, new RegExp(`<img src="/api/public/site-images/${PHOTO}" alt="Before: Moss cleared off a roof"`));
  assert.match(html, new RegExp(`<img src="/api/public/site-images/${OTHER_PHOTO}" alt="After: Moss cleared off a roof"`));
  // The before photo is cut off at the handle, which starts half way.
  assert.match(html, /clip-path:inset\(0 50% 0 0\)/);
  // The input is clear, so keyboard focus shows as an outline round the box.
  assert.match(html, /class="[^"]*has-\[input:focus-visible\]:outline-4[^"]*has-\[input:focus-visible\]:outline-\(--site-color\)[^"]*"/);
  assert.match(html, /left:50%/);
  // Two pairs share the width, with the smaller copies.
  const two = await draw("BeforeAfter", { items: [FULL.BeforeAfter.items[0], { before: OTHER_PHOTO, after: PHOTO }] }, live);
  assert.equal(two.match(/type="range"/g).length, 2);
  assert.match(two, /md:grid-cols-2/);
  assert.match(two, /\?size=thumb/);
  // A pair is shown only with both photos, and only photos the site still has.
  const half = { items: [{ before: PHOTO, after: "" }, { before: PHOTO, after: "9".repeat(32) }, null, "odd"] };
  assert.equal(await draw("BeforeAfter", half, live), "");
  assert.equal(await draw("BeforeAfter", FULL.BeforeAfter, { site: BARE_SITE, editing: false }), "");
  // In the editor: what to do.
  assert.match(words(await draw("BeforeAfter", half, { site: FULL_SITE, editing: true })), /Pick a before photo and an after photo in the panel on the right\./);
});

test("Your team: only the people typed in, with what the owner wrote for each", async () => {
  const live = { site: FULL_SITE, editing: false };
  const html = await draw("Team", { ...FULL.Team, items: [...FULL.Team.items, { name: "Jo" }, { name: "  ", role: "No name" }, null] }, live);
  assert.match(words(html), /^Meet the team Sam Lead roofer Ten years on roofs\. Jo$/);
  assert.match(html, new RegExp(`<img src="/api/public/site-images/${OTHER_PHOTO}\\?size=thumb" alt="Sam"`));
  // Someone with no photo has none, and no empty box.
  assert.equal(html.match(/<img /g).length, 1);
  assert.doesNotMatch(html, EMPTY_TAG);
  // No one typed in: nothing on the live site, a pointer in the editor. Nothing comes from the crew list.
  assert.equal(await draw("Team", { title: "Meet the team", items: [] }, live), "");
  assert.match(words(await draw("Team", { title: "Meet the team" }, { site: FULL_SITE, editing: true })), /Add the people on your team in the panel on the right\./);
  assert.doesNotMatch(code("src/site/blocks.jsx"), /employees/);
});

test("License and insurance: what the owner typed, and nothing at all when empty", async () => {
  const live = { site: FULL_SITE, editing: false };
  const html = await draw("Credentials", FULL.Credentials, live);
  assert.match(words(html), /^License and insurance License NE 12345 Insured$/);
  assert.doesNotMatch(html, EMPTY_TAG);
  // Empty: the live site leaves the whole block out, heading and all.
  for (const items of [[], undefined, [{ label: "", text: " " }, {}, null]]) {
    assert.equal(await draw("Credentials", { title: "License and insurance", items }, live), "");
  }
  // The editor asks for the license number, and never fills one in.
  const hint = words(await draw("Credentials", { title: "License and insurance", items: [] }, { site: FULL_SITE, editing: true }));
  assert.match(hint, /^License and insurance Add your license number in the panel on the right\. Only add what is true\.$/);
  // An empty block on a live page leaves nothing; a filled one shows.
  const page = (items) => app.render(h(SiteView, { site: FULL_SITE, page: { slug: "", title: "Home", data: { content: [{ type: "Credentials", props: { id: "c", title: "License and insurance", items } }] } } }), { path: "/site/ann-co" });
  assert.doesNotMatch(words(await page([])), /License and insurance/);
  assert.match(words(await page(FULL.Credentials.items)), /License and insurance License NE 12345/);
});

test("the editor offers the three blocks, with their help and their limits", async () => {
  const { buildConfig } = await app.load("/src/site/puckConfig.jsx");
  const config = buildConfig({ pages: [{ slug: "", title: "Home" }], current: "" });
  assert.deepEqual(config.categories.photos.components, ["Image", "PhotoText", "Gallery", "BeforeAfter"]);
  assert.deepEqual(config.categories.business.components, ["Hours", "ServiceArea", "Team", "Credentials"]);
  const { BeforeAfter, Team, Credentials } = config.components;
  assert.deepEqual([BeforeAfter.label, Team.label, Credentials.label], ["Before and after", "Your team", "License and insurance"]);
  // New blocks start empty: no made-up people, photos or licenses.
  assert.deepEqual(BeforeAfter.defaultProps, { title: "Before and after", items: [] });
  assert.deepEqual(Team.defaultProps, { title: "Meet the team", items: [] });
  assert.deepEqual(Credentials.defaultProps, { title: "License and insurance", items: [] });
  // Each stops at the format's limit.
  assert.deepEqual([BeforeAfter.fields.items.max, Team.fields.items.max, Credentials.fields.items.max], [6, 12, 8]);
  assert.deepEqual(BeforeAfter.fields.items.notes, ["Pick a before photo and an after photo from the same job. Ask your customer before you post photos of their home."]);
  assert.deepEqual(Team.fields.items.notes, ["Only people you add here show. You choose what each one says."]);
  assert.deepEqual(Credentials.fields.items.notes, ["Only add what is true. You may be asked to show proof."]);
  assert.deepEqual(Credentials.fields.items.itemFields[0].suggestions, ["License", "Insured", "Bonded", "Warranty"]);
  assert.equal(Team.fields.items.team, true);
  assert.ok(!BeforeAfter.fields.items.team && !Credentials.fields.items.team);
});

test("the editor's list boxes: help, a box per setting, photo pickers, and the limit", async () => {
  const { buildConfig } = await app.load("/src/site/puckConfig.jsx");
  const { ListField } = await app.load("/src/site/listField.jsx");
  const { PhotosContext } = await app.load("/src/site/SiteContext.js");
  const { components } = buildConfig({ pages: [{ slug: "", title: "Home" }], current: "" });
  const photos = { images: [{ id: PHOTO, width: 800, height: 600 }], choose: async () => null };
  const box = (type, value, readOnly = false) =>
    app.render(h(PhotosContext.Provider, { value: photos }, h(ListField, { field: components[type].fields.items, name: "items", id: "items", value, onChange() {}, readOnly })));

  const pairs = await box("BeforeAfter", [{ before: PHOTO, after: "", caption: "Roof" }]);
  assert.match(words(pairs), /^Before and after photos Pick a before photo and an after photo from the same job\. Ask your customer before you post photos of their home\. Pair 1 Before photo Change photo Remove After photo None Pick a photo A few words about the job \(optional\) ↑ ↓ Remove Add a pair$/);
  assert.match(pairs, /aria-label="Change photo: before photo, pair 1"/);
  assert.match(pairs, /aria-label="Pick a photo: after photo, pair 1"/);
  assert.match(pairs, /aria-label="Remove pair 1"/);
  // Buttons and boxes are tall enough for a finger on a phone, with 16px words.
  assert.match(pairs, /max-md:h-11/);
  assert.match(pairs, /<input type="text"[^>]* class="[^"]*text-base[^"]* md:text-sm/);
  // Full: no more can be added, and it says why.
  const six = await box("BeforeAfter", Array.from({ length: 6 }, () => ({ before: PHOTO, after: PHOTO })));
  assert.match(six, /<button type="button"[^>]*disabled=""[^>]*>Add a pair<\/button>/);
  assert.match(words(six), /This block holds up to 6\./);

  const team = await box("Team", []);
  assert.match(words(team), /^People Only people you add here show\. You choose what each one says\. Add a person Add from my team$/);
  const lines = await box("Credentials", [{ label: "License", text: "" }]);
  assert.match(lines, /<datalist id="[^"]+"><option value="License"><\/option><option value="Insured"><\/option><option value="Bonded"><\/option><option value="Warranty"><\/option><\/datalist>/);
  assert.match(lines, /list="[^"]+"/);
  // Someone who may only look changes nothing.
  const looking = await box("Team", [{ name: "Sam" }], true);
  assert.doesNotMatch(looking.replace(/<button[^>]*disabled=""[^>]*>/g, ""), /<button/);
});

test("Add from my team: first names only unless asked, only the people ticked, never past the limit", async () => {
  const { teamPeople, teamName, teamUnnamed, teamOnList, fromTeam } = await app.load("/src/site/teamPicks.js");
  // The shape GET /api/employees really sends: "name" is the login username when no name is
  // typed, so it must never be read.
  const crew = [
    { id: 1, username: "sjones", name: "Sam Jones", first_name: "Sam", last_name: "Jones", is_active: true },
    { id: 2, username: "jo", name: "Jo", first_name: "Jo", last_name: null, is_active: true },
    { id: 3, username: "gperson", name: "Gone Person", first_name: "Gone", last_name: "Person", is_active: false },
    { id: 4, username: "waiting", name: "Wait Ing", first_name: "Wait", last_name: "Ing", is_active: true, pending: true },
    { id: 5, username: "jsmith42", name: "jsmith42", first_name: null, last_name: null, is_active: true },
    { id: 6, username: "smithy", name: "Smith", first_name: null, last_name: "Smith", is_active: true },
    { id: 7, username: "blank", name: "blank", first_name: "  ", last_name: "", is_active: true },
  ];
  const people = teamPeople(crew);
  assert.deepEqual(people, [{ id: 1, first: "Sam", last: "Jones" }, { id: 2, first: "Jo", last: "" }]);
  // A login name, or a last name alone, is never offered as a first name.
  assert.doesNotMatch(JSON.stringify(people), /jsmith42|Smith/);
  assert.equal(teamUnnamed(crew), 3);
  assert.equal(teamUnnamed(null), 0);
  assert.deepEqual(teamPeople(null), []);
  assert.equal(teamName(people[0], false), "Sam");
  assert.equal(teamName(people[0], true), "Sam Jones");
  assert.equal(teamName(people[1], true), "Jo");
  // Nobody is added unless ticked. Each comes with a name only: the owner types the rest.
  assert.deepEqual(fromTeam(people, [], false, 12), []);
  assert.deepEqual(fromTeam(people, [2], false, 12), [{ name: "Jo", role: "", photo: "", text: "" }]);
  assert.deepEqual(fromTeam(people, [1, 2], true, 12).map((item) => item.name), ["Sam Jones", "Jo"]);
  // Never more than the block has room for.
  assert.equal(fromTeam(people, [1, 2], false, 1).length, 1);
  assert.equal(fromTeam(people, [1, 2], false, 0).length, 0);
  // Someone already in the block is never added again.
  assert.equal(teamOnList(people[0], [{ name: "sam" }]), true);
  assert.equal(teamOnList(people[0], [{ name: "Sam Jones" }]), true);
  assert.equal(teamOnList(people[0], [{ name: "Sammy" }, null]), false);
  assert.deepEqual(fromTeam(people, [1, 2], false, 12, [{ name: "Sam" }]).map((item) => item.name), ["Jo"]);
  // It asks the server for the crew list only when the owner opens it.
  const source = code("src/site/listField.jsx");
  assert.match(source, /api\("\/api\/employees"\)/);
  assert.match(source, /Add last names too/);
  // People already on the list cannot be ticked, and people with no first name are explained.
  assert.match(source, /disabled=\{there\}/);
  assert.match(source, /no first name\. Add one under Employees to add them here\./);
  assert.match(source, /fromTeam\(people, ticked, withLast, room, items\)/);
  // After "Move ... earlier" or "later", focus follows the item to its new place.
  assert.match(source, /data-move="-1"/);
  assert.match(source, /data-move="1"/);
  assert.match(source, /target\?\.focus\(\)/);
});
