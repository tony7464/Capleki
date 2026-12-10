// Plain rules for the landing page, so they can be tested without a browser.

// The width from which the landing page loads its 3D scene, the same as the login screen.
export const SCENE_QUERY = "(min-width: 1024px)";

// Whether to load the 3D scene (a large download): only on a wide screen, and not when the
// visitor asked their browser to save data. wide: whether SCENE_QUERY matches.
// nav: the browser's navigator, or nothing.
export function wantsScene(wide, nav) {
  return Boolean(wide) && !nav?.connection?.saveData;
}
