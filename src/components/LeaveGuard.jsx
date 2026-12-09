import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { linkBeingFollowed, warnBeforeUnload } from "../utils/leaveGuard";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";

// Put this inside an editor while it has unsaved changes (when = true). A tap on any link
// in the app (a tab, the Back link, a link in the page) then asks "Leave without saving?"
// first, and closing or reloading the tab brings up the browser's own warning.
// Moves the page makes itself after a save are not stopped.
export default function LeaveGuard({ when, what = "changes" }) {
  const navigate = useNavigate();
  const [held, setHeld] = useState(null);

  useEffect(() => {
    if (!when) return undefined;
    function onClick(event) {
      const to = linkBeingFollowed(event, window.location);
      if (!to) return;
      // Before the router sees it: stop the move and ask.
      event.preventDefault();
      event.stopPropagation();
      setHeld(to);
    }
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", warnBeforeUnload);
      // Saved, or the editor is gone: a link held from before must not ask again later.
      setHeld(null);
    };
  }, [when]);

  if (!held || !when) return null;
  return (
    <Modal title="Leave without saving?" onClose={() => setHeld(null)} size="sm" dirty={false}>
      <p className="text-sm text-muted">Your {what} are not saved yet. If you leave now they are lost.</p>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="danger-outline" className="min-h-11" onClick={() => navigate(held)}>
          Leave without saving
        </Button>
        <Button className="min-h-11" autoFocus onClick={() => setHeld(null)}>
          Keep editing
        </Button>
      </div>
    </Modal>
  );
}
