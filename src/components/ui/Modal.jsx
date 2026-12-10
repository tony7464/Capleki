import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { closeStep, focusFirstField, holdOpen, isBackdropClick, isFormEntry, onBackdrop } from "../../utils/modal";
import { Button } from "./Button";
import { XIcon } from "./Icons";
import { cx } from "./styles";

const SIZES = { sm: "sm:max-w-md", md: "sm:max-w-lg", lg: "sm:max-w-2xl" };

// A native <dialog> opened as a modal: it traps focus, closes on Escape, and sits
// above everything. Render it only while open: {open && <Modal onClose={...} />}.
// On phones it is a bottom sheet; from the sm breakpoint up it is centered.
//
// A click on the dark area, or Escape, closes it. Once something has been typed into it,
// those two ask "Discard changes?" first, so a stray tap does not throw the work away.
// The X and a form's own Cancel button close at once: they are meant.
// dirty: a form can say for itself whether it has unsaved changes (true or false). Left
// out, the pop-up counts anything entered into a text box, choice or tick box.
// focusField: put focus on the first field when it opens. A pop-up that is mostly for
// looking (a photo, with arrow keys to move between photos) turns it off.
// seeThrough: a lighter dark area, and from the lg breakpoint up the pop-up is a narrow panel
// (24rem) at the right, so what is behind it stays in view (the website's Look, which changes
// the page as you pick). Its content should fit that width from lg up.
export function Modal({ title, description, onClose, children, size = "md", dirty, seeThrough = false, focusField = true }) {
  const ref = useRef(null);
  const bodyRef = useRef(null);
  const titleId = useId();
  // Where the press began: only a press that starts on the dark area can close.
  const pressedBackdrop = useRef(false);
  const typed = useRef(false);
  const [asking, setAsking] = useState(false);

  function requestClose() {
    if (closeStep({ dirty, typed: typed.current }) === "ask") setAsking(true);
    else onClose();
  }

  // Opened here, and put back if the browser closes it on its own (a second Escape in Chrome).
  // Once open, focus goes to the first field rather than the Close button (not on touch screens).
  useEffect(() => {
    const undo = holdOpen(ref.current);
    if (!focusField) return undo;
    focusFirstField(bodyRef.current, {
      coarse: window.matchMedia?.("(pointer: coarse)").matches,
      active: document.activeElement,
    });
    return undo;
    // Only when it opens: a change later does not move focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onInput={(event) => {
        if (isFormEntry(event.target)) typed.current = true;
      }}
      onPointerDown={(event) => {
        pressedBackdrop.current = onBackdrop(event);
      }}
      // A click on the dialog element itself (not its content) is a click on the backdrop.
      // Dragging out of a text box ends there too, so the press must have started there.
      onClick={(event) => {
        const close = isBackdropClick(event, pressedBackdrop.current);
        pressedBackdrop.current = false;
        if (close) requestClose();
      }}
      className={cx(
        "mx-0 mb-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-2xl border border-border bg-surface p-0 text-fg shadow-pop",
        seeThrough ? "backdrop:bg-black/20" : "backdrop:bg-black/55 backdrop:backdrop-blur-[2px]",
        "sm:m-auto sm:max-h-[calc(100dvh-4rem)] sm:w-[calc(100%-2rem)] sm:rounded-2xl",
        SIZES[size],
        seeThrough && "lg:mr-4 lg:max-w-sm",
      )}
    >
      <div className="flex max-h-[inherit] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="tap-target -mr-2 -mt-1 rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-fg"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>
        {asking && (
          <div role="alertdialog" aria-label="Discard changes?" className="border-b border-warning/30 bg-warning-soft px-5 py-3 text-warning-soft-fg">
            <p className="text-sm font-medium">Discard changes? What you typed here will be lost.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="secondary" className="min-h-11" autoFocus onClick={() => setAsking(false)}>
                Keep editing
              </Button>
              <Button variant="danger" className="min-h-11" onClick={onClose}>
                Discard
              </Button>
            </div>
          </div>
        )}
        <div ref={bodyRef} className="overflow-y-auto px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}
