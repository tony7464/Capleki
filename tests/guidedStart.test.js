// Run with: npm test. Piece 4 (guided start): the answers it starts from, the settings it
// makes, building the site in three calls, and how the editor opens afterwards.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement as h } from "react";
import {
  buildSite,
  businessChanges,
  copiedPhotos,
  firstAnswers,
  MAX_PICK,
  PHOTOS_FAILED,
  PHOTOS_PARTLY,
  READY_NOTICE,
  siteEmail,
  sitePhone,
  starterSettings,
  toggleTown,
  townChoices,
} from "../src/site/editor/guidedBuild.js";
import { MAX_TOWNS, TOWNS_ERROR } from "../src/utils/businessProfile.js";
import { starterPages } from "../src/site/siteUtils.js";
import { PRESETS } from "../src/site/styles.js";
import { code, startVite, words } from "./ssr.js";

const START = {
  business: {
    name: "Ann Co",
    phone: "(402) 555-0101",
    email: "ann@example.com",
    trade: "plumbing",
    hours: null,
    towns: ["Omaha"],
    city: "",
    region: "",
    emergency_calls: false,
    license_text: "",
  },
  services: [],
  service_types: [],
  suggested_towns: ["Bellevue", "omaha", "Papillion"],
  job_photos: [
    { id: 7, job_id: 3, thumb_url: "https://files.example.com/7-thumb.jpg", kind: "before", caption: "", date: "2026-03-03" },
    { id: 8, job_id: 3, thumb_url: "https://files.example.com/8-thumb.jpg", kind: "after", caption: "", date: "2026-03-03" },
  ],
};

const SITE_IMAGE_1 = "0123456789abcdef0123456789abcdef";
const SITE_IMAGE_2 = "fedcba9876543210fedcba9876543210";

test("the answers start from what the business has saved, and towns offered leave out ones it has", () => {
  assert.deepEqual(firstAnswers(START), { trade: "plumbing", towns: ["Omaha"], emergency: false, line: "", photos: [], look: "plain" });
  assert.equal(firstAnswers({ business: { trade: "roofing" } }).look, "bold");
  assert.deepEqual(firstAnswers({}), { trade: "", towns: [], emergency: false, line: "", photos: [], look: "plain" });
  // The business's own towns first (ticked), then its customers' towns it does not have yet.
  assert.deepEqual(townChoices(START), ["Omaha", "Bellevue", "Papillion"]);
  assert.deepEqual(townChoices({}), []);
});

test("the settings: the business's name, phone and email, the phone bar on, and the look picked", () => {
  const answers = { ...firstAnswers(START), towns: ["Omaha", "Bellevue"], look: "bold" };
  const settings = starterSettings(answers, START);
  assert.equal(settings.name, "Ann Co");
  assert.equal(settings.phone, "(402) 555-0101");
  assert.equal(settings.email, "ann@example.com");
  assert.equal(settings.call_bar, true);
  assert.equal(settings.cta, "request");
  assert.equal(settings.style, "bold");
  const bold = PRESETS.find((preset) => preset.id === "bold").settings;
  for (const [key, value] of Object.entries(bold)) assert.equal(settings[key], value, key);
  assert.equal(settings.description, "Plumbing in Omaha and Bellevue. Call (402) 555-0101 or ask for a quote online.");
  // A phone or email the server would refuse is left out, so the start does not fail on it.
  const odd = starterSettings({ look: "nope" }, { business: { name: "x".repeat(90), phone: "call me", email: "not an email" } });
  assert.equal(odd.phone, "");
  assert.equal(odd.email, "");
  assert.equal(odd.name.length, 80);
  assert.equal(odd.style, "plain");
  assert.equal(odd.description, "Ask for a quote online.");
});

test("a phone or email is kept only in a form the server takes", () => {
  assert.equal(sitePhone("(402) 555-0101 x12"), "(402) 555-0101 x12");
  assert.equal(sitePhone("+44 20 7946 0958"), "+44 20 7946 0958");
  assert.equal(sitePhone("555"), "");
  assert.equal(sitePhone(null), "");
  assert.equal(siteEmail(" ann@example.com "), "ann@example.com");
  assert.equal(siteEmail("ann@example"), "");
});

