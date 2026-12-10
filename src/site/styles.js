import { contrast, DEFAULT_COLOR, FONTS, readableOn } from "./siteUtils.js";

// The ready-made looks of a website, and the choices the Look dialog offers.
// A look is only a set of values for the site's settings: its color, letters, background,
// corners, room and header. Picking one writes those values in, and settings.style notes
// which one was picked last. Nothing else remembers it, so a look picked and then changed
// a little is simply the owner's own. The words and photos of the pages never change.
// (themeVars in siteUtils.js turns these settings into the site's CSS variables.)

// The settings a look sets. style is the name of the look picked last.
export const LOOK_KEYS = ["style", "color", "font", "mode", "shape", "spacing", "header"];
// The ones the Look dialog has a field for, which shows the server's word on it under that
// field. A refusal of style (the name of the look) has no field: the dialog shows it as its
// general message, so it is never lost.
export const LOOK_FIELDS = LOOK_KEYS.filter((key) => key !== "style");

// The five looks, in the order they are shown. Plain is the look every site had first.
// Friendly has round buttons: the same "rounded" corners as Plain, which are already
// nearly round on a button. There is no rounder corner setting to give it.
export const PRESETS = [
  { id: "plain", label: "Plain", settings: { color: DEFAULT_COLOR, mode: "light", font: "modern", shape: "rounded", spacing: "roomy", header: "left" } },
  { id: "bold", label: "Bold", settings: { color: "#ea580c", mode: "dark", font: "strong", shape: "square", spacing: "snug", header: "left" } },
  { id: "classic", label: "Classic", settings: { color: "#15803d", mode: "light", font: "classic", shape: "soft", spacing: "roomy", header: "center" } },
  { id: "friendly", label: "Friendly", settings: { color: "#0d9488", mode: "light", font: "friendly", shape: "rounded", spacing: "roomy", header: "left" } },
  { id: "sharp", label: "Sharp", settings: { color: "#facc15", mode: "dark", font: "clean", shape: "square", spacing: "snug", header: "left" } },
];

// The fine-tune choices, as [value, words] pairs. The values are the ones the server allows
// (server/site_content.py).
export const LOOK_CHOICES = {
  font: FONTS,
  mode: [
    ["light", "Light"],
    ["dark", "Dark"],
  ],
  shape: [
    ["rounded", "Round"],
    ["soft", "Soft"],
    ["square", "Square"],
  ],
  spacing: [
    ["snug", "Snug"],
    ["roomy", "Roomy"],
  ],
  header: [
    ["left", "Name on the left"],
    ["center", "Name in the middle"],
  ],
};

// Only the look's own settings, out of all of a site's settings.
export function lookOf(settings) {
  return Object.fromEntries(LOOK_KEYS.filter((key) => settings?.[key] !== undefined).map((key) => [key, settings[key]]));
}

// The settings with a look picked: its values written in, and its name noted. With
// keepColor, the site keeps the owner's own color: mine when given, else the color it has.
// An unknown look changes nothing.
export function applyPreset(settings, id, { keepColor = false, mine } = {}) {
  const preset = PRESETS.find((entry) => entry.id === id);
  if (!preset) return settings;
  const { color, ...rest } = preset.settings;
  return { ...settings, ...rest, color: keepColor ? (mine ?? settings.color) : color, style: id };
}

// The look after "Keep my color" is ticked (on) or unticked. Ticked: the owner's own color
// (mine) comes back. Unticked: the color of the look picked last, if one was picked; with
// no look picked there is no other color to go to, so it stays.
export function keepColorChange(look, on, mine) {
  if (on) return mine && look.color !== mine ? { ...look, color: mine } : look;
  const preset = PRESETS.find((entry) => entry.id === look.style);
  return preset ? { ...look, color: preset.settings.color } : look;
}

// Whether the site's color is one the owner chose, rather than one a look brought with it.
// The Look dialog's "Keep my color" box starts ticked for such a color.
export function ownColor(color) {
  const given = String(color || "").toLowerCase();
  return Boolean(given) && !PRESETS.some((preset) => preset.settings.color === given);
}

// Whether words on a button of this color are hard to read, whichever of white and black
// they are. themeVars already uses a darker shade of it for words on the page.
export function hardOnButtons(color) {
  if (!/^#[0-9a-fA-F]{6}$/.test(String(color))) return false;
  return contrast(readableOn(color), color) < 4.5;
}
