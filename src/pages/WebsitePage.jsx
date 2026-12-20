import { Puck } from "@puckeditor/core";
import "@puckeditor/core/no-external.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { WebsitePlanNotice } from "../components/billing/BillingNotice";
import ErrorMessage from "../components/ErrorMessage";
import Loading from "../components/Loading";
import { Button } from "../components/ui/Button";
import { Alert } from "../components/ui/Feedback";
import { useAuth } from "../context/useAuth";
import ConflictNotice from "../site/ConflictNotice";
import { ifMatch, PAGE_CHANGED } from "../site/saveConflict";
import { businessBlocks, pageCovers } from "../site/hours";
import { buildConfig } from "../site/puckConfig";
import { PhotosContext, SiteContext } from "../site/SiteContext";
import { ActionsContext } from "../site/editor/actionsContext";
import { FieldsWithTip } from "../site/editor/BlockTip";
import { checklistRows, countLabel, findBlock, markShared, narrowEditor, NO_REVIEWS_BLOCK, panelOpener, panelUi, sharedBefore } from "../site/editor/checklistItems";
import EditorBar from "../site/editor/EditorBar";
import EditorDialogs from "../site/editor/EditorDialogs";
import HeaderActions from "../site/editor/HeaderActions";
import GuidedStart from "../site/editor/GuidedStart";
import { PHOTOS_FAILED, PHOTOS_PARTLY, READY_NOTICE } from "../site/editor/guidedBuild";
import StartSite from "../site/editor/StartSite";
import { tourSeen } from "../site/editor/tour";
import { useAutosave } from "../site/editor/useAutosave";
import { usePhotoLibrary } from "../site/editor/usePhotoLibrary";
import { EDITOR_WORDS, editorUi, rememberViewport, startViewport, VIEWPORTS } from "../site/editor/viewports";
import Walkthrough from "../site/editor/Walkthrough";
import { editorLoadFailure, isAppName, upgradePage, withDefaults } from "../site/siteUtils";
import { watchReturn } from "../utils/online";

// The website editor's page: loading the site, starting one, and the drag-and-drop editor
// itself. Its dialogs and bars are in site/editor/.

const PUBLISHED_NOTICE = "Published. Your site is live. It can take up to a minute for visitors to see the changes.";
// For someone who may only look (an admin's support view): the editor shows the pages and changes nothing.
const LOOK_ONLY = { drag: false, duplicate: false, delete: false, edit: false, insert: false };

// Our parts of the editor, each one component that never changes: the buttons in its own top
// bar (HeaderActions.jsx), the block list marked for the tour (editor/tour.js), and the side
// panel with a tip over its fields (BlockTip.jsx).
const EDITOR_PARTS = {
  headerActions: () => <HeaderActions />,
  drawer: ({ children }) => <div data-tour="blocks">{children}</div>,
  fields: FieldsWithTip,
};