test("only what the owner answered differently is saved to Business details", () => {
  assert.equal(businessChanges(firstAnswers(START), START), null);
  assert.deepEqual(businessChanges({ ...firstAnswers(START), trade: "roofing", towns: ["Omaha", "Bellevue"], emergency: true }, START), {
    trade: "roofing",
    service_towns: ["Omaha", "Bellevue"],
    emergency_calls: true,
  });
  // Unticking every town clears them; no trade picked leaves the saved one alone.
  assert.deepEqual(businessChanges({ ...firstAnswers(START), trade: "", towns: [] }, START), { service_towns: [] });
});

test("copied photos line up with the ones asked for, skipping the ones left out", () => {
  const copied = copiedPhotos([7, 8, 9, 7], {
    images: [{ id: SITE_IMAGE_1 }, { id: SITE_IMAGE_2 }],
    left_out: [{ id: 8, why: "This photo is in a format a website cannot show (HEIC)." }],
  });
  assert.deepEqual([...copied], [
    [7, SITE_IMAGE_1],
    [9, SITE_IMAGE_2],
  ]);
  assert.equal(copiedPhotos([1], {}).size, 0);
});

// A stand-in for the app's api function: answers each call from a list, and keeps what was asked.
function fakeApi(answers) {
  const calls = [];
  const call = async (path, options = {}) => {
    calls.push({ path, ...options });
    const answer = answers[`${options.method || "GET"} ${path}`];
    if (answer instanceof Error) throw answer;
    return typeof answer === "function" ? answer(options) : answer;
  };
  return { call, calls };
}

const CREATED = {
  slug: "ann-co",
  pages: [
    { id: 41, slug: "", title: "Home", is_home: true, revision: 1, changed: true },
    { id: 42, slug: "services", title: "Services", is_home: false, revision: 1, changed: true },
  ],
};

function everyImage(pages) {
  return JSON.stringify(pages).match(/"(image|before|after)":"[^"]*"/g) || [];
}

test("the site is built in three calls: the site with no photos, the photos copied, then the home page with them", async () => {
  const answers = { ...firstAnswers(START), towns: ["Omaha", "Bellevue"], emergency: true, photos: START.job_photos };
  const { call, calls } = fakeApi({
    "PATCH /api/business": { trade: "plumbing" },
    "POST /api/site": { site: CREATED },
    "POST /api/site/images/from-jobs": { images: [{ id: SITE_IMAGE_1 }, { id: SITE_IMAGE_2 }], left_out: [] },
    "PATCH /api/site/pages/41": { id: 41, revision: 2, changed: true },
  });
  const { site, photosFailed } = await buildSite(answers, START, call);
  assert.equal(photosFailed, false);
  assert.deepEqual(calls.map((entry) => `${entry.method} ${entry.path}`), [
    "PATCH /api/business",
    "POST /api/site",
    "POST /api/site/images/from-jobs",
    "PATCH /api/site/pages/41",
  ]);
  assert.deepEqual(calls[0].body, { service_towns: ["Omaha", "Bellevue"], emergency_calls: true });
  // Step 1: no slug (the server picks a free one), and no photo in any image field.
  const created = calls[1].body;
  assert.equal("slug" in created, false);
  assert.equal(created.settings.call_bar, true);
  assert.ok(everyImage(created.pages).every((field) => field.endsWith(':""')), everyImage(created.pages).join());
  assert.ok(!JSON.stringify(created.pages).includes("job:"));
  // Step 2: the picked job photos.
  assert.deepEqual(calls[2].body, { job_photo_ids: [7, 8] });
  // Step 3: the home page, made from the same revision the site was made with, with the photos in it.
  assert.deepEqual(calls[3].headers, { "If-Match": "1" });
  const home = calls[3].body.data.content;
  assert.equal(home.find((block) => block.type === "Hero").props.image, SITE_IMAGE_2);
  assert.deepEqual(home.find((block) => block.type === "BeforeAfter").props.items, [{ before: SITE_IMAGE_1, after: SITE_IMAGE_2, caption: "" }]);
  // The same blocks as the home page sent in step 1.
  assert.deepEqual(home.map((block) => block.type), created.pages[0].data.content.map((block) => block.type));
  // The editor is handed the home page's new revision.
  assert.equal(site.pages[0].revision, 2);
  assert.equal(site.pages[1].revision, 1);
});

