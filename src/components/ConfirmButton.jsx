import { useState } from "react";
import ErrorMessage from "./ErrorMessage";
import { Button } from "./ui/Button";
import { Alert } from "./ui/Feedback";

// A two-step button for actions that cannot be undone, like replacing a calendar link.
// variant and className style the first button (a quiet text button unless told). disabled
// holds the first button back. row: for a row of buttons, where the question takes a line
// of its own. confirmVariant styles the second button: solid red unless the action removes
// or replaces nothing (like making a first calendar link).
export default function ConfirmButton({
  label,
  confirmLabel,
  busyLabel,
  warning,
  onConfirm,
  variant = "ghost",
  className = "-ml-3",
  disabled = false,
  row = false,
  confirmVariant = "danger",
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setConfirming(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <Button variant={variant} size="sm" className={className} disabled={disabled} onClick={() => setConfirming(true)}>
        {label}
      </Button>
    );
  }

  return (
    <div className={row ? "basis-full space-y-3" : "space-y-3"}>
      {warning && <Alert tone="warning">{warning}</Alert>}
      {/* The same order as every delete: Cancel, then the button that does it. */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
          Cancel
        </Button>
        <Button variant={confirmVariant} size="sm" onClick={confirm} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
      <ErrorMessage error={error} />
    </div>
  );
}
