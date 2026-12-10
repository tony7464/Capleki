// The "Get your site ready" list (Checklist.jsx): its words, and how the server's answer
// (GET /api/site/checklist) and this browser's "shared" mark become the rows shown.

import { SEARCH_PANEL } from "../seo.js";
import { browserStorage } from "./tour.js";

export const CHECKLIST_TITLE = "Get your site ready";
export const CHECKLIST_BUTTON = "Get ready";
export const ALL_DONE = "All set. Your site has what customers look for.";
export const REVIEWS_NOTE = "Use words your customers really said, with their OK.";
export const NO_REVIEWS_BLOCK = "This page has no Reviews block yet. Drag one in from the block list, under Words and lists.";
export const COPIED = "Link copied. Paste it in a text, an email or a post.";
export const NOT_COPIED = "The link could not be copied. Here it is:";
export const PUBLISH_FIRST = "Publish first, so the link works.";
export const LINK_DOWN = "Support took your site down, so the link does not work right now.";
// Photos and reviews count on the live site only (the server's checklist).
export const COUNTS_LIVE = "Counts once it is published.";

// Each item's words and what its one button does (Checklist.jsx carries it out), in the
// order shown. "shared" is this browser's own: the server cannot know it. live: counted on
// the live site only, so the row says so until it is done.
export const ITEMS = {
  phone: { label: "Add your phone number", button: "Open Site settings", action: "site" },
  photos: { label: "Add 3 photos of your work", button: "Open Photos", action: "photos", live: true },
  hours: { label: "Add your opening hours", button: "Open Business details", action: "business" },
  towns: { label: "Add the towns you work in", button: "Open Business details", action: "business" },
  description: { label: "Write a short description for Google", button: `Open ${SEARCH_PANEL}`, action: "page" },
  published: { label: "Publish your site", button: "Publish", action: "publish" },
  reviews: { label: "Add real reviews from customers", button: "Go to Reviews", action: "reviews", note: REVIEWS_NOTE, live: true },
  // Opens the domain wizard (DomainWizard.jsx).
  domain: { label: "Connect your own web address", button: "Set it up", action: "domain" },
  shared: { label: "Share your site link", button: "Copy link", action: "copy" },
};

export const SHARED_KEY = "capleki.site.shared";

export function sharedBefore(storage = browserStorage()) {
  try {
    return storage?.getItem(SHARED_KEY) === "yes";
  } catch {
    return false;
  }
}

export function markShared(storage = browserStorage()) {
  try {
    storage?.setItem(SHARED_KEY, "yes");
  } catch {
    // Not kept: the item shows as not done next time.
  }
}

// The rows to show: the server's items it knows the words for, in its order, then "shared".
// items: [{ key, done }]. shared: whether the link was copied in this browser.
export function checklistRows(items, shared) {
  const known = (items || []).filter((item) => ITEMS[item.key] && item.key !== "shared");
  return [...known, { key: "shared", done: Boolean(shared) }].map((item) => ({ ...ITEMS[item.key], key: item.key, done: Boolean(item.done) }));
}

// "4 of 9": how many of the rows shown are done. Only the rows shown count, so with the own
// web address switched off there are 8.
export function countLabel(rows) {
  return `${rows.filter((row) => row.done).length} of ${rows.length}`;
}

export function allDone(rows) {
  return rows.length > 0 && rows.every((row) => row.done);
}

// The first block of this type on a page as the editor holds it (blocks inside columns too),
// or null. content: the page's blocks.
export function findBlock(content, type) {
  for (const block of Array.isArray(content) ? content : []) {
    if (!block || typeof block !== "object") continue;
    if (block.type === type) return block;
    for (const value of Object.values(block.props || {})) {
      if (Array.isArray(value) && value.some((entry) => entry && typeof entry === "object" && entry.type)) {
        const found = findBlock(value, type);
        if (found) return found;
      }
    }
  }
  return null;
}

// Below this width the editor (Puck 0.24) shows one side panel at a time, and hides both as
// it opens.
export const NARROW_EDITOR = "(max-width: 637px)";

export function narrowEditor(win = globalThis.window) {
  try {
    return Boolean(win?.matchMedia?.(NARROW_EDITOR).matches);
  } catch {
    return false;
  }
}

// What to tell the editor to open its side panel on a block (selector), or on Search and
// sharing (null). On a phone the block list is closed too, so the two do not cover the page.
export function panelUi(selector, narrow) {
  return { itemSelector: selector, rightSideBarVisible: true, ...(narrow ? { leftSideBarVisible: false } : {}) };
}

// Opening Search and sharing on a page the editor has yet to open. The editor starts afresh
// on it, and on a phone hides its side panels as it opens; so the panel is opened once the
// new editor hands over its controls (ready), just after it has finished opening (later).
export function panelOpener(later = (step) => setTimeout(step, 0)) {
  let waiting = false;
  return {
    wait() {
      waiting = true;
    },
    cancel() {
      waiting = false;
    },
    // getPuck: the new editor's controls. True when the panel was waiting to open.
    ready(getPuck, narrow) {
      if (!waiting || !getPuck) return false;
      waiting = false;
      later(() => getPuck().dispatch({ type: "setUi", ui: panelUi(null, narrow) }));
      return true;
    },
  };
}