test("no photos picked: one call for the site, and nothing saved to Business details when nothing changed", async () => {
  const { call, calls } = fakeApi({ "POST /api/site": { site: CREATED } });
  const result = await buildSite(firstAnswers(START), START, call);
  assert.deepEqual(result, { site: CREATED, photosFailed: false });
  assert.deepEqual(calls.map((entry) => entry.path), ["/api/site"]);
});

test("if the photos cannot be copied or put on the page, the site is still made, and says so", async () => {
  const answers = { ...firstAnswers(START), photos: START.job_photos };
  for (const failing of [
    { "POST /api/site/images/from-jobs": Object.assign(new Error("Photo storage is not set up."), { status: 503 }) },
    { "PATCH /api/site/pages/41": Object.assign(new Error("No answer"), { status: undefined }) },
    { "POST /api/site/images/from-jobs": { images: [], left_out: [{ id: 7, why: "x" }, { id: 8, why: "x" }] } },
  ]) {
    const { call, calls } = fakeApi({
      "POST /api/site": { site: CREATED },
      "POST /api/site/images/from-jobs": { images: [{ id: SITE_IMAGE_1 }, { id: SITE_IMAGE_2 }], left_out: [] },
      "PATCH /api/site/pages/41": { id: 41, revision: 2 },
      ...failing,
    });
    const result = await buildSite(answers, START, call);
    assert.equal(result.photosFailed, "all");
    assert.equal(result.site.slug, "ann-co");
    // Nothing is put on the page when no photo was copied.
    if (failing["POST /api/site/images/from-jobs"]) assert.ok(!calls.some((entry) => entry.path.startsWith("/api/site/pages/")));
  }
  // Some copied, some left out: the copied ones go on the page, and the owner is told.
  const { call, calls } = fakeApi({
    "POST /api/site": { site: CREATED },
    "POST /api/site/images/from-jobs": { images: [{ id: SITE_IMAGE_2 }], left_out: [{ id: 7, why: "HEIC" }] },
    "PATCH /api/site/pages/41": { id: 41, revision: 2 },
  });
  const partly = await buildSite(answers, START, call);
  // Some photos are on the page: the owner is told some, not all, are missing.
  assert.equal(partly.photosFailed, "some");
  const home = calls.at(-1).body.data.content;
  assert.equal(home.find((block) => block.type === "Hero").props.image, SITE_IMAGE_2);
  // The pair is not complete, so the before and after block stays empty for the owner to fill.
  assert.deepEqual(home.find((block) => block.type === "BeforeAfter").props.items, []);
});

test("a failure before the site exists is the owner's to see, and at most six photos are sent", async () => {
  const refused = Object.assign(new Error("Town names only, no street addresses."), { status: 400 });
  const { call, calls } = fakeApi({ "PATCH /api/business": refused });
  await assert.rejects(buildSite({ ...firstAnswers(START), towns: ["12 Oak St"] }, START, call), /Town names only/);
  assert.equal(calls.length, 1);
  const many = Array.from({ length: 9 }, (_, index) => ({ id: index + 1, job_id: index, kind: "after" }));
  const fake = fakeApi({ "POST /api/site": { site: CREATED }, "POST /api/site/images/from-jobs": { images: [], left_out: [] } });
  await buildSite({ ...firstAnswers(START), photos: many }, START, fake.call);
  assert.equal(fake.calls[1].body.job_photo_ids.length, MAX_PICK);
});

test("ticking town chips stops at the most towns a business may have, with the reason", () => {
  assert.deepEqual(toggleTown(["Omaha"], "Bellevue"), { towns: ["Omaha", "Bellevue"] });
  assert.deepEqual(toggleTown(["Omaha", "Bellevue"], "omaha"), { towns: ["Bellevue"] });
  const full = Array.from({ length: MAX_TOWNS }, (_, index) => `Town ${String.fromCharCode(65 + (index % 26))}${index}`);
  assert.deepEqual(toggleTown(full, "Bellevue"), { problem: TOWNS_ERROR });
  // Unticking still works when full.
  assert.equal(toggleTown(full, full[0]).towns.length, MAX_TOWNS - 1);
  // So the towns sent to Business details are never more than the server takes.
  assert.equal(businessChanges({ ...firstAnswers(START), towns: full }, START).service_towns.length, MAX_TOWNS);
});

