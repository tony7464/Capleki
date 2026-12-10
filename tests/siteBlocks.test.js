// Run with: npm test. Every block a business's website can have, drawn as the real site and
// the editor draw it: with nothing filled in, and with everything filled in.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import { startVite, words } from "./ssr.js";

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
  Services: { title: "Services", intro: "What we do.", source: "custom", items: [{ name: "Gutter repair", description: "Seams and leaks." }], columns: 2 },
  Features: { title: "Why us", items: [{ title: "On time", text: "We show up when we say." }] },
  Reviews: { title: "What people say", items: [{ quote: "Great job.", name: "Sam", place: "Austin" }] },
  Faq: { title: "Questions", items: [{ question: "Free quotes?", answer: "Yes." }] },
  RequestQuote: { title: "Ready to start?", text: "Tell us about the job.", buttonLabel: "Request a quote" },
  Contact: { title: "Get in touch", text: "We answer fast.", hours: "Mon to Fri, 8 to 5", area: "Austin and nearby" },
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
  Services: "Gutter repair",
  Features: "We show up when we say.",
  Reviews: "Great job.",
  Faq: "Free quotes?",
  RequestQuote: "Tell us about the job.",
  Contact: "Mon to Fri, 8 to 5",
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

test("the test covers the 16 blocks a site may have", () => {
  assert.equal(NAMES.length, 16);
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
