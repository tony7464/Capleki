import { useEffect, useState } from "react";
import { createRevisions } from "../saveConflict.js";
import { createSaveEngine } from "./saveEngine.js";

// The editor's autosave, wired to React. The save engine (saveEngine.js) does the work;
// this keeps its status and conflict in state, tells the editor when a page was saved or
// what went wrong, and saves what is waiting when the owner leaves.
//
// initial: the site as first loaded (for the pages' revisions).
// send(pageId, data, revision): saves a page, see saveEngine.js.
// onSaved(pageId), onProblem(words or null): told as saves land or fail.
// These are taken once, when the editor opens, so they must use only what never changes
// (the api, and React's state setters).
export function useAutosave({ initial, send, onSaved, onProblem }) {
  const [status, setStatus] = useState("saved");
  const [conflict, setConflict] = useState(false);
  const [engine] = useState(() =>
    createSaveEngine({
      send,
      revisions: createRevisions(initial),
      on: { status: setStatus, conflict: setConflict, saved: onSaved, problem: onProblem },
    }),
  );

  // Leaving with something unsaved: save it, and warn if the tab is closing first.
  useEffect(() => {
    engine.enter();
    const warn = (event) => {
      if (engine.unsaved()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      engine.leave();
    };
  }, [engine]);

  return { engine, status, conflict };
}
