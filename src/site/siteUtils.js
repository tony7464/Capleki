import { SCHEMA_VERSION } from "./blockSchema.js";
import reserved from "./reservedSlugs.json" with { type: "json" };
import { cleanRich } from "./richParse.js";
import { tradeCopy, tradeName } from "./trades.js";

// Helpers for business websites: the look of a site, where its links go, and the pages a
// new site starts with. A site is data (server/site_content.py): these turn that data
// into what the block components draw, and never into HTML.

export const FONTS = [
  ["modern", "Modern"],
  ["classic", "Classic"],
  ["friendly", "Friendly"],
  // Named "Strong", not "Bold", so it is not mixed up with the Bold look.
  ["strong", "Strong"],
  ["clean", "Clean"],
];
const FONT_STACKS = {
  modern: '"Inter Variable", "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  classic: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  friendly: '"Trebuchet MS", "Avenir Next", "Segoe UI", ui-rounded, system-ui, sans-serif',
  // The plain letters every computer and phone already has.
  clean: '"Helvetica Neue", Helvetica, Arial, ui-sans-serif, system-ui, sans-serif',
};
FONT_STACKS.strong = FONT_STACKS.modern;
// Headings in the same letters as the words, in bold, as sites have always had them.
// "strong" has its own: the app's Bricolage Grotesque (already loaded by the app, in
// main.jsx), a little heavier.
const HEADING_LOOKS = {
  strong: { font: '"Bricolage Grotesque Variable", "Inter Variable", ui-sans-serif, system-ui, sans-serif', weight: "800" },
};
// Corners of cards and photos, and of buttons. "rounded" is the look every site had first:
// the app's rounded-2xl and rounded-xl (index.css makes those 1.4rem and 1.05rem).
const SHAPES = {
  rounded: { radius: "1.4rem", button: "1.05rem" },
  soft: { radius: "0.5rem", button: "0.375rem" },
  // "0px", not "0": blocks.jsx works out the gallery's corners as calc(var(--site-radius) * 0.75),
  // and a bare 0 there is a number, not a length, so that calc would not be a valid corner.
  square: { radius: "0px", button: "0px" },
};
// How much room bands of the page have above and below, as a share of the room they had
// first. "roomy" is that first look; "snug" is a quarter less.
const SPACINGS = { roomy: "1", snug: "0.75" };

// How a heading takes the site's heading letters, weight and capitals (themeVars). Outside
// a site, where none is set, a heading looks as it always did: bold, in the letters around it.
export const HEADING_CLASS =
  "[font-family:var(--site-heading-font)] [font-weight:var(--site-heading-weight,700)] [text-transform:var(--site-heading-case,none)] tracking-tight";

export const DEFAULT_COLOR = "#2563eb";

// Every setting with its starting value, so the pages never meet a missing one.
export function withDefaults(settings, businessName = "") {
  const given = Object.entries(settings || {}).filter(([, value]) => value !== null && value !== undefined);
  return {
    name: businessName || "",
    tagline: "",
    color: DEFAULT_COLOR,
    font: "modern",
    mode: "light",
    phone: "",
    email: "",
    show_phone: true,
    cta: "request",
    cta_label: "Request a quote",
    show_prices: false,
    footer_text: "",
    logo: "",
    logo_only: false,
    description: "",
    // Missing in a site made before these existed: the look it had then.
    shape: "rounded",
    spacing: "roomy",
    header: "left",
    // The phone bar: off on a site made before it existed. A new site turns it on (StartSite).
    call_bar: false,
    ...Object.fromEntries(given),
  };
}

function isHex(value) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

