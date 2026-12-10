import { useRef, useState } from "react";
import { Button } from "./ui/Button";
import { XIcon } from "./ui/Icons";
import { ROW_ICON_BUTTON } from "./ui/styles";

// The X that takes an item off a list (a checklist step, a material). The first tap only
// asks: Remove or Keep, so a slip of the thumb next to the pencil never deletes anything.
// label: what the X is read out as ("Remove primer"). onRemove: does the removing.
export default function RemoveItemButton({ label, busy = false, onRemove }) {
  const [asking, setAsking] = useState(false);
  // Set when Keep (or Escape) puts the X back, so keyboard focus goes back to the X
  // instead of falling to the top of the page.
  const refocus = useRef(false);

  function keep() {
    refocus.current = true;
    setAsking(false);
  }

  if (asking) {
    return (
      <span
        className="flex shrink-0 items-center gap-1 pointer-coarse:gap-2"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            keep();
          }
        }}
      >
        {/* Focus lands on Keep, the safe choice, so the keyboard is not left at the top of the page.
            Keep comes first and Remove is solid red, the same order as every delete. */}
        <Button variant="ghost" size="sm" autoFocus onClick={keep}>
          Keep
        </Button>
        <Button
          variant="danger"
          size="sm"
          disabled={busy}
          aria-label={label}
          onClick={() => {
            setAsking(false);
            onRemove();
          }}
        >
          Remove
        </Button>
      </span>
    );
  }

  return (
    <button
      type="button"
      ref={(node) => {
        if (node && refocus.current) {
          refocus.current = false;
          node.focus();
        }
      }}
      onClick={() => setAsking(true)}
      disabled={busy}
      aria-label={label}
      className={ROW_ICON_BUTTON}
    >
      <XIcon className="h-4 w-4" />
    </button>
  );
}
