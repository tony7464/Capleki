// Leaving a page with unsaved work (a quote or invoice being written). Kept apart from the
// component (components/LeaveGuard.jsx) so the rules can be tested without a browser.

// The in-app address a click is about to open, or null when the click is nothing to stop:
// not a plain left click, not on a link, a link that opens a new tab or another site, a
// download, or a link to the page already open (such as a jump to a heading).
// here: { origin, pathname, search } of the page now (window.location).
export function linkBeingFollowed(event, here) {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target?.closest?.("a[href]");
  if (!link) return null;
  const target = link.getAttribute("target");
  if ((target && target !== "_self") || link.hasAttribute("download")) return null;
  let url;
  try {
    url = new URL(link.getAttribute("href"), `${here.origin}${here.pathname}${here.search || ""}`);
  } catch {
    return null;
  }
  if (url.origin !== here.origin) return null;
  if (url.pathname === here.pathname && url.search === (here.search || "")) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

// For the browser's own "Leave site?" box when the tab is closed or reloaded.
export function warnBeforeUnload(event) {
  event.preventDefault();
  // Older browsers want a value set as well.
  event.returnValue = "";
}