function channels(hex) {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

// How light a color is, from 0 (black) to 1 (white), the way contrast is measured.
function luminance(hex) {
  const [red, green, blue] = channels(hex).map((value) => {
    const share = value / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// How well two colors read against each other: 1 (the same) to 21 (black on white).
// Text wants 4.5 or more.
export function contrast(first, second) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

// Black or white, whichever reads better on this color.
export function readableOn(hex) {
  if (!isHex(hex)) return "#ffffff";
  return contrast("#ffffff", hex) >= contrast("#111827", hex) ? "#ffffff" : "#111827";
}

function mix(from, to, share) {
  const start = channels(from);
  const end = channels(to);
  return `#${start.map((value, index) => Math.round(value + (end[index] - value) * share).toString(16).padStart(2, "0")).join("")}`;
}

// The color itself when it reads as text on every one of these backgrounds; otherwise the
// color moved toward the text color, a step at a time, until it does. A yellow stays
// yellow as a background, and becomes a dark gold where it is used for words.
export function readableAs(color, text, backgrounds, enough = 4.5) {
  for (let step = 0; step <= 10; step += 1) {
    const tried = mix(color, text, step / 10);
    if (backgrounds.every((background) => contrast(tried, background) >= enough)) return tried;
  }
  return text;
}

// The site's colors, font and shapes as CSS variables, set on the site's outer element.
// --site-color is for backgrounds (with --site-on-color for the words on it);
// --site-accent is the same color made readable as words on the page.
// --site-radius and --site-button-radius are the corners of cards and photos, and of
// buttons. --site-space is how much room bands of the page have, as a share of the first
// look (1). --site-heading-font, -weight and -case are how headings are lettered.
// Anything missing or unknown gives the look sites had before it could be picked.
export function themeVars(settings) {
  const color = isHex(settings.color) ? settings.color : DEFAULT_COLOR;
  const dark = settings.mode === "dark";
  const background = dark ? "#0f172a" : "#ffffff";
  const alt = dark ? "#1e293b" : "#f8fafc";
  const text = dark ? "#f1f5f9" : "#0f172a";
  const font = Object.hasOwn(FONT_STACKS, settings.font) ? settings.font : "modern";
  const heading = HEADING_LOOKS[font] || {};
  const shape = (Object.hasOwn(SHAPES, settings.shape) && SHAPES[settings.shape]) || SHAPES.rounded;
  const space = (Object.hasOwn(SPACINGS, settings.spacing) && SPACINGS[settings.spacing]) || SPACINGS.roomy;
  return {
    "--site-color": color,
    "--site-on-color": readableOn(color),
    "--site-accent": readableAs(color, text, [background, alt]),
    "--site-bg": background,
    "--site-alt": alt,
    "--site-fg": text,
    "--site-muted": dark ? "#cbd5e1" : "#475569",
    "--site-border": dark ? "#334155" : "#e2e8f0",
    "--site-radius": shape.radius,
    "--site-button-radius": shape.button,
    "--site-space": space,
    "--site-heading-font": heading.font || FONT_STACKS[font],
    "--site-heading-weight": heading.weight || "700",
    "--site-heading-case": "none",
    fontFamily: FONT_STACKS[font],
  };
}

// No characters that cannot be seen inside an address (the server refuses them too).
// eslint-disable-next-line no-control-regex
const LINK = /^(https?:\/\/|mailto:|tel:)[^\s\x00-\x1f\x7f<>"'`\\]+$/i;
// "example.com/page", typed without the https:// in front. The server keeps it with one.
// eslint-disable-next-line no-control-regex
const BARE_DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:[/?#][^\s\x00-\x1f\x7f<>"'`\\]*)?$/i;
const EMAIL = /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`.]+$/;

// A link a site may use, or null: an ordinary web, email, or phone link. The server
// checks the same thing; this is the second lock, at the moment a link is drawn.
export function safeHref(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  // The same length the server keeps: anything longer is not saved, so it is not drawn either.
  return text.length <= 2000 && LINK.test(text) ? text : null;
}

// The link that calls a phone number, or null when it is not one. "(402) 555-0101 x12"
// dials the number; the extension stays in the words shown, since a link cannot dial it.
// A web address as typed in a button, as the link it becomes: "example.com" is
// "https://example.com", the way the server saves it. null when it is not an address.
export function webHref(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return safeHref(BARE_DOMAIN.test(text) ? `https://${text}` : text);
}

export function telHref(phone) {
  const number = String(phone || "").split(/x/i)[0];
  const digits = number.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return `tel:${number.trim().startsWith("+") ? "+" : ""}${digits}`;
}

export function mailHref(email) {
  const text = String(email || "").trim();
  return EMAIL.test(text) ? `mailto:${text}` : null;
}

// Where a page of a site lives: /site/<site> for the home page, /site/<site>/<page> for the
// rest. site.base puts the pages somewhere else: the owner's preview of drafts, and ""
// on a business's own web address, where the pages are / and /<page>.
export function pagePath(site, pageSlug) {
  const base = typeof site.base === "string" ? site.base : `/site/${site.slug}`;
  return pageSlug ? `${base}/${pageSlug}` : base || "/";
}

// The id of a photo in a site's collection looks like this (the server checks the same).
const PHOTO_ID = /^[0-9a-f]{32}$/;

// Where the website asks for a photo of a site's collection, as an API path. size: "thumb"
// for the small one. null for anything that is not a photo's id.
export function photoPath(id, size) {
  if (typeof id !== "string" || !PHOTO_ID.test(id)) return null;
  return `/api/public/site-images/${id}${size === "thumb" ? "?size=thumb" : ""}`;
}

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Plain typed text as the formatted text it becomes: a blank line starts a new paragraph,
// and a single line break stays a line break. Every character stays a character.
export function textToHtml(text) {
  return paragraphs(text)
    .map((part) => `<p>${escapeHtml(part).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

const RICH_NAME = /html$/i;

// One block's (or one list item's) settings, with any formatted text written again in the
// only form a site keeps (cleanRich). What is not text under such a name is no text.
function cleanSettings(props) {
  const cleaned = { ...props };
  for (const [key, value] of Object.entries(cleaned)) {
    if (RICH_NAME.test(key)) cleaned[key] = typeof value === "string" ? cleanRich(value) : "";
  }
  return cleaned;
}

// A page's blocks as the editor wants them now, blocks inside columns too:
// - Text blocks made before formatted text held plain words in "text"; they move to "html".
// - Formatted text is handed to the editor only in the form a site keeps. The server
//   already keeps nothing else; this is the same lock on the way in to the editor, whose
//   text box shows what it is given as it is for a moment.
export function upgradeBlocks(list) {
  if (!Array.isArray(list)) return [];
  return list.map((block) => {
    if (!block || typeof block !== "object" || !block.props || typeof block.props !== "object") return block;
    const props = cleanSettings(block.props);
    for (const [key, value] of Object.entries(props)) {
      if (!Array.isArray(value) || RICH_NAME.test(key)) continue;
      if (value.length && value.every((entry) => entry && typeof entry === "object" && "type" in entry && "props" in entry)) {
        props[key] = upgradeBlocks(value);
      } else {
        props[key] = value.map((item) => (item && typeof item === "object" && !Array.isArray(item) ? cleanSettings(item) : item));
      }
    }
    if (block.type === "Text" && !props.html && typeof props.text === "string") {
      props.html = textToHtml(props.text);
    }
    if (block.type === "Text") delete props.text;
    return { ...block, props };
  });
}

// A page's data with its blocks upgraded (see upgradeBlocks), marked as the current format.
// The server does the same to whatever it is sent (server/site_format.py) and has done it
// to every page it holds; this is for a draft still open in a browser from before that,
// and it keeps the editor's own lock on formatted text.
export function upgradePage(data) {
  return { ...data, schema_version: SCHEMA_VERSION, content: upgradeBlocks(data?.content), root: data?.root || { props: {} } };
}

// What is sent to the server for a page the editor holds: its blocks, and the format they
// are in. The editor only ever holds a page upgradePage has brought to the current format.
export function pageToSave(data) {
  return { schema_version: SCHEMA_VERSION, content: data.content, root: data.root };
}

// Where a button goes. link: { action, href, page }. site: { slug, pages, request_url, settings }.
// Returns { href, internal } (internal: a page of this site), or null when it has nowhere to go.
export function resolveLink(link, site) {
  const action = link?.action || "request";
  if (action === "page") {
    const found = (site.pages || []).find((entry) => entry.slug === (link.page || ""));
    return found ? { href: pagePath(site, found.slug), internal: true } : null;
  }
  if (action === "link") {
    const href = webHref(link.href);
    return href ? { href, internal: false } : null;
  }
  if (action === "email") {
    const href = mailHref(site.settings.email);
    return href ? { href, internal: false } : null;
  }
  const call = telHref(site.settings.phone);
  if (action === "call") return call ? { href: call, internal: false } : null;
  // "request": the business's request form, or a call when it has no form.
  const form = requestHref(site);
  if (form) return { href: form, internal: false };
  return call ? { href: call, internal: false } : null;
}

// The marker on links from a website to its request form page. The page sends it on as
// came_from "website", so a request made that way counts as one from the site in the owner's
// Results, the same as one sent with the form drawn on the site. It says only where the
// visitor came from, nothing about who they are.
export const WEBSITE_MARK = "from=website";

// The link from a website to its business's request form page (request_url, marked as coming
// from the site), or null when the business has no request form.
export function requestHref(site) {
  const form = safeHref(site?.request_url);
  if (!form) return null;
  return `${form}${form.includes("?") ? "&" : "?"}${WEBSITE_MARK}`;
}

// The token of the business's request form, from its link (request_url, ".../request/<token>"),
// for the form drawn on the site itself (QuoteForm.jsx). null when there is no form.
export function requestToken(requestUrl) {
  const href = safeHref(requestUrl);
  const found = href && /\/request\/([A-Za-z0-9_-]+)\/?$/.exec(href);
  return found ? found[1] : null;
}

// What the form on the site says once a request is sent. name: the business's name.
export function quoteThanks(name) {
  const who = typeof name === "string" && name.trim() ? name.trim() : "We";
  return `Thanks. ${who} got your request and will be in touch.`;
}

// For the editor: why a button has nowhere to go, in words the owner can act on.
export function linkProblem(link, site) {
  if (resolveLink(link, site)) return null;
  const action = link?.action || "request";
  if (action === "page") return "the page it went to is gone. Pick another page.";
  if (action === "link") {
    return String(link.href || "").trim() ? "its web address does not work. It should look like https://example.com." : "it needs a web address.";
  }
  if (action === "email") return "add your email under Site settings.";
  if (action === "call") return "add your phone under Site settings.";
  return "turn on your request form under Settings, or add your phone under Site settings.";
}

// Text typed in a box, as paragraphs: a blank line starts a new one.
export function paragraphs(text) {
  return String(text || "")
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

// The same rule as the server (slugify in server/site_content.py): "Ann's Co." becomes
// "anns-co". Both are tested against one table of examples (tests/slugExamples.json).
export function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

// An address as it is typed into its box: lower-case, with spaces and anything else that
// is not a letter or a number turned into a hyphen. Unlike slugify it leaves a hyphen at
// the end alone, so "acme-" can go on to become "acme-windows".
export function typedSlug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40);
}

// Whether a name reads as the app's own. A site may not go by it (the server checks too).
// The names are in reservedSlugs.json, which the server reads a copy of.
export function isAppName(text) {
  const compact = String(text || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return reserved.appNames.some((name) => compact.includes(name));
}

// Whether an address is one no site ("site") or no page ("page") may have: the app's own
// words and names for a site, the website's own workings for a page. The server has the
// last word; this says it before the owner has to ask.
export function isReserved(value, kind) {
  const text = String(value || "");
  if (kind === "site") return reserved.site.includes(text) || isAppName(text);
  return reserved.page.includes(text);
}

// What is wrong with a site or page address, or null. kind: "site" or "page" to also
// refuse a reserved one, in the server's words; left out, only its shape is checked.
export function slugProblem(value, kind) {
  const text = String(value || "");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text) || text.length < 3 || text.length > 40) {
    return "Use 3 to 40 lower-case letters, numbers, and hyphens, such as acme-windows.";
  }
  if (kind === "site" && isReserved(text, "site")) return "That name is taken. Try another.";
  if (kind === "page" && isReserved(text, "page")) return "That address is used by the website itself. Try another.";
  return null;
}

// "$8.50 per window", "$1,250.00", or "" when the site does not show prices. A price of 0
// is left out too: "$0.00" reads as free (the server already leaves it out).
export function priceText(service) {
  const amount = Number(service.price);
  if (!service.price || !Number.isFinite(amount) || amount === 0) return "";
  const shown = amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `$${shown}${service.unit ? ` per ${service.unit}` : ""}`;
}

// Blocks that hold other blocks, and the settings they hold them in (as SiteView draws them).
const BLOCK_SLOTS = { Columns: ["first", "second", "third"] };

function* everyBlock(list) {
  for (const block of Array.isArray(list) ? list : []) {
    if (!block || typeof block !== "object") continue;
    yield block;
    for (const slot of BLOCK_SLOTS[block.type] || []) yield* everyBlock(block.props?.[slot]);
  }
}

// The block to draw as the page's one main heading (h1): none when a Hero with a title
// draws it, else the first Heading with words, wherever it is on the page. content: the
// page's blocks.
export function mainHeading(content) {
  const blocks = [...everyBlock(content)];
  if (blocks.some((block) => block.type === "Hero" && String(block.props?.title || "").trim())) return null;
  return blocks.find((block) => block.type === "Heading" && String(block.props?.text || "").trim()) || null;
}

let counter = 0;
// An id for a new block, in the editor's own style: "Hero-k3j2x9".
export function blockId(type) {
  counter += 1;
  return `${type}-${Date.now().toString(36)}${counter.toString(36)}`;
}

function block(type, props) {
  return { type, props: { id: blockId(type), ...props } };
}

function page(...content) {
  return { schema_version: SCHEMA_VERSION, content, root: { props: {} } };
}

// The pages a new site starts with: Home, Services, About, Contact.
// starterPages(answers, start) builds them from the guided start's answers and the business's
// own details (see starterFromAnswers). starterPages(businessName), the older way, still
// works: it is the same build with only the name known. (It used to give ready-made pages
// with a made-up review and opening hours, which a site must never show.)
export function starterPages(answers, start) {
  if (answers && typeof answers === "object") return starterFromAnswers(answers, start);
  return starterFromAnswers({}, { business: { name: typeof answers === "string" ? answers : "" } });
}

// The towns a site names, as given: trimmed, no blanks, no repeats (in any case).
function townList(towns) {
  const seen = new Set();
  const list = [];
  for (const town of Array.isArray(towns) ? towns : []) {
    const name = String(town ?? "").split(/\s+/).filter(Boolean).join(" ");
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      list.push(name);
    }
  }
  return list;
}

// Where the picked job photos go on the home page. photos: the picked ones, in the order
// picked, each { id, job_id, kind, image } with image the photo's id in the site's collection
// once it has been copied there (none before that).
// - hero: the first after photo
// - pairs: a before and an after photo of the same job, for a Before and after block
// - gallery: the rest, for a Gallery block
// A photo with no image yet still decides which blocks there are; it just is not in them.
export function photoPlan(photos) {
  const list = (Array.isArray(photos) ? photos : []).filter((photo) => photo && typeof photo === "object");
  const hero = list.find((photo) => photo.kind === "after") || null;
  const pairs = [];
  const paired = new Set();
  for (const before of list.filter((photo) => photo.kind === "before")) {
    const after = list.find((photo) => photo.kind === "after" && photo.job_id === before.job_id && !paired.has(photo));
    if (!after || before.job_id === undefined || before.job_id === null) continue;
    paired.add(before).add(after);
    pairs.push({ before, after });
  }
  const gallery = list.filter((photo) => !paired.has(photo) && photo !== hero);
  return { hero, pairs, gallery };
}

// "Plumbing in Omaha", or the business's name when there is no trade or no town.
function heroTitle(trade, towns, name) {
  if (trade && towns.length) return `${trade} in ${towns[0]}`;
  return name || trade || "Welcome";
}

// "Bellevue, Omaha and Papillion"
export function andList(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

// What search engines say under the site's name: "Plumbing in Omaha and Bellevue. Call
// (402) 555-0101 or ask for a quote online." Only what is known is said, and it is kept
// to the 300 characters a site's description may have.
export function starterDescription({ trade, towns, phone }) {
  const where = towns.length ? andList(towns) : "";
  const parts = [];
  if (trade && where) parts.push(`${trade} in ${where}.`);
  else if (trade) parts.push(`${trade}.`);
  else if (where) parts.push(`Serving ${where}.`);
  parts.push(phone ? `Call ${phone} or ask for a quote online.` : "Ask for a quote online.");
  const text = parts.join(" ");
  if (text.length <= 300) return text;
  return `${text.slice(0, 299).replace(/\s+\S*$/, "")}…`;
}

// The guided start's site, from the owner's answers and the business's own details. Nothing
// is made up: a fact the business has not given (hours, towns, a license) leaves its block
// out, or empty for the owner to fill in, which the live site does not show.
// answers: { trade, towns, emergency, line, photos } (photos: see photoPlan).
// start: what GET /api/site/start-info answered: { business, services, service_types }.
function starterFromAnswers(answers, start) {
  const business = start?.business || {};
  const copy = tradeCopy(answers.trade);
  const trade = tradeName(answers.trade);
  const towns = townList(answers.towns);
  const name = String(business.name || "").trim();
  const line = String(answers.line || "").split(/\s+/).filter(Boolean).join(" ");
  const hasHours = Boolean(business.hours && Object.values(business.hours).some((day) => Array.isArray(day) && day.length));
  const plan = photoPlan(answers.photos);
  const image = (photo) => (photo && typeof photo.image === "string" ? photo.image : "");

  // Services: the price book's, else the business's service types, else examples for the trade.
  const priceBook = Array.isArray(start?.services) && start.services.length > 0;
  const types = (Array.isArray(start?.service_types) ? start.service_types : [])
    .map((type) => String(type ?? "").trim())
    .filter(Boolean)
    .slice(0, 12);
  const services = (columns, title, intro) =>
    priceBook
      ? block("Services", { title, intro, source: "pricebook", items: [], columns })
      : block("Services", {
          title,
          intro,
          source: "custom",
          items: types.length ? types.map((type) => ({ name: type, description: "" })) : copy.services.map((item) => ({ ...item })),
          columns,
        });
  // Hours from Business details. Emergency calls show in the same block, even with no hours.
  const hours = () =>
    block("Hours", { title: "Opening hours", source: "business", custom: "", show_open_now: "yes", emergency_note: "" });
  const showHours = hasHours || Boolean(answers.emergency);
  const area = () => block("ServiceArea", { title: "Towns we serve", intro: "", source: "business", towns: [], maps_link: "no" });
  const license = String(business.license_text || "").trim();
  // Its hours and towns lines are left empty: the Opening hours and Towns we serve blocks show
  // them, from Business details. Phone and email come from the site's settings.
  const contact = () =>
    block("Contact", { title: "Get in touch", text: "Call, email, or send a request and we will get back to you.", hours: "", area: "" });

  const photoBlocks = [];
  if (plan.pairs.length) {
    const items = plan.pairs
      .filter(({ before, after }) => image(before) && image(after))
      .map(({ before, after }) => ({ before: image(before), after: image(after), caption: "" }));
    photoBlocks.push(block("BeforeAfter", { title: "Before and after", items }));
  }
  if (plan.gallery.length) {
    const items = plan.gallery.filter(image).map((photo) => ({ image: image(photo), caption: "" }));
    photoBlocks.push(block("Gallery", { title: "Our work", items, columns: 3 }));
  }

  const home = [
    block("Hero", {
      title: heroTitle(trade, towns, name),
      text: line,
      buttonLabel: "Get a quote",
      action: "request",
      href: "",
      page: "",
      align: "center",
      tone: "brand",
      image: image(plan.hero),
    }),
    services(3, "What we do", copy.hero),
    block("Features", { title: "Why people choose us", items: copy.reasons.map((item) => ({ ...item })) }),
    ...photoBlocks,
    ...(showHours ? [hours()] : []),
    ...(towns.length ? [area()] : []),
    ...(license ? [block("Credentials", { title: "License and insurance", items: [{ label: "", text: license }] })] : []),
    block("Faq", { title: "Common questions", items: copy.faq.map((item) => ({ ...item })) }),
    contact(),
    block("RequestQuote", {
      title: "Ready to get started?",
      text: "Send us a few details and we will be in touch.",
      buttonLabel: "Get a quote",
    }),
  ];

  return [
    { title: "Home", data: page(...home) },
    {
      title: "Services",
      data: page(block("Heading", { text: "Our services", level: 2, align: "left" }), services(2, "", "")),
    },
    {
      title: "About",
      data: page(
        block("Heading", { text: name ? `About ${name}` : "About us", level: 2, align: "left" }),
        // The owner's own words, or nothing: the editor asks for them, the live site shows none.
        block("Text", { html: line ? textToHtml(line) : "", align: "left", size: "normal" }),
      ),
    },
    {
      title: "Contact",
      data: page(
        contact(),
        ...(showHours ? [hours()] : []),
        ...(towns.length ? [area()] : []),
      ),
    },
  ];
}

// Why a page of the website editor did not load, and what Try again should do.
// failure: { status, message } from the failed request; status is missing when no answer
// came. Only no answer or a fault on the server is worth the same request again. Anything
// else (the page was deleted in another tab, say) needs the site read again, which also
// moves the editor to a page that is still there.
export const EDITOR_NO_ANSWER = "Check your connection, then try again. Nothing you built is lost.";
export function editorLoadFailure(failure) {
  const status = failure?.status;
  if (!status || status >= 500) return { hint: EDITOR_NO_ANSWER, reloadSite: false };
  return { hint: failure.message || "This page is not there any more.", reloadSite: true };
}
