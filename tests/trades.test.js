// Run with: npm test. Piece 4 (guided start): the starter words for each trade, and the
// site starterPages builds from the owner's answers. Nothing on a new site may be made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsOf, SCHEMA_VERSION } from "../src/site/blockSchema.js";
import { andList, photoPlan, starterDescription, starterPages } from "../src/site/siteUtils.js";
import { PRESETS } from "../src/site/styles.js";
import { isExampleService, TRADE_COPY, tradeCopy, tradeName } from "../src/site/trades.js";
import { TRADES } from "../src/utils/businessProfile.js";

// Words a business has to prove, or that only some businesses could say. Matched as whole
// words, with an s, d or ed on the end, so "best" is caught and "bestow" is not.
const BANNED_WORDS = [
  "24/7",
  "24 hours",
  "award",
  "licensed",
  "license",
  "insured",
  "insurance",
  "certified",
  "guarantee",
  "warranty",
  "best",
  "years",
  "free",
  "cheapest",
  "lowest",
  "fastest",
  "same day",
  "same-day",
  "emergency",
  "experienced",
  "expert",
];

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

// The banned word a text holds, or null. "#1" and any digit are banned too: no counts, years or prices.
function bannedIn(text) {
  const value = String(text);
  if (value.includes("#1")) return "#1";
  for (const word of BANNED_WORDS) {
    if (new RegExp(`(^|[^a-z0-9])${escape(word)}(s|d|ed)?(?![a-z0-9])`, "i").test(value)) return word;
  }
  return /\d/.test(value) ? "a digit" : null;
}

// Every string inside a value, however deep. A block's id is not words anyone reads.
function strings(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => (key === "id" ? [] : strings(item)));
  return [];
}

test("the banned-words check matches whole words only", () => {
  assert.equal(bannedIn("The best plumbers"), "best");
  assert.equal(bannedIn("We bestow care"), null);
  assert.equal(bannedIn("Fully licensed and insured"), "licensed");
  assert.equal(bannedIn("Open 24/7"), "24/7");
  assert.equal(bannedIn("Awards won"), "award");
  assert.equal(bannedIn("Guaranteed work"), "guarantee");
  assert.equal(bannedIn("The #1 choice"), "#1");
  assert.equal(bannedIn("Since 1998"), "a digit");
  assert.equal(bannedIn("Free quotes"), "free");
  assert.equal(bannedIn("Carefree"), null);
  assert.equal(bannedIn("Clear quotes"), null);
});

test("every trade has a hero line, three reasons, four to six questions, example services and a look", () => {
  // The same trades the business can pick, and nothing else.
  assert.deepEqual(Object.keys(TRADE_COPY).sort(), TRADES.map(([key]) => key).sort());
  const looks = PRESETS.map((preset) => preset.id);
  for (const [trade, copy] of Object.entries(TRADE_COPY)) {
    assert.ok(copy.hero.trim(), trade);
    assert.equal(copy.reasons.length, 3, trade);
    for (const reason of copy.reasons) assert.ok(reason.title.trim() && reason.text.trim(), trade);
    assert.ok(copy.faq.length >= 4 && copy.faq.length <= 6, trade);
    for (const pair of copy.faq) assert.ok(pair.question.trim() && pair.answer.trim(), trade);
    // "Something else" has no examples: nothing is known about the work.
    if (trade === "other") assert.equal(copy.services.length, 0);
    else assert.ok(copy.services.length >= 3 && copy.services.length <= 6, trade);
    for (const service of copy.services) {
      assert.ok(service.name.trim(), trade);
      assert.ok(isExampleService(service), `${trade}: ${service.name}`);
    }
    assert.ok(looks.includes(copy.look), trade);
  }
});

test("no question is answered Yes or No for the business, since it may not do that work", () => {
  for (const [trade, copy] of Object.entries(TRADE_COPY)) {
    for (const { question, answer } of copy.faq) {
      // "Do I need to be home?" is about the customer, not about what work the business takes.
      if (/^Do I /.test(question)) continue;
      assert.ok(!/^(yes|no)\b/i.test(answer), `${trade}: ${question} ${answer}`);
    }
  }
});

