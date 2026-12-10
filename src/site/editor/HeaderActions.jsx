import { createUsePuck, useGetPuck } from "@puckeditor/core";
import { useContext, useEffect } from "react";
import { Button } from "../../components/ui/Button";
import { ActionsContext } from "./actionsContext";
import LiveState from "./LiveState";

const STATUS_TEXT = {
  saved: "All changes saved",
  unsaved: "Saving soon…",
  saving: "Saving…",
  // The server could not be reached: the save engine tries again on its own.
  retrying: "Not saved yet. Trying again…",
  error: "Could not save",
};

const usePuck = createUsePuck();

// The buttons in the editor's own top bar. The editor is given one component for them that
// never changes, so the buttons stay put while what they show (read from ActionsContext) changes.
export default function HeaderActions() {
  const { status, busy, site, lookOnly, preview, publish, onViewport, openLook, onPuck } = useContext(ActionsContext);
  // The size the page is shown at (Phone, Tablet or Computer), told to the editor page so it is kept.
  const width = usePuck((state) => state.appState.ui.viewports.current.width);
  useEffect(() => onViewport?.(width), [width, onViewport]);
  // The editor's own controls, handed to the editor page for the checklist's buttons (picking
  // a block, opening Page settings), which are outside the editor.
  const getPuck = useGetPuck();
  useEffect(() => onPuck?.(getPuck), [getPuck, onPuck]);
  // The editor keeps its top bar on one line from 638 px up. Below 1024 px that line is too
  // short for the save status, the pill and both buttons, so they may take two lines there
  // instead of running off the edge. From 1024 px up there is room, and they stay on one.
  return (
    <div className="flex items-center justify-end gap-x-4 gap-y-2 max-lg:flex-wrap">
      <span className="text-xs text-muted" role="status">{STATUS_TEXT[status]}</span>
      <LiveState site={site} status={status} />
      {/* The whole site's colors, letters and shapes (LookDialog.jsx). */}
      <Button variant="secondary" size="sm" onClick={openLook} disabled={lookOnly}>Look</Button>
      <Button variant="secondary" size="sm" onClick={preview}>Preview</Button>
      {/* Nothing to publish: everything is saved and already live. */}
      {/* data-tour: the tour's last bubble points here (tour.js). */}
      <Button size="sm" data-tour="publish" onClick={publish} disabled={busy || site.taken_down || lookOnly || (site.published && !site.has_changes && status === "saved")}>
        {busy ? "Publishing…" : site.taken_down ? "Taken down" : site.published ? (site.has_changes ? "Publish changes" : "Published") : "Publish"}
      </Button>
    </div>
  );
}
