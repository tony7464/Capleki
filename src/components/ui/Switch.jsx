import { useId } from "react";
import { cx } from "./styles";

// An on/off switch with a label and an optional description beside it. The switch looks
// 24px tall; an unseen area above and below it makes the place to tap 44px, for thumbs.
export function Switch({ checked, onChange, label, description, disabled = false }) {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p id={labelId} className="text-sm font-medium text-fg">{label}</p>
        {description && <p id={descriptionId} className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descriptionId : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-55",
          "before:absolute before:inset-x-0 before:-inset-y-2.5",
          // Off is a solid track at 3:1 against the card, so it does not vanish in dark mode.
          checked ? "bg-primary" : "bg-field-border",
        )}
      >
        <span
          aria-hidden="true"
          className={cx(
            // A light thumb in both themes: it stands out on the off track and on the violet.
            "inline-block h-5 w-5 rounded-full bg-white shadow-card transition-transform",
            checked ? "translate-x-5.5" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}
