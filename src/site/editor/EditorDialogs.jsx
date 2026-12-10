import { api } from "../../api";
import HistoryPanel from "../HistoryPanel";
import PhotoLibrary from "../PhotoLibrary";
import AddPageDialog from "./AddPageDialog";
import DomainWizard from "./DomainWizard";
import Checklist from "./Checklist";
import GuidesDrawer from "./GuidesDrawer";
import LookDialog from "./LookDialog";
import { Modal } from "../../components/ui/Modal";
import PageDialog from "./PageDialog";
import ResultsCard from "./ResultsCard";
import { RESULTS_BUTTON } from "./results";
import SiteSettingsDialog from "./SiteSettingsDialog";

// The editor's dialogs: the one that is open (dialog: "site", "look", "page", "add", "photos",
// "history", "checklist", "guides", "results" or "domain"), and the photo picker when a block or a setting asks for a photo.
// checklist: what the "Get your site ready" panel shows and does (Checklist.jsx props).
// requestForm: whether the business's request form is on (the editor got its link).
// onDialog(name) opens another one in its place. onLookPreview(look or null) shows the look
// being tried in the Look dialog on the page behind it.
// saver: the save engine (useAutosave). photoLibrary: usePhotoLibrary. The rest are the editor's
// own steps: take a fresh copy of the site, read it again, start the editor afresh, open a page,
// open the side panel on Search and sharing.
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
  checklist,
  onSearch,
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
          onDomain={() => onDialog("domain")}
          onClose={onClose}
        />
      )}
      {dialog === "domain" && site.domain.available && (
        <DomainWizard
          site={site}
          lookOnly={lookOnly}
          onSaved={(next) => {
            onNotice(null);
            takeSite(next);
            reloadExtras();
          }}
          // Connected since the editor read the site: read it again, for its new web address.
          onConnected={reloadSite}
          onReload={reloadSite}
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
          onSearch={onSearch}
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
      {dialog === "checklist" && (
        <Checklist {...checklist} siteUrl={site.url} published={site.published && !site.taken_down} takenDown={Boolean(site.taken_down)} onClose={onClose} />
      )}
      {dialog === "guides" && <GuidesDrawer domain={site.domain.available} onClose={onClose} />}
      {dialog === "results" && (
        <Modal title={RESULTS_BUTTON} onClose={onClose} size="lg" focusField={false}>
          {/* The link to copy only works while the site is live. */}
          <ResultsCard siteUrl={site.published && !site.taken_down ? site.url : null} ownAddress={Boolean(site.domain?.connected)} />
        </Modal>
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
