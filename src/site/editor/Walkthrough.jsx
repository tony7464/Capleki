import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../components/ui/Button";
import { findTarget, markTourSeen, placeBubble, SKIP, TOUR_STEPS } from "./tour";

// The editor's first-visit tour: 4 bubbles, each pointing at a part of the editor (tour.js),
// with "Next" and "Skip tour". Finishing or skipping it is remembered in this browser; the
// "?" button in the editor's bar shows it again. Our own code, no tour library.
// The bubble is drawn over the editor in the app's own theme, so it reads in light and dark.
// onDone() is told when the tour is over.
export default function Walkthrough({ onDone }) {
  const [index, setIndex] = useState(0);
  const [place, setPlace] = useState(null);
  const bubble = useRef(null);
  const next = useRef(null);
  const titleId = useId();
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;

  const finish = useCallback(() => {
    markTourSeen();
    onDone();
  }, [onDone]);

  // Where the step's target is now, and where the bubble goes beside it. Measured again when
  // the window changes size or scrolls, and once more after a moment while the editor settles.
  useLayoutEffect(() => {
    function measure() {
      const target = findTarget(step);
      const box = bubble.current?.getBoundingClientRect();
      const size = { width: box?.width || 320, height: box?.height || 160 };
      setPlace({ target, ...placeBubble(target, size, { width: window.innerWidth, height: window.innerHeight }) });
    }
    measure();
    const again = setTimeout(measure, 300);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(again);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step]);

  // The cursor goes to Next, so Enter moves on. Escape ends the tour. When the tour ends, the
  // cursor goes back where it was before it opened (not lost at the top of the page).
  useEffect(() => {
    next.current?.focus();
  }, [index]);
  useEffect(() => {
    const before = document.activeElement;
    return () => {
      if (before && before !== document.body && before.isConnected && typeof before.focus === "function") before.focus();
    };
  }, []);
  // Tab and Shift+Tab stay on the bubble's two buttons while it is open.
  function keepTab(event) {
    if (event.key !== "Tab") return;
    const buttons = [...(bubble.current?.querySelectorAll("button") || [])];
    if (!buttons.length) return;
    const at = buttons.indexOf(document.activeElement);
    const to = event.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : at === buttons.length - 1 ? 0 : at + 1;
    event.preventDefault();
    buttons[to].focus();
  }
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finish]);

  const target = place?.target;
  return createPortal(
    <>
      {target && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[60] rounded-lg ring-4 ring-primary/70"
          style={{ top: target.top, left: target.left, width: target.width, height: target.height }}
        />
      )}
      <div
        ref={bubble}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={keepTab}
        className="fixed z-[61] w-[min(20rem,calc(100vw-1rem))] rounded-xl border border-border bg-surface p-4 text-fg shadow-pop"
        style={{ top: place?.top ?? 0, left: place?.left ?? 0, visibility: place ? "visible" : "hidden" }}
      >
        <p className="text-xs font-medium text-muted">
          Step {index + 1} of {TOUR_STEPS.length}
        </p>
        <p id={titleId} className="mt-1 text-base text-fg">{step.text}</p>
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={finish}>{SKIP}</Button>
          <Button ref={next} size="sm" onClick={() => (last ? finish() : setIndex(index + 1))}>
            {last ? "Done" : "Next"}
          </Button>
        </div>
      </div>
    </>,
    document.body,
  );
}
