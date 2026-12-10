import { api } from "../../api";
import HistoryPanel from "../HistoryPanel";
import PhotoLibrary from "../PhotoLibrary";
import AddPageDialog from "./AddPageDialog";
import LookDialog from "./LookDialog";
import PageDialog from "./PageDialog";
import SiteSettingsDialog from "./SiteSettingsDialog";

// The editor's dialogs: the one that is open (dialog: "site", "look", "page", "add", "photos"
// or "history"), and the photo picker when a block or a setting asks for a photo.
// requestForm: whether the business's request form is on (the editor got its link).
// onDialog(name) opens another one in its place. onLookPreview(look or null) shows the look
// being tried in the Look dialog on the page behind it.
// saver: the save engine (useAutosave). photoLibrary: usePhotoLibrary. The rest are the editor's
// own steps: take a fresh copy of the site, read it again, start the editor afresh, open a page.
export default function EditorDialogs({
  dialog,
  onClose,
  onDialog,
  onLookPreview,
  site,
  page,
  businessName,
  lookOnly,
  requestForm,
  saver,
  photoLibrary,
  takeSite,
  reloadSite,
  reloadExtras,
  reloadLatest,
  restartEditor,
  onNotice,
  onDeleted,
  openPage,
}) {
  const { library, ready: libraryReady, picking, changeLibrary, answer } = photoLibrary;
  const flush = saver.flush;
  return (
    <>
      {dialog === "site" && (
        <SiteSettingsDialog
          site={site}
          businessName={businessName}
          requestForm={requestForm}
          onSaved={(next) => {
            onNotice(null);
            takeSite(next);
            reloadExtras();
          }}
          onNotice={onNotice}
          onReload={reloadSite}
          onDeleted={onDeleted}
          onLook={lookOnly ? undefined : () => onDialog("look")}
          onClose={onClose}
        />
      )}
      {/* The look-only view (support) can look but not change the look. */}
      {dialog === "look" && !lookOnly && (
        <LookDialog
          site={site}
          businessName={businessName}
          onPreview={onLookPreview}
          onSaved={(next) => {
            onNotice(null);
            takeSite(next);
          }}
          onReload={reloadSite}
          onClose={onClose}
        />
      )}
      {dialog === "page" && (
        <PageDialog
          site={site}
          page={page}
          saveFirst={flush}
          revisionOf={saver.revisions.page}
          onReload={reloadLatest}
          onChanged={async () => {
            onNotice(null);
            await reloadSite();
            restartEditor();
          }}
          onDelete={async () => {
            // The page's unsaved edit goes with it. If the delete does not happen, it comes back to be saved.
            const unsaved = saver.pendingFor(page.id);
            await saver.discard(page.id);
            try {
              await api(`/api/site/pages/${page.id}`, { method: "DELETE" });
            } catch (error) {
              saver.restore(page.id, unsaved);
              throw error;
            }
            const next = await reloadSite();
            onClose();
            openPage(next.pages[0].id);
          }}
          onClose={onClose}
        />
      )}
      {dialog === "add" && (
        <AddPageDialog
          site={site}
          onAdded={async (id) => {
            await reloadSite();
            // Go to the new page once this one is saved; otherwise stay, with the problem shown.
            if (!(await flush())) return;
            openPage(id);
          }}
          onClose={onClose}
        />
      )}
      {dialog === "photos" && libraryReady && (
        <PhotoLibrary library={library} onLibrary={changeLibrary} lookOnly={lookOnly} onClose={onClose} />
      )}
      {dialog === "history" && (
        <HistoryPanel
          site={site}
          lookOnly={lookOnly}
          saveFirst={flush}
          onSite={(next) => {
            onNotice(null);
            takeSite(next);
          }}
          onRestored={(next, number) => {
            // Every draft was replaced: show the page as it is now, from the server.
            takeSite(next);
            restartEditor();
            reloadExtras();
            onClose();
            onNotice(`Version ${number} is back in the editor. Look it over, then press Publish to put it on your live site.`);
          }}
          onClose={onClose}
        />
      )}
      {/* Last, so it opens over a dialog that asked for a photo (the site's settings, for the logo). */}
      {picking && libraryReady && (
        <PhotoLibrary
          library={library}
          onLibrary={changeLibrary}
          choosing={picking}
          lookOnly={lookOnly}
          onChoose={(ids) => answer(ids)}
          onClose={() => answer(null)}
        />
      )}
    </>
  );
}