test("no starter words state years, counts, awards, licensing, insurance, guarantees, prices or response times", () => {
  for (const [trade, copy] of Object.entries(TRADE_COPY)) {
    for (const text of strings(copy)) assert.equal(bannedIn(text), null, `${trade}: ${text}`);
    // No em dashes in words owners and visitors read.
    for (const text of strings(copy)) assert.ok(!text.includes("—"), `${trade}: ${text}`);
  }
});

test("an unknown trade or none gets the general words, and its name is left out of headings", () => {
  assert.equal(tradeCopy("nope"), TRADE_COPY.other);
  assert.equal(tradeCopy(""), TRADE_COPY.other);
  assert.equal(tradeCopy(undefined), TRADE_COPY.other);
  assert.equal(tradeCopy("__proto__"), TRADE_COPY.other);
  assert.equal(tradeName("hvac"), "Heating and cooling");
  assert.equal(tradeName("other"), "");
  assert.equal(tradeName(""), "");
  assert.equal(isExampleService({ name: "Leak repair", description: "Dripping taps, leaking pipes and running toilets." }), true);
  assert.equal(isExampleService({ name: "Leak repair", description: "Our own words." }), false);
  assert.equal(isExampleService(null), false);
});

const PHOTO_A = "0123456789abcdef0123456789abcdef";
const PHOTO_B = "fedcba9876543210fedcba9876543210";
const PHOTO_C = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const FULL_START = {
  business: {
    name: "Ann Co",
    phone: "(402) 555-0101",
    email: "ann@example.com",
    trade: "plumbing",
    hours: { mon: [{ open: "08:00", close: "17:00" }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] },
    towns: ["Omaha"],
    city: "Omaha",
    region: "NE",
    emergency_calls: true,
    license_text: "Plumbing license P-1234",
  },
  services: [{ name: "Drain cleaning", description: "" }],
  service_types: ["Drains"],
  suggested_towns: ["Bellevue"],
  job_photos: [],
};
const FULL_ANSWERS = {
  trade: "plumbing",
  towns: ["Omaha", "Bellevue"],
  emergency: true,
  line: "Family run. We clean up before we leave.",
  photos: [
    { id: 1, job_id: 10, kind: "before", image: PHOTO_A },
    { id: 2, job_id: 10, kind: "after", image: PHOTO_B },
    { id: 3, job_id: 11, kind: "progress", image: PHOTO_C },
  ],
  look: "classic",
};

// Every block's settings are in the page format, as the server checks them.
function checkFormat(pages) {
  const walk = (blocks) => {
    for (const block of blocks) {
      const settings = settingsOf(block.type);
      assert.ok(Object.keys(settings).length, `${block.type} is a block`);
      for (const [name, value] of Object.entries(block.props)) {
        if (name === "id") continue;
        assert.ok(Object.hasOwn(settings, name), `${block.type}.${name}`);
        const kind = settings[name].kind;
        if (kind === "choice") assert.ok(settings[name].values.includes(value), `${block.type}.${name}`);
        if (kind === "list" || kind === "images") assert.ok(Array.isArray(value), `${block.type}.${name}`);
        if (settings[name].max) assert.ok(value.length <= settings[name].max, `${block.type}.${name}`);
        if (kind === "image") assert.ok(value === "" || /^[0-9a-f]{32}$/.test(value), `${block.type}.${name}`);
        if (kind === "text") assert.equal(typeof value, "string", `${block.type}.${name}`);
      }
    }
  };
  for (const page of pages) {
    assert.equal(page.data.schema_version, SCHEMA_VERSION);
    assert.deepEqual(page.data.root, { props: {} });
    walk(page.data.content);
  }
}

const types = (page) => page.data.content.map((block) => block.type);
const find = (page, type) => page.data.content.find((block) => block.type === type);

test("starterPages with full answers and with no answers both pass the page format", () => {
  const full = starterPages(FULL_ANSWERS, FULL_START);
  checkFormat(full);
  const none = starterPages({}, { business: {} });
  checkFormat(none);
  checkFormat(starterPages({}, undefined));
  for (const pages of [full, none]) {
    assert.deepEqual(pages.map((page) => page.title), ["Home", "Services", "About", "Contact"]);
    // Every block has its own id.
    const ids = pages.flatMap((page) => page.data.content.map((block) => block.props.id));
    assert.equal(new Set(ids).size, ids.length);
  }
  // The older call still works: the same build with only the name known.
  checkFormat(starterPages("Ann Co"));
  assert.equal(starterPages("Ann Co")[0].data.content[0].props.title, "Ann Co");
  assert.deepEqual(types(starterPages("Ann Co")[0]), types(starterPages({}, { business: { name: "Ann Co" } })[0]));
});

