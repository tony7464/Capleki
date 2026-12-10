import { useState } from "react";
import { Button } from "../components/ui/Button";
import { Switch } from "../components/ui/Switch";
import { serverWords } from "../utils/chat";
import { QUIET_HOURS_MEANING, checkQuietHours, quietHoursChanged, quietHoursDraft, quietHoursWords } from "../utils/quietHours";
import { Alert } from "../components/ui/Feedback";
import { TOUCH_FIELD } from "../components/ui/styles";

// Quiet hours, as a switch and two times: for the business (Settings, the owner) and for
// one group (its details, whoever runs it).
// - saved: { enabled, start, end } as the server has them (start and end may be null).
// - timezone: the business's time zone in words; the times are always on that clock.
// - onSave(body): sends { enabled, start, end } (or { enabled: false }) and resolves when
//   saved, or rejects with the error from api(). Nothing is sent until Save is pressed.
// - what: what goes quiet, for the wording ("your business" or "this group").
// - offWords: what being off means there. For a group it is not "any time": the
//   business's own quiet hours still hold.
// While the form differs from what is saved it says "Not saved yet." beside Save, because
// the switches around it (in Settings) save at once and this one does not.
export function QuietHoursForm({ saved, timezone, onSave, what = "your business", offWords = "Notifications can come at any time.", children }) {
  const [draft, setDraft] = useState(() => quietHoursDraft(saved));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const changed = quietHoursChanged(draft, saved);

  function change(next) {
    setDraft((current) => ({ ...current, ...next }));
    setError("");
    setDone(false);
  }

  async function save(event) {
    event.preventDefault();
    const checked = checkQuietHours(draft);
    if (checked.error) {
      setError(checked.error);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(checked.body);
      setDone(true);
    } catch (err) {
      setError(serverWords(err));
    } finally {
      setBusy(false);
    }
  }

  const now = quietHoursWords(saved);

  return (
    <form onSubmit={save} className="space-y-3">
      <Switch
        checked={draft.enabled}
        onChange={(enabled) => change({ enabled })}
        disabled={busy}
        label="Quiet hours"
        description={now ? `On for ${what}: ${now}.` : `Off for ${what}. ${offWords}`}
      />
      {draft.enabled && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-fg">From</span>
            <input type="time" required value={draft.start} onChange={(event) => change({ start: event.target.value })} className={TOUCH_FIELD} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-fg">Until</span>
            <input type="time" required value={draft.end} onChange={(event) => change({ end: event.target.value })} className={TOUCH_FIELD} />
          </label>
          <p className="col-span-2 text-xs text-muted">
            Times are in {timezone || "your business's time zone"}. An end time earlier than the start runs into the next day.
          </p>
        </div>
      )}
      <p className="text-sm text-muted">{QUIET_HOURS_MEANING}</p>
      {children}
      {error && <Alert tone="danger" inline>{error}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" className="h-11" disabled={busy || !changed}>
          {busy ? "Saving…" : "Save quiet hours"}
        </Button>
        {changed && !busy && <p role="status" className="text-sm font-medium text-warning">Not saved yet.</p>}
        {done && !changed && <p role="status" className="text-sm font-medium text-success">Saved.</p>}
      </div>
    </form>
  );
}
