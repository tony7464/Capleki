import ErrorMessage from "./ErrorMessage";
import { Button } from "./ui/Button";

// Why a page did not load, with a button to ask again. The page keeps its header above it.
// retrying: a new try is on its way, so the button says so and waits.
export default function TryAgain({ error, onRetry, retrying = false }) {
  if (!error) return null;
  return (
    <div className="space-y-3">
      <ErrorMessage error={error} />
      <Button variant="secondary" disabled={retrying} onClick={onRetry}>
        {retrying ? "Trying…" : "Try again"}
      </Button>
    </div>
  );
}