// fresh: the site was just built by the guided start ({ photosFailed: false, "some" or "all" }).
// The editor then opens on Phone with a note that nothing is live yet, or that some or all of
// the photos could not be added.
function SiteEditor({ initial, businessName, lookOnly, onDeleted, fresh = null }) {
  const navigate = useNavigate();
  const [site, setSite] = useState(initial);
  const [pageId, setPageId] = useState(initial.pages[0].id);
  // The page's contents, kept with the page they belong to.
  const [loaded, setLoaded] = useState(null);
  // What the live site would have beside the pages: the request form link, the services,
  // and the business details (hours and towns).
  // null until they are known, so a button is not called "nowhere to go" while they load.
  const [extras, setExtras] = useState(null);
  // The page's Hours and ServiceArea blocks as text (hours.js businessBlocks), kept only
  // when they change, so typing elsewhere does not redraw every block. The Contact block
  // reads from it which of its lines they already show.
  const [businessKey, setBusinessKey] = useState("[]");
  const noteBusinessBlocks = useCallback((data) => {
    const key = JSON.stringify(businessBlocks(data?.content));
    setBusinessKey((current) => (current === key ? current : key));
  }, []);
  // Counts up to load the page again and start the editor afresh on it.
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [notice, setNotice] = useState(fresh && !fresh.photosFailed ? READY_NOTICE : null);
  // The first-visit tour (Walkthrough.jsx): on until this browser has seen it. Not for
  // someone who may only look.
  const [tour, setTour] = useState(() => !lookOnly && !tourSeen());
  // The editor's own controls (Puck's getPuck), once it is open: for the checklist's buttons.
  const puckApi = useRef(null);
  // Search and sharing waiting to open on the page the editor is about to open (checklistAction).
  const [opener] = useState(panelOpener);
  const notePuck = useCallback(
    (getPuck) => {
      puckApi.current = getPuck;
      opener.ready(getPuck, narrowEditor());
    },
    [opener],
  );
  // The "Get your site ready" list from the server ({ items } or { failed: true }), and
  // whether the site's link was copied in this browser (the one item the server cannot know).
  const [checklist, setChecklist] = useState(null);
  const [shared, setShared] = useState(sharedBefore);
  // Kept until the owner opens Photos, where the note sends them.
  const [photoNote, setPhotoNote] = useState(fresh?.photosFailed ? (fresh.photosFailed === "some" ? PHOTOS_PARTLY : PHOTOS_FAILED) : null);
  const openDialog = useCallback((name) => {
    if (name === "photos") setPhotoNote(null);
    setDialog(name);
  }, []);
  // The look being tried in the Look dialog, shown on the page behind it; null for the site's own.
  const [lookPreview, setLookPreview] = useState(null);
  // The size the page is shown at (see site/editor/viewports.js). Kept here too, so the
  // editor opens on it again when it starts afresh on another page.
  // A site the guided start just built opens on Phone, where most visitors will see it.
  const [viewport, setViewport] = useState(() => (fresh ? VIEWPORTS[0].width : startViewport()));
  const ui = useMemo(() => editorUi(viewport), [viewport]);
  const pickViewport = useCallback(
    (width) => {
      if (width === viewport) return;
      rememberViewport(width);
      setViewport(width);
    },
    [viewport],
  );
  // Autosave (see site/editor/saveEngine.js). A page that got saved now has changes that are not live yet.
  const { engine: saver, status, conflict } = useAutosave({
    initial,
    send: (pageId, data, revision) => api(`/api/site/pages/${pageId}`, { method: "PATCH", body: { data }, headers: ifMatch(revision) }),
    onSaved: (pageId) =>
      setSite((current) => ({
        ...current,
        has_changes: true,
        pages: current.pages.map((entry) => (entry.id === pageId ? { ...entry, changed: true } : entry)),
      })),
    onProblem: setProblem,
  });
  // The newest revision known for each page: what a save says it was made from.
  const revisions = saver.revisions;
  const flush = saver.flush;

  const page = site.pages.find((entry) => entry.id === pageId) || site.pages[0];

  // A fresh copy of the site from the server: its pages' revisions are noted too.
  const takeSite = useCallback(
    (next) => {
      revisions.learn(next);
      setSite(next);
      return next;
    },
    [revisions],
  );

  const reloadSite = useCallback(async () => takeSite((await api("/api/site")).site), [takeSite]);

  // A load that failed is { failed: true }, never an empty stand-in: an empty one would have
  // the editor say the request form is off or the photos are gone, when neither is true.
  // Once something has loaded, a failed reload keeps it.
  // The same answer as before keeps the same object, so nothing is drawn again for it.
  const reloadExtras = useCallback(() => {
    api("/api/site/preview")
      .then((data) => {
        const next = {
          request_url: data.site.request_url,
          services: data.site.services,
          business: data.site.business || null,
          // For the search title idea in Page settings (editor/SearchPreview.jsx).
          trade: data.site.trade || "",
        };
        setExtras((current) => (current && JSON.stringify(current) === JSON.stringify(next) ? current : next));
      })
      .catch(() => setExtras((current) => (current && !current.failed ? current : { failed: true })));
  }, []);

  useEffect(reloadExtras, [reloadExtras]);
  // Coming back to the editor (say from Business details, opened in another tab by a block's
  // link) loads these again, so hours and towns saved there show without a reload.
  useEffect(() => watchReturn(reloadExtras), [reloadExtras]);

  // The checklist is worked out by the server each time. Asked when the editor opens, when
  // the list opens or a dialog closes (something may be done now), after a Publish or a
  // change to the site's settings, and on coming back to the editor (Business details).
  // A failed ask keeps what was known.
  const loadChecklist = useCallback(() => {
    api("/api/site/checklist")
      .then((data) => setChecklist({ items: data.items }))
      .catch(() => setChecklist((current) => (current?.items ? current : { failed: true })));
  }, []);
  const checkNow = dialog === null || dialog === "checklist";
  useEffect(() => {
    if (checkNow) loadChecklist();
  }, [checkNow, loadChecklist, site.revision, site.published_at, site.published]);
  useEffect(() => watchReturn(loadChecklist), [loadChecklist]);

  // The site's own photos, and the question "which photo?" (see site/editor/usePhotoLibrary.js).
  const photoLibrary = usePhotoLibrary({ open: dialog === "photos", flush });
  const { library, ready: libraryReady, picking, photos } = photoLibrary;

  useEffect(() => {
    let cancelled = false;
    api(`/api/site/pages/${page.id}`)
      .then((got) => {
        if (cancelled) return;
        // Blocks made before formatted text are brought up to date here, in the editor
        // only: the page is not saved (or shown as changed) until the owner edits it.
        const data = upgradePage(got.data);
        revisions.learnPage(got);
        saver.load(page.id, data);
        noteBusinessBlocks(data);
        setLoaded({ id: page.id, data });
      })
      // Kept with why: a missing page is not the connection's fault (see editorLoadFailure).
      .catch((error) => !cancelled && setLoaded({ id: page.id, failed: true, status: error?.status, message: error?.message }));
    return () => {
      cancelled = true;
    };
  }, [page.id, version, revisions, saver, noteBusinessBlocks]);

  // Load the page again and start the editor afresh on it, after something outside the
  // editor changed what it shows (the page's name or address, the menu).
  const restartEditor = useCallback(() => {
    setLoaded(null);
    setVersion((value) => value + 1);
  }, []);

  // After a conflict: load the server's copy of the site and of the page shown, and drop
  // the edits that were set aside. The notice has asked first when there were any.
  const reloadLatest = useCallback(async () => {
    await reloadSite();
    saver.dropHeld();
    restartEditor();
  }, [reloadSite, restartEditor, saver]);

  const handleChange = useCallback(
    (data) => {
      noteBusinessBlocks(data);
      // "Published" was true of what came before this change.
      if (saver.change(page.id, data)) setNotice(null);
    },
    [page.id, saver, noteBusinessBlocks],
  );

  // While a dialog is open, undo and redo belong to its text boxes. The editor listens for
  // those keys on the whole page, and would undo the owner's work behind the dialog instead.
  const dialogOpen = Boolean(dialog || picking);
  useEffect(() => {
    if (!dialogOpen) return undefined;
    const keepFromEditor = (event) => {
      if ((event.ctrlKey || event.metaKey) && ["KeyZ", "KeyY", "KeyI"].includes(event.code)) event.stopPropagation();
    };
    window.addEventListener("keydown", keepFromEditor, true);
    return () => window.removeEventListener("keydown", keepFromEditor, true);
  }, [dialogOpen]);

  // Back to the app: only once everything is saved, like going to another page.
  async function leave(event) {
    if (!saver.unsaved()) return;
    event.preventDefault();
    if (await flush()) navigate("/dashboard");
  }

  // Another page: only once this one is saved, so nothing typed here is lost on the way.
  // True once the editor is on its way to that page.
  async function choosePage(id) {
    if (id === page.id) return false;
    if (!(await flush())) return false;
    setLoaded(null);
    setPageId(id);
    return true;
  }

  async function publish() {
    setBusy(true);
    setNotice(null);
    try {
      if (!(await flush())) return;
      setProblem(null);
      const before = saver.landed();
      takeSite((await api("/api/site/publish", { method: "POST" })).site);
      setNotice(PUBLISHED_NOTICE);
      // A change saved while the publish was on its way is not part of it: ask again, so the button says so.
      if (saver.landed() !== before) await reloadSite();
    } catch (error) {
      setProblem(error.message);
      // If support took the site down meanwhile, show that.
      if (error.data?.code === "site_taken_down") reloadSite().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  // Open the side panel on Search and sharing (no block picked), where the search words are.
  function showPageSettings() {
    puckApi.current?.().dispatch({ type: "setUi", ui: panelUi(null, narrowEditor()) });
  }

  // A checklist item's button (editor/checklistItems.js ITEMS). May answer with a line to show
  // under the item when there is nowhere to go.
  async function checklistAction(action) {
    if (action === "site" || action === "photos" || action === "domain") {
      openDialog(action);
      return null;
    }
    if (action === "publish") {
      setDialog(null);
      await publish();
      return null;
    }
    if (action === "page") {
      // The search words that count are the home page's: go there first, and open Search and
      // sharing once the editor is open on it (a phone hides the side panel as it opens).
      setDialog(null);
      const home = site.pages.find((entry) => entry.slug === "");
      if (home && home.id !== page.id) {
        opener.wait();
        // Not moved (this page could not be saved; the problem shows): nothing to open.
        if (!(await choosePage(home.id))) opener.cancel();
      } else showPageSettings();
      return null;
    }
    if (action === "reviews") {
      const puck = puckApi.current?.();
      const block = findBlock(puck?.appState.data.content, "Reviews");
      const selector = block && puck.getSelectorForId(block.props.id);
      if (!selector) return NO_REVIEWS_BLOCK;
      setDialog(null);
      puck.dispatch({ type: "setUi", ui: panelUi(selector, narrowEditor()) });
      return null;
    }
    return null;
  }

  async function preview() {
    const path = `/website/preview${page.slug ? `/${page.slug}` : ""}`;
    // A new tab, opened at the click (which browsers allow) and pointed at the preview once the page is saved.
    const tab = window.open("about:blank", "_blank");
    const saved = await flush();
    if (!saved) {
      tab?.close();
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.replace(new URL(path, window.location.origin).href);
    } else {
      // The browser would not open a tab: show the preview here. It has a link back to the editor.
      navigate(path);
    }
  }

  const context = useMemo(() => {
    const shown = {
      slug: site.slug,
      // The site's address, for the search and text previews in Page settings.
      url: site.url,
      name: site.settings.name || businessName || "",
      settings: { ...withDefaults(site.settings, businessName), ...lookPreview },
      pages: site.pages.map(({ slug, title, in_menu }) => ({ slug, title, in_menu })),
      request_url: extras?.request_url || null,
      services: extras?.services || [],
      business: extras?.business || null,
      trade: extras?.trade || "",
      images: Object.fromEntries((library?.images || []).map((image) => [image.id, { width: image.width, height: image.height }])),
    };
    return { editing: true, site: shown, covers: pageCovers(JSON.parse(businessKey), shown) };
  }, [site, extras, businessName, library, lookPreview, businessKey]);
  const openLook = useCallback(() => setDialog("look"), []);
  const config = useMemo(() => buildConfig({ pages: site.pages, current: page.slug, lookOnly }), [site.pages, page.slug, lookOnly]);
  const ready = loaded?.id === page.id && Boolean(loaded.data) && Boolean(extras && !extras.failed) && libraryReady;
  const pageFailed = loaded?.id === page.id && loaded.failed;
  const rows = checklist?.items ? checklistRows(checklist.items, shared) : null;
  const loadFailed = pageFailed || extras?.failed || library?.failed;
  const failure = editorLoadFailure(pageFailed ? loaded : null);

  // Try again whatever did not load: the page, the request form and services, the photos.
  function retryLoad() {
    if (extras?.failed) {
      setExtras(null);
      reloadExtras();
    }
    if (library?.failed) photoLibrary.retry();
    if (loaded?.failed) {
      // A page that is not there: read the site again first, so the editor opens one that is.
      if (failure.reloadSite) reloadSite().catch(() => {}).finally(restartEditor);
      else restartEditor();
    }
  }

  return (
    <PhotosContext.Provider value={photos}>
    <div className="flex h-dvh flex-col bg-bg">
      <EditorBar site={site} page={page} status={status} liveInHeader={ready} libraryReady={libraryReady} onDialog={openDialog} onPage={choosePage} onLeave={leave}
        ready={rows ? countLabel(rows) : ""}
        onTour={lookOnly ? undefined : () => setTour(true)}
      />
      <p className="border-b border-border bg-surface-2 px-3 py-2 text-sm text-muted md:hidden">
        Editing works on a phone. A bigger screen is easier for long pages.
      </p>
      {!lookOnly && (
        <div className="px-3 pt-2 empty:hidden">
          <WebsitePlanNotice site={site} />
        </div>
      )}
      {(problem || notice || photoNote || conflict || site.taken_down) && (
        <div className="space-y-2 px-3 pt-2">
          {conflict && <ConflictNotice message={PAGE_CHANGED} unsaved onReload={reloadLatest} />}
          {site.taken_down && (
            <Alert tone="warning">
              Support took this website down. You can keep working on it, but it cannot be published until support allows it again.
            </Alert>
          )}
          {problem && <Alert tone="danger">{problem}</Alert>}
          {photoNote && <Alert tone="warning">{photoNote}</Alert>}
          {notice && !problem && <Alert tone="success">{notice}</Alert>}
        </div>
      )}
      {/* editor-light: Puck has no dark colours, so its area stays light in the dark theme. */}
      <div className="editor-light min-h-0 flex-1 text-fg">
        {ready ? (
          <SiteContext.Provider value={context}>
            <ActionsContext.Provider value={{ status, busy, site, lookOnly, preview, publish, onViewport: pickViewport, openLook, onPuck: notePuck }}>
              <Puck
                key={`${page.id}:${version}`}
                config={config}
                data={loaded.data}
                onChange={handleChange}
                headerTitle={page.title}
                height="100%"
                overrides={EDITOR_PARTS}
                permissions={lookOnly ? LOOK_ONLY : undefined}
                viewports={VIEWPORTS}
                ui={ui}
                dictionary={EDITOR_WORDS}
              />
            </ActionsContext.Provider>
          </SiteContext.Provider>
        ) : loadFailed ? (
          <div className="mx-auto max-w-md px-4 py-16 text-center" role="alert">
            <p className="font-semibold text-fg">This page of the editor could not be loaded.</p>
            <p className="mt-1 text-sm text-muted">{failure.hint}</p>
            <Button className="mt-4" onClick={retryLoad}>Try again</Button>
          </div>
        ) : (
          <Loading label="Loading the page…" />
        )}
      </div>

      <EditorDialogs
        dialog={dialog}
        onClose={() => setDialog(null)}
        onDialog={openDialog}
        onLookPreview={setLookPreview}
        site={site}
        page={page}
        businessName={businessName}
        lookOnly={lookOnly}
        // The request form is on when the editor got its link. Not known yet counts as on,
        // so the phone bar's note never shows by mistake.
        requestForm={!extras || Boolean(extras.failed) || Boolean(extras.request_url)}
        saver={saver}
        photoLibrary={photoLibrary}
        takeSite={takeSite}
        reloadSite={reloadSite}
        reloadExtras={reloadExtras}
        reloadLatest={reloadLatest}
        restartEditor={restartEditor}
        onNotice={setNotice}
        onDeleted={onDeleted}
        openPage={(id) => {
          setLoaded(null);
          setPageId(id);
        }}
        onSearch={() => {
          setDialog(null);
          showPageSettings();
        }}
        checklist={{
          rows,
          failed: Boolean(checklist?.failed),
          onRetry: loadChecklist,
          onAction: checklistAction,
          onShared: () => {
            markShared();
            setShared(true);
          },
          canPublish: !busy && !lookOnly && !site.taken_down,
        }}
      />
      {/* The tour, once the editor is open, so its bubbles have something to point at. */}
      {tour && ready && <Walkthrough onDone={() => setTour(false)} />}
    </div>
    </PhotosContext.Provider>
  );
}

// The owner's website: start one, then build it in the drag-and-drop editor.
export default function WebsitePage() {
  const { user } = useAuth();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [round, setRound] = useState(0);
  // A new site: the guided start, or "Start with a blank site".
  const [blank, setBlank] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api("/api/site")
      .then((data) => !cancelled && setState({ round, ...data }))
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, [round]);

  if (error) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <ErrorMessage error={error} />
      </main>
    );
  }
  if (!state || state.round !== round) return <Loading label="Loading your website…" />;
  // A site with no name of its own goes by the business's, unless that reads as the app's own name.
  const businessName = isAppName(user.business_name) ? "" : user.business_name;
  // GET /api/site answers site: null (not a 404) when the business has no site yet.
  if (!state.site) {
    if (blank) {
      return (
        <StartSite
          suggested={state.suggested_slug}
          businessName={businessName}
          onCreated={(site) => setState({ round, site })}
          onGuided={() => setBlank(false)}
        />
      );
    }
    return (
      <GuidedStart
        onCreated={(site, { photosFailed }) => setState({ round, site, fresh: { photosFailed } })}
        onBlank={() => setBlank(true)}
        onReload={() => setRound((value) => value + 1)}
      />
    );
  }
  return (
    <SiteEditor
      key={state.site.slug + round}
      initial={state.site}
      businessName={businessName}
      lookOnly={Boolean(user.support_view)}
      onDeleted={() => setRound((value) => value + 1)}
      fresh={state.fresh || null}
    />
  );
}
