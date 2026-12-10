import { settingOf } from "./blockSchema.js";
import { richWords } from "./richParse.js";

// A page's own search title and words (Page settings), worked out the way the server writes
// them into the page's head (server/routes/site_pages.py describe, server/routes/sites.py
// page_description). The editor's counters and previews use these, and so does the live
// site for the browser tab.

// How much of each goes in the head. More is kept in the page; the counter turns amber.
// The side panel's title when no block is picked, where these are set. Not "Page settings":
// that is the dialog with the page's name and address (PageDialog.jsx).
export const SEARCH_PANEL = "Search and sharing";
export const TITLE_LIMIT = 70;
export const DESCRIPTION_LIMIT = 160;
// A line about a page the owner did not write for search is cut here (page_description).
const OWN_WORDS_LIMIT = 300;
const SUMMARY_LIMIT = 200;

// Text on one line: runs of spaces and line breaks become one space.
export function oneLine(text) {
  return typeof text === "string" ? text.split(/\s+/).filter(Boolean).join(" ") : "";
}

// text cut at a word to at most limit characters, with … when it was cut. The same rule as
// the server's site_content.shorten, counted in characters (an emoji is one).
export function shorten(text, limit) {
  const chars = Array.from(text);
  if (chars.length <= limit) return text;
  const cut = chars.slice(0, limit - 1);
  const atSpace = cut.slice(Math.floor(limit / 2)).includes(" ");
  const kept = atSpace ? cut.slice(0, cut.lastIndexOf(" ")) : cut;
  return kept.join("").replace(/[ ,.;:-]+$/, "") + "…";
}

// "52 of 70", and whether it is over, for the counter under a box.
export function counter(text, limit) {
  const count = Array.from(oneLine(text)).length;
  return { label: `${count} of ${limit}`, over: count > limit };
}

function rootProps(data) {
  const props = data?.root?.props;
  return props && typeof props === "object" ? props : {};
}

// The page's own search title or words as the head has them: one line, cut. "" when none.
export function ownSearchText(data, name) {
  const said = oneLine(rootProps(data)[name]);
  return said ? shorten(said, name === "seo_title" ? TITLE_LIMIT : DESCRIPTION_LIMIT) : "";
}

// The title a page gets when the owner writes none: the business's name on the home page,
// else the page's name beside it.
export function standardTitle({ name, pageTitle, home }) {
  if (home && name) return name;
  return [pageTitle, name].filter(Boolean).join(" · ");
}

// The title in the browser tab and in search results.
export function pageTitle({ data, name, pageTitle: title, home }) {
  return ownSearchText(data, "seo_title") || standardTitle({ name, pageTitle: title, home });
}

// The page's name in a link preview, beside the site's name.
export function shareTitle({ data, name, pageTitle: title, home }) {
  return ownSearchText(data, "seo_title") || (home && name ? name : title || "");
}

// Where a page's first words are, block by block (server: site_content._SUMMARY_PROPS).
const SUMMARY_PROPS = { Hero: ["text"], Text: ["html", "text"], PhotoText: ["html"], RequestQuote: ["text"], Contact: ["text"] };

function isBlock(value) {
  return value && typeof value === "object" && typeof value.type === "string" && value.props && typeof value.props === "object";
}

// Every block of a page, with the ones inside columns.
function* walk(blocks) {
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (!isBlock(block)) continue;
    yield block;
    for (const value of Object.values(block.props)) {
      if (Array.isArray(value) && value.length && value.every(isBlock)) yield* walk(value);
    }
  }
}

function kindOf(type, name) {
  try {
    return settingOf(type, name).kind;
  } catch {
    return "";
  }
}

// A sentence or two of the page's own words. "" when it has none (site_content.page_summary).
export function pageWords(content) {
  for (const block of walk(content)) {
    for (const name of SUMMARY_PROPS[block.type] || []) {
      const value = block.props[name];
      if (typeof value !== "string") continue;
      const text = kindOf(block.type, name) === "richtext" ? richWords(value) : oneLine(value);
      if (text) return shorten(text, SUMMARY_LIMIT);
    }
  }
  return "";
}

// The line under the title in search results: the owner's own words for this page, else
// the site's description on the home page, else the page's own first words.
export function pageDescription({ data, siteDescription, home }) {
  const own = ownSearchText(data, "seo_description");
  if (own) return own;
  const words = pageWords(data?.content);
  const about = oneLine(siteDescription);
  return shorten((home ? about || words : words || about) || "", OWN_WORDS_LIMIT);
}

// The page's photo for link previews: the one picked for it, else its first photo, else none.
export function sharePhoto(data) {
  const picked = rootProps(data).share_image;
  if (typeof picked === "string" && /^[0-9a-f]{32}$/.test(picked)) return picked;
  for (const block of walk(data?.content)) {
    for (const [name, value] of Object.entries(block.props)) {
      if (typeof value === "string" && /^[0-9a-f]{32}$/.test(value) && kindOf(block.type, name) === "image") return value;
      if (Array.isArray(value) && ["list", "images"].includes(kindOf(block.type, name))) {
        const item = value.find((entry) => entry && typeof entry.image === "string" && /^[0-9a-f]{32}$/.test(entry.image));
        if (item) return item.image;
      }
    }
  }
  return "";
}

// The address as Google shows it in green: "capleki.com › site › ann-co".
export function shownAddress(url) {
  return String(url || "")
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "")
    .split("/")
    .filter(Boolean)
    .join(" › ");
}

// Just the web address's name, as a text message shows it: "www.annco.com".
export function shownHost(url) {
  return String(url || "").replace(/^https?:\/\//, "").split("/")[0];
}

// A title made of what the owner saved in Business details, like "Plumbing in Omaha, NE · Ann Co".
// trade: the trade's name ("Plumbing", trades.js tradeName). "" when there is no trade or no
// city: nothing is made up.
export function suggestedTitle({ trade, city, region, name, pageTitle: title, home }) {
  const what = oneLine(trade);
  const town = oneLine(city);
  if (!what || !town) return "";
  const place = [town, oneLine(region)].filter(Boolean).join(", ");
  const line = `${what} in ${place}`;
  return home ? [line, name].filter(Boolean).join(" · ") : [title, line].filter(Boolean).join(" · ");
}