test("the home page is built from the business's own details", () => {
  const [home, services, about, contact] = starterPages(FULL_ANSWERS, FULL_START);
  assert.deepEqual(types(home), ["Hero", "Services", "Features", "BeforeAfter", "Gallery", "Hours", "ServiceArea", "Credentials", "Faq", "Contact", "RequestQuote"]);
  // Home's Contact leaves its hours and towns lines to the blocks above it.
  assert.deepEqual([find(home, "Contact").props.hours, find(home, "Contact").props.area], ["", ""]);
  const hero = find(home, "Hero").props;
  assert.equal(hero.title, "Plumbing in Omaha");
  assert.equal(hero.text, "Family run. We clean up before we leave.");
  assert.equal(hero.buttonLabel, "Get a quote");
  assert.equal(hero.action, "request");
  // The first after photo.
  assert.equal(hero.image, PHOTO_B);
  // A before and an after of the same job make a pair; the rest go in the gallery.
  assert.deepEqual(find(home, "BeforeAfter").props.items, [{ before: PHOTO_A, after: PHOTO_B, caption: "" }]);
  assert.deepEqual(find(home, "Gallery").props.items, [{ image: PHOTO_C, caption: "" }]);
  // Services from the price book when it has some.
  assert.equal(find(home, "Services").props.source, "pricebook");
  assert.equal(find(services, "Services").props.source, "pricebook");
  assert.deepEqual(find(home, "Hours").props, { ...find(home, "Hours").props, source: "business" });
  assert.equal(find(home, "ServiceArea").props.source, "business");
  assert.deepEqual(find(home, "Credentials").props.items, [{ label: "", text: "Plumbing license P-1234" }]);
  assert.deepEqual(find(home, "Faq").props.items, TRADE_COPY.plumbing.faq);
  assert.equal(find(home, "RequestQuote").props.buttonLabel, "Get a quote");
  // No reviews: those come from real customers.
  for (const page of [home, services, about, contact]) assert.equal(find(page, "Reviews"), undefined);
  assert.equal(find(about, "Heading").props.text, "About Ann Co");
  assert.equal(find(about, "Text").props.html, "<p>Family run. We clean up before we leave.</p>");
  // Contact leaves its hours and towns lines to the blocks below it.
  assert.deepEqual(types(contact), ["Contact", "Hours", "ServiceArea"]);
  assert.equal(find(contact, "Contact").props.hours, "");
  assert.equal(find(contact, "Contact").props.area, "");
});

test("with nothing known, nothing is made up", () => {
  const [home, , about, contact] = starterPages({}, { business: {} });
  assert.deepEqual(types(home), ["Hero", "Services", "Features", "Faq", "Contact", "RequestQuote"]);
  assert.equal(find(home, "Hero").props.title, "Welcome");
  assert.equal(find(home, "Hero").props.text, "");
  assert.equal(find(home, "Hero").props.image, "");
  // With no trade there are no examples: the block is left empty, so the editor asks for
  // services and the live site shows none. A trade's examples are marked in the editor.
  assert.equal(find(home, "Services").props.source, "custom");
  assert.deepEqual(find(home, "Services").props.items, []);
  const items = find(starterPages({ trade: "roofing" }, { business: {} })[0], "Services").props.items;
  assert.ok(items.length && items.every(isExampleService));
  assert.equal(find(about, "Heading").props.text, "About us");
  assert.equal(find(about, "Text").props.html, "");
  assert.deepEqual(types(contact), ["Contact"]);
  assert.equal(find(contact, "Contact").props.hours, "");
  for (const page of starterPages({}, { business: {} })) {
    for (const text of strings(page.data.content)) assert.equal(bannedIn(text), null, text);
  }
  // The words the pages add around the business's own are honest too.
  const full = starterPages(FULL_ANSWERS, FULL_START).flatMap((page) => page.data.content);
  const own = new Set([...strings(FULL_START), ...strings(FULL_ANSWERS), "Plumbing in Omaha", "About Ann Co", `<p>${FULL_ANSWERS.line}</p>`]);
  // The heading of the block that shows the owner's own license line.
  own.add("License and insurance");
  for (const text of strings(full).filter((text) => !own.has(text))) assert.equal(bannedIn(text), null, text);
});