let app;
before(async () => {
  app = await startVite();
});
after(async () => {
  await app?.close();
});

test("the guided home page draws on the live site and in the editor, and example services are marked only in the editor", async () => {
  const blocks = await app.load("/src/site/blocks.jsx");
  const { SiteContext } = await app.load("/src/site/SiteContext.js");
  const { withDefaults } = await app.load("/src/site/siteUtils.js");
  const pages = starterPages({ ...firstAnswers(START), trade: "plumbing" }, { business: { name: "Ann Co" } });
  const site = {
    slug: "ann-co",
    name: "Ann Co",
    settings: withDefaults({}, "Ann Co"),
    pages: pages.map(({ title }, index) => ({ slug: index ? title.toLowerCase() : "", title, in_menu: true })),
    request_url: "/request/ann-co",
    services: [],
    images: {},
  };
  const draw = (editing) =>
    app.render(
      h(
        SiteContext.Provider,
        { value: { site, editing } },
        pages[0].data.content.map((block) => h(blocks[block.type], { key: block.props.id, ...block.props })),
      ),
    );
  const live = words(await draw(false));
  const editing = words(await draw(true));
  assert.match(live, /Leak repair/);
  assert.doesNotMatch(live, /Example service/);
  assert.match(editing, /Example service\. Change or remove it\./);
  // A service the owner typed is not marked.
  const own = words(
    await app.render(
      h(SiteContext.Provider, { value: { site, editing: true } }, h(blocks.Services, { source: "custom", items: [{ name: "Leak repair", description: "Ours." }] })),
    ),
  );
  assert.doesNotMatch(own, /Example service/);
});

