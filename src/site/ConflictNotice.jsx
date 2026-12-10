import { useState } from "react";
import { Button } from "../components/ui/Button";
import { Alert } from "../components/ui/Feedback";
import { LOSE_CHANGES } from "./saveConflict";

// Shown when a save was refused because the server holds a newer copy (see saveConflict.js).
// Reload loads that copy. With unsaved changes here, it first asks, since they will be lost.
export default function ConflictNotice({ message, unsaved = false, onReload }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function reload() {
    setBusy(true);
    setFailed(false);
    try {
      // Once it works this notice is gone, so there is nothing left to set.
      await onReload();
    } catch {
      setFailed(true);
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <Alert tone="warning">
      <p>{message}</p>
      {asking && <p className="mt-1 font-medium">{LOSE_CHANGES}</p>}
      {failed && <p className="mt-1">It could not be reloaded just now. Try again in a moment.</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {asking ? (
          <>
            <Button variant="secondary" size="sm" onClick={reload} disabled={busy}>{busy ? "Reloading…" : "Reload and drop my changes"}</Button>
            <Button variant="ghost" size="sm" onClick={() => setAsking(false)} disabled={busy}>Cancel</Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={unsaved ? () => setAsking(true) : reload} disabled={busy}>
            {busy ? "Reloading…" : "Reload"}
          </Button>
        )}
      </div>
    </Alert>
  );
}
