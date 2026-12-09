import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { backGuard, leaveDesk, linkBeingFollowed, warnBeforeUnload } from "../utils/leaveGuard";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";

// Put this inside an editor while it has unsaved changes (when = true). Every way out of
// the page then asks "Leave without saving?" first:
// - a tap on any link in the app (a tab, the Back link, a link in the page);
// - the browser's or the phone's Back and Forward buttons;
// - Log out and the company switcher, which ask through leaveDesk.mayLeave().
// Closing or reloading the tab brings up the browser's own warning.
// Moves the page makes itself after a save are not stopped.
export default function LeaveGuard({ when, what = "changes" }) {
  const navigate = useNavigate();
  // What is waiting for an answer: { to } a link, { delta } a Back or Forward press, or
  // { answer } a menu button.
  const [held, setHeld] = useState(null);
  // A menu button still waiting for its answer, so it is never left waiting for good.
  const waiting = useRef(null);

  useEffect(() => {
    if (!when) return undefined;
    function onClick(event) {
      const to = linkBeingFollowed(event, window.location);
      if (!to) return;
      // Before the router sees it: stop the move and ask.
      event.preventDefault();
      event.stopPropagation();
      setHeld({ to });
    }
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", warnBeforeUnload);
    const releaseBack = backGuard.hold((delta) => setHeld({ delta }));
    const releaseDesk = leaveDesk.hold((answer) => {
      waiting.current = answer;
      setHeld({ answer });
    });
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", warnBeforeUnload);
      releaseBack();
      releaseDesk();
      // Saved while Log out was asking: there is nothing to lose now, but they were not
      // asked again, so the answer is to stay.
      waiting.current?.(false);
      waiting.current = null;
      // Saved, or the editor is gone: a link held from before must not ask again later.
      setHeld(null);
    };
  }, [when]);

  if (!held || !when) return null;

  function stay() {
    waiting.current = null;
    held.answer?.(false);
    setHeld(null);
  }

  function leave() {
    if (held.to) navigate(held.to);
    else if (held.delta) backGuard.leave(held.delta);
    else {
      // Log out, or a switch of company that reloads the page: they chose to go, so the
      // browser's own warning must not ask a second time.
      window.removeEventListener("beforeunload", warnBeforeUnload);
      waiting.current = null;
      setHeld(null);
      held.answer(true);
    }
  }

  return (
    <Modal title="Leave without saving?" onClose={stay} size="sm" dirty={false}>
      <p className="text-sm text-muted">Your {what} are not saved yet. If you leave now they are lost.</p>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="danger-outline" className="min-h-11" onClick={leave}>
          Leave without saving
        </Button>
        <Button className="min-h-11" autoFocus onClick={stay}>
          Keep editing
        </Button>
      </div>
    </Modal>
  );
}