test("a new site starts with the guided start, and the blank site is one click away", () => {
  const page = code("src/pages/WebsitePage.jsx");
  // GET /api/site answers site: null (not 404) when there is no site yet.
  assert.match(page, /if \(!state\.site\) \{\s*if \(blank\) \{/);
  assert.match(page, /<GuidedStart\s+onCreated=\{\(site, \{ photosFailed \}\) => setState\(\{ round, site, fresh: \{ photosFailed \} \}\)\}/);
  assert.match(page, /onBlank=\{\(\) => setBlank\(true\)\}/);
  assert.match(page, /<StartSite[\s\S]*onGuided=\{\(\) => setBlank\(false\)\}/);
  // A site the guided start built opens on Phone with its note.
  assert.match(page, /useState\(\(\) => \(fresh \? VIEWPORTS\[0\]\.width : startViewport\(\)\)\)/);
  assert.match(page, /useState\(fresh && !fresh\.photosFailed \? READY_NOTICE : null\)/);
  assert.match(page, /useState\(fresh\?\.photosFailed \? \(fresh\.photosFailed === "some" \? PHOTOS_PARTLY : PHOTOS_FAILED\) : null\)/);
  assert.match(page, /\{photoNote && <Alert tone="warning">\{photoNote\}<\/Alert>\}/);
  assert.match(page, /fresh=\{state\.fresh \|\| null\}/);
  assert.equal(READY_NOTICE, "Your site is ready to check. Nothing is live yet. Look it over, change anything, then press Publish.");
  assert.equal(PHOTOS_FAILED, "Your site is ready, but we could not add your photos. Add them from Photos.");
  assert.equal(PHOTOS_PARTLY, "Your site is ready, but we could not add some of your photos. Add them from Photos.");
  // The blank site really is blank: no ready-made pages are sent.
  const blank = code("src/site/editor/StartSite.jsx");
  assert.match(blank, />Start with a blank site</);
  assert.doesNotMatch(blank, /starterPages/);
  assert.match(blank, /const body = \{ slug, settings \};/);
});

test("the guided start asks the plan's five questions in its words", () => {
  const source = code("src/site/editor/GuidedStart.jsx");
  for (const text of [
    "What kind of work do you do?",
    "Where do you work?",
    "In one line, what makes you different?",
    "Pick a few photos of your work.",
    "Pick a look.",
    "These show on your site. Pick only towns. We never show customer addresses.",
    "Do you take emergency calls?",
    "If yes, your site says Emergency calls and shows your phone. It will not say 24/7 unless you type it.",
    "e.g. Family run. We clean up before we leave.",
    "Pick photos you are happy to show. Ask customers before showing their homes.",
    "Skip, I will add photos later.",
    "Building your site…",
    "Start with a blank site",
    "Add a town",
  ]) {
    assert.ok(source.includes(text), text);
  }
  assert.match(source, /Step \{step\} of \{STEPS\}/);
  // Every step has Back and Skip.
  assert.match(source, />\s*Back\s*</);
  assert.match(source, /"Skip"/);
  // Skip on the last step builds the site, so it says so, and keeps the trade's suggested look.
  assert.match(source, /5: "Skip and build my site"/);
  assert.match(source, /5: \{ look: tradeCopy\(answers\.trade\)\.look \}/);
  // The steps have no link away that would drop the answers: Back on step 1 goes to the app.
  assert.equal((source.match(/\{backLink\}/g) || []).length, 1);
  assert.match(source, /<ButtonLink to="\/dashboard" variant="secondary" size="lg">\s*Back/);
  // The towns, the yes or no, the trades, the photos and the looks are pressed buttons a screen reader hears as such.
  assert.ok((source.match(/aria-pressed/g) || []).length >= 3);
  // No em dashes in what the owner reads.
  assert.ok(!source.includes("—"));
});

test("each step draws: big pressed buttons, unticked town chips, the photo grid and the looks with the real name", async () => {
  const guided = await app.load("/src/site/editor/GuidedStart.jsx");
  const answers = { ...firstAnswers(START), towns: ["Omaha"] };
  const trade = await app.render(h(guided.TradeStep, { answers, onTrade() {} }));
  assert.equal((trade.match(/aria-pressed="true"/g) || []).length, 1);
  assert.match(words(trade), /Plumbing .*Heating and cooling .*Something else/);
  const towns = await app.render(h(guided.TownsStep, { answers, choices: townChoices(START), onTowns() {}, onChoices() {}, onEmergency() {} }));
  // Omaha is the business's own and ticked; the suggested towns start unticked. "No" is picked.
  assert.match(towns, /aria-pressed="true"[^>]*>(?:(?!<\/button>)[\s\S])*Omaha/);
  assert.match(towns, /aria-pressed="false"[^>]*>(?:(?!<\/button>)[\s\S])*Bellevue/);
  assert.match(words(towns), /Do you take emergency calls\?/);
  // The town box: 16px text on phones (field) and a 44px Add button.
  assert.match(towns, /class="field h-11/);
  const photos = await app.render(h(guided.PhotosStep, { answers: { ...answers, photos: [START.job_photos[1]] }, photos: START.job_photos, onPhotos() {} }));
  assert.match(words(photos), /1 of 6 picked/);
  assert.match(photos, /aria-label="Before, Mar 3, 2026"/);
  assert.match(photos, /aria-pressed="true" aria-label="After, Mar 3, 2026"/);
  // No customer name anywhere: the photos come without one.
  assert.doesNotMatch(words(photos), /for /);
  // The one line: its help is read out with the box, and Enter moves on like Next.
  const line = await app.render(h(guided.LineStep, { answers, onLine() {}, onNext() {} }));
  const describedBy = /aria-describedby="([^"]+)"/.exec(line)?.[1];
  assert.ok(describedBy);
  assert.match(line, new RegExp(`id="${describedBy}"[^>]*>Optional\\. It goes under the big heading`));
  assert.match(line, /enterKeyHint="next"|enterkeyhint="next"/);
  const none = await app.render(h(guided.PhotosStep, { answers, photos: [], onPhotos() {} }));
  assert.match(words(none), /No job photos yet/);
  const looks = await app.render(h(guided.LookStep, { answers: { ...answers, look: "classic" }, name: "Ann Co", onLook() {} }));
  assert.equal((looks.match(/Ann Co/g) || []).length, 5);
  assert.match(words(looks), /Plain .*Bold .*Classic .*Friendly .*Sharp/);
  // Before anything loads, the start shows it is loading.
  const first = await app.render(h(guided.default, { onCreated() {}, onBlank() {}, onReload() {} }));
  assert.match(first, /role="status"/);
});
