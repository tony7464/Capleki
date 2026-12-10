// The sizes the editor can show a page at, and which one it opens on.
//
// The editor (Puck) draws a button for each size over the page. It opens on the size the
// owner picked last time (kept in this browser), or else on Phone for a narrow window and
// Computer for a wide one.

export const VIEWPORTS = [
  { width: 375, height: "auto", label: "Phone", icon: "Smartphone" },
  { width: 768, height: "auto", label: "Tablet", icon: "Tablet" },
  { width: 1280, height: "auto", label: "Computer", icon: "Monitor" },
];

export const VIEWPORT_KEY = "capleki.site.viewport";
// Narrower than this, the editor opens on Phone.
export const PHONE_BELOW = 1100;

const known = (width) => VIEWPORTS.some((viewport) => viewport.width === width);

// This browser's storage. Some browsers refuse even to hand it over (storage turned off).
function browserStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

// The size to open on: the last one picked in this browser, or one that suits the window.
// storage may be missing or refuse to be read (some private windows): then the window decides.
export function startViewport(storage = browserStorage(), windowWidth = globalThis.innerWidth) {
  try {
    const saved = Number(storage?.getItem(VIEWPORT_KEY));
    if (known(saved)) return saved;
  } catch {
    // Nothing kept: go by the window.
  }
  return windowWidth < PHONE_BELOW ? VIEWPORTS[0].width : VIEWPORTS[2].width;
}

// Keep the size the owner picked, for next time. A size that is not one of ours is not kept.
export function rememberViewport(width, storage = browserStorage()) {
  if (!known(width)) return;
  try {
    storage?.setItem(VIEWPORT_KEY, String(width));
  } catch {
    // Storage is full or turned off: the editor still works, it just forgets.
  }
}

// What the editor is given to open on that size. The editor takes the whole viewports
// part as given, so all of it is here.
export function editorUi(width) {
  return { viewports: { current: { width, height: "auto" }, controlsVisible: true, options: [] } };
}

// The editor's own words we change: Undo and Redo, and the size buttons' hover text.
export const EDITOR_WORDS = {
  "header-undo": "Undo",
  "header-redo": "Redo",
  "viewport-switch": "Show the {label} size",
};
