import { useState } from "react";
import { api } from "../../api";
import ConfirmDelete from "../../components/ConfirmDelete";
import ErrorMessage from "../../components/ErrorMessage";
import { Checkbox, FormActions, Input } from "../../components/Field";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import AddressInput from "../AddressInput";
import ConflictNotice from "../ConflictNotice";
import { ifMatch, isConflict, PAGE_CHANGED } from "../saveConflict";
import { SEARCH_PANEL } from "../seo";
import { slugProblem } from "../siteUtils";
import { addressOf, fieldError } from "./editorBits";

const UNSAVED = "This page has changes that could not be saved. Sort that out first.";
// The page's search and sharing words are in the editor's side panel (editor/SearchPreview.jsx).
export const SEARCH_WORDS_HINT = `How this page shows in Google and in texts is set in ${SEARCH_PANEL}.`;
export const SEARCH_WORDS_BUTTON = `Open ${SEARCH_PANEL}`;

// One page's settings: its name, its address, its place in the menu, and deleting it.
// onSearch: closes the dialog and opens the side panel on Search and sharing.
export default function PageDialog({ site, page, saveFirst, revisionOf, onChanged, onReload, onDelete, onSearch, onClose }) {
  const [title, setTitle] = useState(page.title);
  const [slug, setSlug] = useState(page.slug);
  const slugIssue = slugProblem(slug, slug === page.slug ? undefined : "page");
  const [inMenu, setInMenu] = useState(page.in_menu);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const index = site.pages.findIndex((entry) => entry.id === page.id);

  async function run(action) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const save = (event) => {
    event.preventDefault();
    run(async () => {
      // The page's own unsaved edits go first: a new address also re-points the buttons in the saved pages.
      if (!(await saveFirst())) throw new Error(UNSAVED);
      const body = { title, in_menu: inMenu, ...(page.is_home ? {} : { slug }) };
      // Asked for now, not when the dialog opened: saving the page's edits just raised it.
      await api(`/api/site/pages/${page.id}`, { method: "PATCH", body, headers: ifMatch(revisionOf(page.id)) });
      await onChanged();
      onClose();
    });
  };

  // Swap this page with its neighbour in the menu. The home page stays first.
  const move = (step) =>
    run(async () => {
      if (!(await saveFirst())) throw new Error(UNSAVED);
      const ids = site.pages.map((entry) => entry.id);
      [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
      await api("/api/site/pages/order", { method: "PUT", body: { ids } });
      await onChanged();
    });

  return (
    <Modal title="Page settings" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Input label="Page name" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={60} required error={fieldError(error, "title")} />
        {page.is_home ? (
          <p className="text-sm text-muted">This is the home page: it is what people see at {addressOf(site)}.</p>
        ) : (
          <AddressInput
            label="Page address"
            value={slug}
            onValue={setSlug}
            hint={`${addressOf(site)}/${slug}. Buttons that go to this page follow it to a new address.`}
            error={fieldError(error, "slug") || slugIssue || undefined}
          />
        )}
        <Checkbox label="Show this page in the menu" checked={inMenu} onChange={(event) => setInMenu(event.target.checked)} />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{SEARCH_WORDS_HINT}</span>
          {onSearch && (
            <Button variant="secondary" size="sm" className="max-md:h-11" onClick={onSearch}>{SEARCH_WORDS_BUTTON}</Button>
          )}
        </div>
        {!page.is_home && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Place in the menu</span>
            <Button variant="secondary" size="sm" disabled={busy || index <= 1} onClick={() => move(-1)}>Move earlier</Button>
            <Button variant="secondary" size="sm" disabled={busy || index >= site.pages.length - 1} onClick={() => move(1)}>Move later</Button>
          </div>
        )}
        {site.published && (
          <p className="text-sm text-muted">A new name, address, or place in the menu shows on your live site after you publish.</p>
        )}
        {isConflict(error) ? (
          <ConflictNotice message={PAGE_CHANGED} onReload={async () => { await onReload(); onClose(); }} />
        ) : (
          error && !fieldError(error, "title") && !fieldError(error, "slug") && <ErrorMessage error={error} />
        )}
        <FormActions>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || (!page.is_home && Boolean(slugIssue))}>{busy ? "Saving…" : "Save"}</Button>
        </FormActions>
      </form>
      {!page.is_home && (
        <div className="mt-6 border-t border-border pt-4">
          <ConfirmDelete
            label="Delete this page"
            description="Takes the page out of the editor. If the site is live, the page stays on it until you next publish, and until then you can bring it back under History. Buttons that went to it are left out until you point them somewhere else."
            onConfirm={onDelete}
          />
        </div>
      )}
    </Modal>
  );
}
