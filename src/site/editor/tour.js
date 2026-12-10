// The first-visit tour of the website editor (Walkthrough.jsx): its 4 steps, where each one
// points, whether this browser has seen it, and where its bubble goes on the screen.

export const TOUR_STEPS = [
  {
    key: "blocks",
    // The editor's block list (the drawer, marked in WebsitePage.jsx).
    targets: ['[data-tour="blocks"]'],
    text: "Drag a block onto your page, or click it to add it at the end.",
  },
  {
    key: "canvas",
    // The editor's own parts have no names of their own: their class names start like this.
    targets: ['[class*="_PuckCanvas-inner"]', '[class*="_PuckCanvas-root"]'],
    text: "Click any words or photo to change them right on the page.",
  },
  {
    key: "viewports",
    targets: ['[class*="_ViewportControls-actions"]', '[class*="_ViewportControls-"]'],
    text: "Check how your site looks on a phone. Most visitors use one.",
  },
  {
    key: "publish",
    targets: ['[data-tour="publish"]'],
    text: "Your changes save by themselves. Press Publish when you want visitors to see them.",
  },
];

export const TOUR_KEY = "capleki.site.tour";
export const SKIP = "Skip tour";
export const AGAIN = "Show the tour again";

// This browser's storage. Some browsers refuse even to hand it over (storage turned off).
export function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

// Whether the tour was seen (finished or skipped) in this browser. With no storage to ask,
// it counts as seen: a tour that came back on every visit would be worse than none.
export function tourSeen(storage = browserStorage()) {
  try {
    return !storage || storage.getItem(TOUR_KEY) === "seen";
  } catch {
    return true;
  }
}

export function markTourSeen(storage = browserStorage()) {
  try {
    storage?.setItem(TOUR_KEY, "seen");
  } catch {
    // Not kept: it shows again next time, which is fine.
  }
}

// The first of the step's targets that is on the screen: its box, or null when none is (a
// phone hides the block list and the editor's top bar; then the bubble sits in the middle).
export function findTarget(step, doc = globalThis.document) {
  for (const selector of step.targets) {
    const element = doc?.querySelector?.(selector);
    const box = element?.getBoundingClientRect?.();
    if (box && box.width > 0 && box.height > 0) return { top: box.top, left: box.left, width: box.width, height: box.height };
  }
  return null;
}

const GAP = 12;
const EDGE = 8;

// Where the bubble (width x height) goes for a target box, inside a screen of view.width x
// view.height: under the target when it fits, else over it, else beside it (right, then
// left: the block list is a tall column), else inside it near its top (the page itself fills
// most of the screen). Always kept on the screen. With no target it sits in the middle.
// Returns { top, left }.
export function placeBubble(target, bubble, view) {
  const clampLeft = (left) => Math.max(EDGE, Math.min(left, view.width - bubble.width - EDGE));
  const clampTop = (top) => Math.max(EDGE, Math.min(top, view.height - bubble.height - EDGE));
  if (!target) return { top: clampTop((view.height - bubble.height) / 2), left: clampLeft((view.width - bubble.width) / 2) };
  const left = clampLeft(target.left + target.width / 2 - bubble.width / 2);
  const below = target.top + target.height + GAP;
  if (below + bubble.height <= view.height - EDGE) return { top: below, left };
  const above = target.top - GAP - bubble.height;
  if (above >= EDGE) return { top: above, left };
  const top = clampTop(target.top + GAP);
  const right = target.left + target.width + GAP;
  if (right + bubble.width <= view.width - EDGE) return { top, left: right };
  const before = target.left - GAP - bubble.width;
  if (before >= EDGE) return { top, left: before };
  return { top, left };
}
