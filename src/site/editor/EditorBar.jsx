import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ChevronLeftIcon, ClockIcon, ExternalIcon, ImageIcon, MoreIcon, PlusIcon, SettingsIcon } from "../../components/ui/Icons";
import { buttonClass, cx } from "../../components/ui/styles";
import { closeMenuOutside } from "../../utils/modal";
import { addressOf } from "./editorBits";
import { CHECKLIST_BUTTON } from "./checklistItems";
import { GUIDES_TITLE } from "../guides";
import LiveState from "./LiveState";
import { RESULTS_BUTTON } from "./results";
import { AGAIN } from "./tour";

// The bar over the editor: back to the app, the page picker, the tools, and where the site is.
// onDialog(name) opens a dialog; onPage(id) asks to open another page; onLeave runs on the way back to the app.
// ready: "4 of 9" from the checklist, or "" while it is not known. onTour() shows the tour again.
// status is the save status. liveInHeader: the editor is open, and from 638 px up its own top
// bar shows whether the site is live (see HeaderActions.jsx).
export default function EditorBar({ site, page, status, liveInHeader, libraryReady, ready, onDialog, onPage, onLeave, onTour }) {
  const moreMenu = useRef(null);
  // The phone's "More" menu closes on a press outside it and on Escape, like other menus.
  useEffect(() => (moreMenu.current ? closeMenuOutside(document, moreMenu.current) : undefined), []);

  // Everything but the page picker and the editor's own buttons. On a phone they fold into "More".
  const tools = (
    <>
      <Button variant="ghost" size="sm" onClick={() => onDialog("page")}>Page settings</Button>
      <Button variant="ghost" size="sm" onClick={() => onDialog("add")} disabled={site.pages.length >= site.max_pages}>
        <PlusIcon /> Add page
      </Button>
      <Button variant="ghost" size="sm" onClick={() => onDialog("photos")} disabled={!libraryReady}>
        <ImageIcon className="h-4 w-4" /> Photos
      </Button>
      <Button variant="ghost" size="sm" onClick={() => onDialog("site")} disabled={!libraryReady}>
        <SettingsIcon className="h-4 w-4" /> Site settings
      </Button>
      <Button variant="ghost" size="sm" onClick={() => onDialog("history")}>
        <ClockIcon className="h-4 w-4" /> History{site.deleted_pages.length ? ` (${site.deleted_pages.length})` : ""}
      </Button>
      {/* Help: the "Get your site ready" list, the how-to guides, and the tour. */}
      <Button variant="ghost" size="sm" onClick={() => onDialog("checklist")}>
        {CHECKLIST_BUTTON}
        {ready && (
          <Badge tone="primary">
            {ready}
            <span className="sr-only"> done</span>
          </Badge>
        )}
      </Button>
      {/* What the site did: visits, calls tapped, requests and jobs won (ResultsCard.jsx). */}
      <Button variant="ghost" size="sm" onClick={() => onDialog("results")}>{RESULTS_BUTTON}</Button>
      <Button variant="ghost" size="sm" onClick={() => onDialog("guides")}>{GUIDES_TITLE}</Button>
      {onTour && (
        <Button variant="ghost" size="sm" onClick={onTour} title={AGAIN}>
          <span aria-hidden="true" className="hidden md:inline">?</span>
          <span className="md:sr-only">{AGAIN}</span>
        </Button>
      )}
    </>
  );

  return (
    <div className="flex min-h-13 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
      <Link to="/dashboard" onClick={onLeave} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg">
        <ChevronLeftIcon /> App
      </Link>
      <label className="flex items-center gap-2 text-sm">
        <span className="sr-only sm:not-sr-only sm:text-muted">Page</span>
        <select value={page.id} onChange={(event) => onPage(Number(event.target.value))} className="field-sm max-w-44">
          {site.pages.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
              {entry.in_menu ? "" : " (not in menu)"}
            </option>
          ))}
          {/* Deleted and waiting for Publish: shown, but not to be opened. Undo is under History. */}
          {site.deleted_pages.map((entry) => (
            <option key={entry.id} value={entry.id} disabled className="line-through">
              {entry.title} (deleted)
            </option>
          ))}
        </select>
      </label>
      <div className="hidden md:contents">{tools}</div>
      <details ref={moreMenu} className="relative md:hidden">
        <summary className={cx(buttonClass({ variant: "ghost", size: "sm" }), "cursor-pointer list-none")}>
          <MoreIcon className="h-4 w-4" /> More
        </summary>
        {/* Picking one closes the menu: the dialog it opens is on top. */}
        <div
          className="absolute left-0 z-20 mt-1 flex w-52 flex-col items-stretch gap-1 rounded-xl border border-border bg-surface p-2 shadow-pop [&>*]:justify-start"
          onClick={() => moreMenu.current?.removeAttribute("open")}
        >
          {tools}
        </div>
      </details>
      <span className="ml-auto flex flex-wrap items-center gap-2 text-xs text-muted">
        {site.published && (
          <a href={site.url} target="_blank" rel="noreferrer" className={buttonClass({ variant: "ghost", size: "sm" })}>
            <ExternalIcon /> {addressOf(site)}
          </a>
        )}
        {/* The same pill, with the same words, as the editor's top bar. Under 638 px that bar
            hides it behind its menu button, so it shows here instead; and here alone while the
            editor is not open. */}
        <span className={liveInHeader ? "inline-flex min-[638px]:hidden" : "inline-flex"}>
          <LiveState site={site} status={status} />
        </span>
      </span>
    </div>
  );
}