test("services come from the service types when the price book is empty", () => {
  const start = { ...FULL_START, services: [], service_types: ["Drains", " ", "Water heaters"] };
  const block = find(starterPages(FULL_ANSWERS, start)[0], "Services").props;
  assert.equal(block.source, "custom");
  assert.deepEqual(block.items, [
    { name: "Drains", description: "" },
    { name: "Water heaters", description: "" },
  ]);
});

test("the hero names the business when there is no trade or town, and emergency calls alone still get the hours block", () => {
  const start = { business: { name: "Ann Co" } };
  assert.equal(find(starterPages({ trade: "plumbing" }, start)[0], "Hero").props.title, "Ann Co");
  assert.equal(find(starterPages({ trade: "other", towns: ["Omaha"] }, start)[0], "Hero").props.title, "Ann Co");
  assert.equal(find(starterPages({ trade: "roofing", towns: ["Omaha"] }, start)[0], "Hero").props.title, "Roofing in Omaha");
  const home = starterPages({ emergency: true }, start)[0];
  assert.ok(find(home, "Hours"));
  // A town list with blanks and repeats is tidied; no towns, no towns block.
  assert.equal(find(starterPages({ towns: [" ", ""] }, start)[0], "ServiceArea"), undefined);
});

test("photos: the hero is the first after photo, pairs are from one job, and photos not yet copied leave the blocks empty", () => {
  const plan = photoPlan([
    { id: 1, job_id: 1, kind: "before" },
    { id: 2, job_id: 2, kind: "after" },
    { id: 3, job_id: 1, kind: "after" },
    { id: 4, job_id: 3, kind: "before" },
  ]);
  assert.equal(plan.hero.id, 2);
  assert.deepEqual(plan.pairs.map(({ before, after }) => [before.id, after.id]), [[1, 3]]);
  assert.deepEqual(plan.gallery.map((photo) => photo.id), [4]);
  assert.deepEqual(photoPlan(undefined), { hero: null, pairs: [], gallery: [] });
  // Before the photos are copied: the blocks are there, empty.
  const photos = FULL_ANSWERS.photos.map((photo) => ({ ...photo, image: undefined }));
  const home = starterPages({ ...FULL_ANSWERS, photos }, FULL_START)[0];
  assert.equal(find(home, "Hero").props.image, "");
  assert.deepEqual(find(home, "BeforeAfter").props.items, []);
  assert.deepEqual(find(home, "Gallery").props.items, []);
  for (const text of strings(home.data.content)) assert.ok(!/job:/.test(text), text);
  // No before photo with its after: a gallery only.
  const only = starterPages({ photos: [{ id: 5, job_id: 1, kind: "progress", image: PHOTO_A }] }, FULL_START)[0];
  assert.equal(find(only, "BeforeAfter"), undefined);
  assert.deepEqual(find(only, "Gallery").props.items, [{ image: PHOTO_A, caption: "" }]);
});

test("the description says the trade, the towns and the phone, and is cut to 300 characters", () => {
  assert.equal(andList(["Omaha"]), "Omaha");
  assert.equal(andList(["Omaha", "Bellevue", "Papillion"]), "Omaha, Bellevue and Papillion");
  assert.equal(
    starterDescription({ trade: "Plumbing", towns: ["Omaha", "Bellevue"], phone: "(402) 555-0101" }),
    "Plumbing in Omaha and Bellevue. Call (402) 555-0101 or ask for a quote online.",
  );
  assert.equal(starterDescription({ trade: "", towns: [], phone: "" }), "Ask for a quote online.");
  assert.equal(starterDescription({ trade: "", towns: ["Omaha"], phone: "" }), "Serving Omaha. Ask for a quote online.");
  const long = starterDescription({ trade: "Plumbing", towns: Array.from({ length: 40 }, (_, index) => `Town number ${index}`), phone: "" });
  assert.ok(long.length <= 300, long.length);
  assert.ok(long.endsWith("…"));
});
