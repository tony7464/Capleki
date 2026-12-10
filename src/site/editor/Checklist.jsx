import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Alert } from "../../components/ui/Feedback";
import { CheckIcon } from "../../components/ui/Icons";
import { Modal } from "../../components/ui/Modal";
import { buttonClass, cx } from "../../components/ui/styles";
import { BUSINESS_DETAILS } from "../hours";
import { ALL_DONE, allDone, CHECKLIST_TITLE, COPIED, COUNTS_LIVE, countLabel, LINK_DOWN, NOT_COPIED, PUBLISH_FIRST } from "./checklistItems";

// The "Get your site ready" panel: what is done and what is left (checklistItems.js), each item
// with one button to the place that does it.
// rows: checklistRows(), or null while they load. failed: they could not be loaded (onRetry).
// onAction(action) carries out an item's button ("site", "photos", "page", "publish",
// "reviews", "domain"); it may answer with a line to show under that item. onShared() is told the
// link was copied. siteUrl: the live site's address. published: whether it is live (and not
// taken down by support). takenDown: support took it down.
// canPublish: whether Publish may be pressed here.
export default function Checklist({ rows, onClose, ...rest }) {
  return (
    <Modal title={CHECKLIST_TITLE} description={rows ? `${countLabel(rows)} done` : undefined} onClose={onClose} size="md" focusField={false}>
      <ChecklistBody rows={rows} {...rest} />
    </Modal>
  );
}

// What is inside the panel: the items, or why they are not there yet.
export function ChecklistBody({ rows, failed, onRetry, onAction, onShared, siteUrl, published, takenDown = false, canPublish }) {
  const [said, setSaid] = useState({});

  async function press(row) {
    if (row.action === "copy") {
      try {
        await navigator.clipboard.writeText(siteUrl);
        onShared();
        setSaid({ shared: COPIED });
      } catch {
        setSaid({ shared: `${NOT_COPIED} ${siteUrl}` });
      }
      return;
    }
    const answer = await onAction(row.action);
    setSaid(answer ? { [row.key]: answer } : {});
  }

  function action(row) {
    if (row.done) return null;
    const look = cx(buttonClass({ variant: "secondary", size: "sm" }), "shrink-0 max-md:h-11");
    if (row.action === "business") {
      return (
        <a href={BUSINESS_DETAILS} target="_blank" rel="noopener noreferrer" className={look}>
          {row.button}
        </a>
      );
    }
    const off = (row.action === "publish" && !canPublish) || (row.action === "copy" && !published);
    return (
      <Button variant="secondary" size="sm" className="shrink-0 max-md:h-11" onClick={() => press(row)} disabled={off}>
        {row.button}
      </Button>
    );
  }

  if (failed && !rows) {
    return (
      <div className="space-y-3" role="alert">
        <p className="text-sm text-fg">The list could not be loaded.</p>
        <Button variant="secondary" onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  if (!rows) return <p className="text-sm text-muted" role="status">Loading…</p>;
  return (
    <div className="space-y-4">
      {allDone(rows) && <Alert tone="success">{ALL_DONE}</Alert>}
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-wrap items-center gap-3 py-3">
            <span
              aria-hidden="true"
              className={cx(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                row.done ? "border-success bg-success text-success-fg" : "border-border-strong",
              )}
            >
              {row.done && <CheckIcon className="h-4 w-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cx("text-sm font-medium", row.done ? "text-muted" : "text-fg")}>
                {row.label}
                <span className="sr-only">{row.done ? ". Done." : ". Not done yet."}</span>
              </p>
              {row.note && <p className="mt-0.5 text-xs text-muted">{row.note}</p>}
              {row.live && !row.done && <p className="mt-0.5 text-xs text-muted">{COUNTS_LIVE}</p>}
              {row.action === "copy" && !published && !row.done && <p className="mt-0.5 text-xs text-muted">{takenDown ? LINK_DOWN : PUBLISH_FIRST}</p>}
              {said[row.key] && (
                <p className="mt-1 text-xs text-fg [overflow-wrap:anywhere]" role="status">
                  {said[row.key]}
                </p>
              )}
            </div>
            {action(row)}
          </li>
        ))}
      </ul>
    </div>
  );
}
