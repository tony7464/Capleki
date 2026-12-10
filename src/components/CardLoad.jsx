import TryAgain from "./TryAgain";
import { Spinner } from "./ui/Feedback";

// What a card shows until its content is there: one short loading line, or why it did not
// load with Try again. The card keeps its title either way, so the owner knows what failed.
// load: what useRetryAsync gave ({ error, retry, retrying }).
export default function CardLoad({ load, label = "Loading…" }) {
  if (load.error) return <TryAgain error={load.error} onRetry={load.retry} retrying={load.retrying} />;
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted">
      <Spinner className="h-4 w-4" />
      {label}
    </p>
  );
}
