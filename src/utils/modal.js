// How a pop-up (components/ui/Modal.jsx) decides to close. Kept here, away from the
// drawing, so the rules can be tested without a browser.

// A press or click on the dialog element itself, not on anything inside it, is on the dark
// area around the pop-up.
export function onBackdrop(event) {
  return event.target === event.currentTarget;
}

// A click closes the pop-up only when the press also started on the dark area. Pressing in
// a text box, dragging to select and letting go outside ends as a "click" on the dialog too,
// and that must not close it.
export function isBackdropClick(event, pressStartedOnBackdrop) {
  return Boolean(pressStartedOnBackdrop) && onBackdrop(event);
}

const NOT_TYPING = ["file", "search", "button", "submit", "reset", "hidden", "range"];

// Whether a change to this control means the person has put something into a form:
// a text box, a choice, a tick box. Search boxes and photo pickers do not count, and
// neither does a box that only looks things up (the client picker).
export function isFormEntry(target) {
  const tag = String(target?.tagName || "").toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag !== "input") return false;
  const says = (name) => String(target.getAttribute?.(name) || "").toLowerCase();
  if (says("inputmode") === "search" || says("role") === "combobox" || says("role") === "searchbox") return false;
  return !NOT_TYPING.includes(String(target.type || "text").toLowerCase());
}

// What a click outside, or Escape, does: "close", or "ask" first when something typed would
// be lost. dirty is what the form says (true or false); when the form says nothing, typed
// (something was entered since the pop-up opened) decides.
export function closeStep({ dirty, typed }) {
  const unsaved = dirty === undefined || dirty === null ? Boolean(typed) : Boolean(dirty);
  return unsaved ? "ask" : "close";
}

// Open the dialog, and keep it open for as long as the pop-up is on the page. Returns the
// undo, for when the pop-up is taken away.
// A browser can close a dialog by itself: Chrome lets Escape be held back once, and a
// second Escape closes the dialog whatever the page says. The app would still think the
// pop-up is open, with nothing on screen and no way to open it again. So when the dialog
// closes while it is still wanted, it is opened again, with what was typed still in it.
export function holdOpen(dialog) {
  let wanted = true;
  const reopen = () => {
    if (wanted && !dialog.open) dialog.showModal();
  };
  if (!dialog.open) dialog.showModal();
  dialog.addEventListener("close", reopen);
  return () => {
    wanted = false;
    dialog.removeEventListener("close", reopen);
    dialog.close();
  };
}
