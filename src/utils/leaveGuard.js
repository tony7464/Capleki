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

// --- Leaving by something that is not a link ----------------------------------------

// Log out and the company switcher are buttons, not links. They ask here first:
// mayLeave() answers true straight away when nothing is unsaved, and otherwise waits for
// the person's answer to "Leave without saving?".
// The editor with unsaved work registers itself with hold(ask): ask(answer) must show
// the question and call answer(true) to leave or answer(false) to stay. hold gives back
// the function that lets go again.
export function createLeaveDesk() {
  let asker = null;
  return {
    hold(ask) {
      asker = ask;
      return () => {
        if (asker === ask) asker = null;
      };
    },
    mayLeave() {
      if (!asker) return Promise.resolve(true);
      return new Promise((answer) => asker(answer));
    },
  };
}

// The one desk of the app: LeaveGuard holds it, the menus ask it.
export const leaveDesk = createLeaveDesk();

// --- The browser's Back and Forward buttons --------------------------------------------

// Back cannot be refused: by the time the page hears of it (a "popstate" event) the
// address has already changed. So while work is unsaved, the guard hears of the move
// before the router does, keeps it from the router, steps straight back to the editor's
// own entry, and then asks. "Leave without saving" makes the same move again and this
// time lets it through. (The router's own blocker works this way too; it only exists for
// the other kind of router.)
//
// How far a move went is read from the position the router keeps in each history entry
// (history.state.idx). A move with no such number is let through unasked.
//
// install(win) once, before the router starts listening, so the guard is always first.
// hold(ask): the editor has unsaved work; ask(delta) must show the question. Gives back
//   the function that lets go again.
// leave(delta): the person chose to leave; make the move they asked for.
export function createBackGuard() {
  let win = null;
  let asker = null;
  // The editor's position in the history.
  let index = null;
  // Set while stepping back to the editor: how far the move that was stopped went.
  let undoing = null;
  let letting = false;

  function onPop(event) {
    if (undoing !== null) {
      const delta = undoing;
      undoing = null;
      // Not back at the editor (the person pressed Back again meanwhile): let the router
      // see where the page really is.
      if (event.state?.idx !== index) return;
      event.stopImmediatePropagation();
      asker?.(delta);
      return;
    }
    if (letting) {
      letting = false;
      return;
    }
    if (!asker) return;
    const to = event.state?.idx;
    if (typeof to !== "number" || typeof index !== "number" || to === index) return;
    event.stopImmediatePropagation();
    undoing = to - index;
    win.history.go(index - to);
  }

  return {
    install(target) {
      if (win || !target?.addEventListener) return;
      win = target;
      win.addEventListener("popstate", onPop, true);
      // A move that left the app altogether never came back as a "popstate". When the
      // browser later brings the page back as it was left, start clean, so a stale
      // "let this one through" does not wave the next Back past unsaved work.
      win.addEventListener("pageshow", (event) => {
        if (!event.persisted) return;
        undoing = null;
        letting = false;
      });
    },
    hold(ask) {
      asker = ask;
      index = win?.history.state?.idx ?? null;
      return () => {
        if (asker === ask) asker = null;
      };
    },
    leave(delta) {
      if (!win) return;
      letting = true;
      win.history.go(delta);
    },
  };
}

// The one guard of the app, installed in main.jsx before the router is drawn.
export const backGuard = createBackGuard();
