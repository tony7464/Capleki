import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { ChevronLeftIcon, ChevronRightIcon } from "../../components/ui/Icons";
import { Modal } from "../../components/ui/Modal";
import { GUIDES_TITLE, guidesFor } from "../guides";

// The "How to" drawer: short guides (guides.js), one open at a time. From the lg breakpoint
// up it is a narrow panel at the right, so the editor stays in view while the owner follows
// the steps. domain: whether own web addresses are switched on (its guide shows only then).
export default function GuidesDrawer({ domain, onClose }) {
  const [open, setOpen] = useState(null);
  const guide = guidesFor({ domain }).find((entry) => entry.key === open);
  return (
    <Modal title={guide ? guide.title : GUIDES_TITLE} onClose={onClose} size="md" seeThrough focusField={false}>
      <GuidesBody domain={domain} open={open} onOpen={setOpen} />
    </Modal>
  );
}

// What is inside the drawer: the list of guides, or the steps of the one open (open: its key).
export function GuidesBody({ domain, open, onOpen }) {
  const guides = guidesFor({ domain });
  const guide = guides.find((entry) => entry.key === open);
  if (guide) {
    return (
      <div className="space-y-4">
        <ol className="list-decimal space-y-2 pl-5 text-base text-fg md:text-sm">
          {guide.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <Button variant="ghost" size="sm" onClick={() => onOpen(null)}>
          <ChevronLeftIcon /> All guides
        </Button>
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {guides.map((entry) => (
        <li key={entry.key}>
          <button
            type="button"
            onClick={() => onOpen(entry.key)}
            className="tap-target flex w-full items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 text-left text-sm font-medium text-fg hover:bg-surface-2"
          >
            <span className="flex-1">{entry.title}</span>
            <span className="shrink-0 text-xs text-muted">{entry.steps.length} steps</span>
            <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted" />
          </button>
        </li>
      ))}
    </ul>
  );
}
