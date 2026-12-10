import { ifMatch } from "../saveConflict.js";
import { starterDescription, starterPages, withDefaults } from "../siteUtils.js";
import { applyPreset, PRESETS } from "../styles.js";
import { tradeCopy, tradeName } from "../trades.js";
import { MAX_TOWNS, TOWNS_ERROR } from "../../utils/businessProfile.js";

// The guided start's workings, apart from its screens (GuidedStart.jsx): the answers it
// starts from, the site's settings, and building the site with three calls.

// At most this many job photos are copied to a new site (the server's MAX_FROM_JOBS).
export const MAX_PICK = 6;
export const STEPS = 5;

export const READY_NOTICE = "Your site is ready to check. Nothing is live yet. Look it over, change anything, then press Publish.";
export const PHOTOS_FAILED = "Your site is ready, but we could not add your photos. Add them from Photos.";
// Some photos are on the page, some could not be copied.
export const PHOTOS_PARTLY = "Your site is ready, but we could not add some of your photos. Add them from Photos.";

// The same checks the server makes on a site's phone and email (server/site_content.py),
// so a number or address it would refuse is left out rather than stopping the whole start.
const PHONE = /^(\+?[0-9().\-\s]{7,30}?)(?:\s*[xX]\s*[0-9]{1,6})?$/;
const EMAIL = /^[^\s@<>"'`]{1,64}@[^\s@<>"'`]{1,180}\.[^\s@<>"'`.]{2,24}$/;

export function sitePhone(value) {
  const text = String(value || "").trim();
  const match = text.length <= 40 ? PHONE.exec(text) : null;
  const digits = match ? match[1].replace(/\D/g, "").length : 0;
  return digits >= 7 && digits <= 15 ? text : "";
}

export function siteEmail(value) {
  const text = String(value || "").trim();
  return EMAIL.test(text) ? text : "";
}

// The answers before the owner gives any: what the business already has saved.
// start: what GET /api/site/start-info answered.
export function firstAnswers(start) {
  const business = start?.business || {};
  const trade = business.trade || "";
  return {
    trade,
    towns: Array.isArray(business.towns) ? [...business.towns] : [],
    emergency: Boolean(business.emergency_calls),
    line: "",
    photos: [],
    look: tradeCopy(trade).look,
  };
}

// The towns offered as chips: the business's own (ticked to start with), then the towns
// its customers are in that are not already there (not ticked).
export function townChoices(start) {
  const own = Array.isArray(start?.business?.towns) ? start.business.towns : [];
  const seen = new Set(own.map((town) => town.toLowerCase()));
  const suggested = (Array.isArray(start?.suggested_towns) ? start.suggested_towns : []).filter((town) => !seen.has(town.toLowerCase()));
  return [...own, ...suggested];
}

// A town chip ticked or unticked: { towns } with the new list, or { problem } when ticking it
// would go past the towns a business may have (the server refuses more, and the whole build
// would then stop on the last step, far from here).
export function toggleTown(towns, town) {
  const same = (item) => item.toLowerCase() === town.toLowerCase();
  if (towns.some(same)) return { towns: towns.filter((item) => !same(item)) };
  if (towns.length >= MAX_TOWNS) return { problem: TOWNS_ERROR };
  return { towns: [...towns, town] };
}

// The site's settings: the business's name, phone and email, the phone bar on, the header
// button to the request form, the look picked, and what search engines say.
export function starterSettings(answers, start) {
  const business = start?.business || {};
  const name = String(business.name || "").trim().slice(0, 80);
  const phone = sitePhone(business.phone);
  const look = PRESETS.some((preset) => preset.id === answers.look) ? answers.look : "plain";
  const settings = withDefaults(
    {
      name,
      phone,
      email: siteEmail(business.email),
      call_bar: true,
      cta: "request",
      description: starterDescription({ trade: tradeName(answers.trade), towns: answers.towns || [], phone }),
    },
    name,
  );
  return applyPreset(settings, look);
}

function sameList(first, second) {
  return first.length === second.length && first.every((item, index) => item === second[index]);
}

// What the answers change in Business details, as PATCH /api/business takes it, or null
// when nothing changes. Only what the owner answered differently is sent.
export function businessChanges(answers, start) {
  const business = start?.business || {};
  const body = {};
  if (answers.trade && answers.trade !== (business.trade || "")) body.trade = answers.trade;
  const towns = Array.isArray(business.towns) ? business.towns : [];
  if (!sameList(answers.towns || [], towns)) body.service_towns = answers.towns || [];
  if (Boolean(answers.emergency) !== Boolean(business.emergency_calls)) body.emergency_calls = Boolean(answers.emergency);
  return Object.keys(body).length ? body : null;
}

// Which site photo each job photo became. wanted: the job photo ids sent to
// POST /api/site/images/from-jobs, in order. answer: its { images, left_out }. The server
// answers the photos it has in the order they were asked for, leaving out the ones in
// left_out, so the two lists line up once those are skipped.
export function copiedPhotos(wanted, answer) {
  const skipped = new Set((answer?.left_out || []).map((entry) => entry.id));
  const images = [...(answer?.images || [])];
  const copied = new Map();
  for (const id of [...new Set(wanted)]) {
    if (skipped.has(id)) continue;
    const image = images.shift();
    if (!image) break;
    copied.set(id, image.id);
  }
  return copied;
}

// Building the site, in three calls (see server/routes/sites.py, start_info):
// 1. POST /api/site with the pages and settings, with no photos in them;
// 2. POST /api/site/images/from-jobs with the picked job photos;
// 3. PATCH the home page with those photos in it.
// The answers are saved to Business details first (PATCH /api/business), so the Opening
// hours and Towns you serve blocks show them. If 2 or 3 fails the site is still there, with
// no photos: photosFailed is "all". When only some photos could be copied, the rest are on
// the page and photosFailed is "some". It is false when every photo is in. A failure before
// the site exists is thrown.
// call: the app's api function.
export async function buildSite(answers, start, call) {
  const changes = businessChanges(answers, start);
  if (changes) await call("/api/business", { method: "PATCH", body: changes });
  const picked = (answers.photos || []).slice(0, MAX_PICK);
  // The photos picked decide which blocks the home page has; they are put in at step 3.
  const body = { settings: starterSettings(answers, start), pages: starterPages({ ...answers, photos: picked }, start) };
  let site = (await call("/api/site", { method: "POST", body })).site;
  if (!picked.length) return { site, photosFailed: false };
  let photosFailed;
  try {
    const wanted = picked.map((photo) => photo.id);
    const copied = copiedPhotos(wanted, await call("/api/site/images/from-jobs", { method: "POST", body: { job_photo_ids: wanted } }));
    photosFailed = !copied.size ? "all" : copied.size < wanted.length ? "some" : false;
    if (copied.size) {
      const photos = picked.map((photo) => (copied.has(photo.id) ? { ...photo, image: copied.get(photo.id) } : photo));
      const home = site.pages.find((page) => page.is_home) || site.pages[0];
      const data = starterPages({ ...answers, photos }, start)[0].data;
      const saved = await call(`/api/site/pages/${home.id}`, { method: "PATCH", body: { data }, headers: ifMatch(home.revision) });
      site = { ...site, pages: site.pages.map((page) => (page.id === home.id ? { ...page, revision: saved.revision, changed: saved.changed } : page)) };
    }
  } catch {
    // Nothing reached the page (a photo copied but not put on the page waits in Photos).
    photosFailed = "all";
  }
  return { site, photosFailed };
}
