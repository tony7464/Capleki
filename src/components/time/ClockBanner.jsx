import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../../api";
import { useAuth } from "../../context/useAuth";
import { useClockEntry, useMinuteClock } from "../../hooks";
import { isOwner } from "../../utils/roles";
import { clockProblemFor, formatMinutes, liveMinutes, notifyClockChanged, problemShown } from "../../utils/timeEntries";
import { Button } from "../ui/Button";

// The bar itself, drawn from what it is told. jobPath is null when the job is gone
// (deleted), and then there is nothing to open, but Clock out is still there.
// problem: one short line when the last Clock out did not work.
// Not a live region: the minutes change all the time, and a screen reader would read the
// whole bar out again every minute. Only the problem line is announced.
export function ClockBannerView({ entry, jobPath, now, busy, problem, onClockOut }) {
  return (
    <div className="border-b border-success/30 bg-success-soft text-success-soft-fg">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm sm:px-6">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-semibold">On the clock</span> · <span className="tabular-nums">{formatMinutes(liveMinutes(entry, now))}</span>
          <span className="hidden sm:inline"> · {entry.job_label}</span>
        </span>
        {jobPath && (
          <Link to={jobPath} className="font-medium underline underline-offset-2">
            Open job
          </Link>
        )}
        <Button size="sm" variant="secondary" onClick={onClockOut} disabled={busy}>
          {busy ? "Clocking out…" : "Clock out"}
        </Button>
        {problem && (
          <p role="alert" className="w-full font-medium text-danger">
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}

// A bar under the menu while you are clocked in, on every page but that job's own,
// so a forgotten clock-out is hard to miss. The entry comes from the shared what's-new
// check (useClockEntry in hooks.js), which pauses while the page is hidden.
export default function ClockBanner() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { entry, setEntry, refresh } = useClockEntry(pathname);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const now = useMinuteClock(() => Date.now());

  if (!user || !entry) return null;
  const jobPath = entry.job_id ? `${isOwner(user) ? "/jobs" : "/my-jobs"}/${entry.job_id}` : null;
  if (jobPath && pathname === jobPath) return null;

  // Your own open entry, whatever job it is on: it still works when the job was deleted
  // or you were taken off it.
  async function clockOut() {
    setBusy(true);
    setProblem(null);
    try {
      // The entry the bar is showing goes along, so a bar that is a moment old cannot stop
      // a different job's clock.
      await api("/api/me/clock_out", { method: "POST", body: { entry_id: entry.id } });
      setEntry(null);
      notifyClockChanged();
    } catch (error) {
      // Say so: the person must not walk away thinking the clock stopped. The line belongs
      // to one entry, so it does not come back on a later shift.
      setProblem(clockProblemFor(entry, error));
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return <ClockBannerView entry={entry} jobPath={jobPath} now={now} busy={busy} problem={problemShown(problem, entry)} onClockOut={clockOut} />;
}
