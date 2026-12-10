import { useState } from "react";
import { api, apiUrl } from "../../api";
import ConfirmDelete from "../../components/ConfirmDelete";
import ErrorMessage from "../../components/ErrorMessage";
import { Checkbox, FormActions, Input, Select, TextArea } from "../../components/Field";
import { Button } from "../../components/ui/Button";
import { Alert } from "../../components/ui/Feedback";
import { Modal } from "../../components/ui/Modal";
import { Switch } from "../../components/ui/Switch";
import AddressInput from "../AddressInput";
import ConflictNotice from "../ConflictNotice";
import { ifMatch, isConflict, SETTINGS_CHANGED } from "../saveConflict";
import { usePhotos } from "../SiteContext";
import { addressNote, editedAddress, siteAddress, siteBase } from "../siteHistory";
import { photoPath, slugProblem, withDefaults } from "../siteUtils";
import { ownAddressLine } from "./domainSteps";
import { fieldError } from "./editorBits";

const TAKEN_DOWN_NOTICE = "Your site is down. To put it back up as it was, open Site settings.";
const BACK_UP_NOTICE = "Your site is back up, as it was before. Changes you made since are still waiting for Publish.";
const CTA_WORDS = { request: "Request a quote", call: "Call us" };
const LEAVE_FIRST = "Save or cancel the changes here first.";

// The whole site's settings: its header and footer, its address, and taking it down or deleting it.
// Its look (colors, letters, shapes) is in the Look dialog: onLook() opens that one in its place.
// Without onLook (the look-only view support uses) there is no way there from here.
// requestForm: whether the business's request form is on, so the phone bar can say when it
// would have nothing to show.
// onDomain() opens the domain wizard (DomainWizard.jsx) in its place, where the site's own web
// address is set up.
export default function SiteSettingsDialog({ site, businessName, requestForm = true, onSaved, onNotice, onReload, onDeleted, onLook, onDomain, onClose }) {
  const start = withDefaults(site.settings, businessName);
  const photos = usePhotos();
  const [values, setValues] = useState(start);
  // The address that is waiting for Publish, if one is, or else the one the site has.
  const [slug, setSlug] = useState(editedAddress(site));
  // An address the site already has (or already asked for) is never held against it.
  const slugIssue = slugProblem(slug, slug === site.slug || slug === editedAddress(site) ? undefined : "site");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const toggle = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.checked }));
  const settingsErrors = error?.data?.errors || {};

  // Choosing what the header button does also gives it words that fit, unless the owner wrote their own.
  const setCta = (event) => {
    const cta = event.target.value;
    setValues((current) => {
      const own = current.cta_label && !Object.values(CTA_WORDS).includes(current.cta_label);
      return { ...current, cta, cta_label: own || !CTA_WORDS[cta] ? current.cta_label : CTA_WORDS[cta] };
    });
  };

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Only what changed: settings sent again unchanged would still count as a change to publish.
      const body = {};
      if (slug !== editedAddress(site)) body.slug = slug;
      if (JSON.stringify(values) !== JSON.stringify(start)) body.settings = values;
      if (Object.keys(body).length) onSaved((await api("/api/site", { method: "PATCH", body, headers: ifMatch(site.revision) })).site);
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const hasLogo = Boolean(values.logo && photos.images.some((image) => image.id === values.logo));

  async function pickLogo() {
    const picked = await photos.choose({ several: false });
    if (picked?.length) setValues((current) => ({ ...current, logo: picked[0] }));
  }

  // Taking the site down asks first. Putting it back up shows what was live before, not the drafts.
  const [askDown, setAskDown] = useState(false);
  const [liveDone, setLiveDone] = useState(null);
  // Something typed above that is not saved yet.
  const unsaved = slug !== editedAddress(site) || JSON.stringify(values) !== JSON.stringify(start);

  // Going to Look, or to the domain wizard, closes this dialog, so it waits until what is
  // typed here is saved or let go. leaveFirst: where the owner asked to go ("look" or "domain").
  const [leaveFirst, setLeaveFirst] = useState(null);
  const openLook = () => (unsaved ? setLeaveFirst("look") : onLook());
  const openDomain = () => (unsaved ? setLeaveFirst("domain") : onDomain());

  async function liveChange(path, notice) {
    setBusy(true);
    setError(null);
    setLiveDone(null);
    try {
      onSaved((await api(path, { method: "POST" })).site);
      onNotice(notice);
      // With unsaved changes above, the dialog stays open so they are not lost; it says what happened.
      if (!unsaved) return onClose();
      setLiveDone(notice === TAKEN_DOWN_NOTICE ? "Your site is down. Your changes above are not saved yet." : notice);
      setAskDown(false);
      setBusy(false);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <Modal title="Site settings" description="What is in the header and footer of the whole site, and where it lives." onClose={onClose} size="lg">
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Business name" value={values.name} onChange={set("name")} maxLength={80} error={[].concat(settingsErrors.name || [])[0]} />
          <Input label="A line under the name (optional)" value={values.tagline} onChange={set("tagline")} maxLength={120} />
          <Input label="Phone" value={values.phone} onChange={set("phone")} maxLength={40} inputMode="tel" error={[].concat(settingsErrors.phone || [])[0]} />
          <Input label="Email" value={values.email} onChange={set("email")} maxLength={254} inputMode="email" error={[].concat(settingsErrors.email || [])[0]} />
        </div>
        {/* Colors, letters, background, corners, space and the header's layout are in Look. */}
        {onLook && (
          <p className="text-sm text-muted">
            <button type="button" onClick={openLook} className="tap-target font-medium text-primary underline underline-offset-2 hover:no-underline">
              Change colors and letters in Look.
            </button>
            {/* Always there, so a screen reader reads the message out when it appears. It goes
                once nothing here is unsaved any more. */}
            <span role="status" className="ml-2 text-warning">{leaveFirst === "look" && unsaved ? LEAVE_FIRST : ""}</span>
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Button in the header" value={values.cta} onChange={setCta}>
            <option value="request">Request a quote form</option>
            <option value="call">Call us</option>
            <option value="none">No button</option>
          </Select>
          <Input label="Words on that button" value={values.cta_label} onChange={set("cta_label")} maxLength={40} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {hasLogo ? (
            <img src={apiUrl(photoPath(values.logo, "thumb"))} alt="" className="h-14 w-auto max-w-40 rounded-lg border border-border bg-surface-2 object-contain" />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-border-strong text-xs text-muted">None</span>
          )}
          <div>
            <p className="text-sm font-medium text-fg">Logo in the header (optional)</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={pickLogo}>{hasLogo ? "Change logo" : "Pick a logo"}</Button>
              {values.logo && <Button variant="ghost" size="sm" onClick={() => setValues((current) => ({ ...current, logo: "", logo_only: false }))}>Remove</Button>}
            </div>
          </div>
        </div>
        {hasLogo && (
          <Checkbox
            label="My logo already shows my business name"
            description="On: the header shows the logo alone, without the name in words beside it."
            checked={Boolean(values.logo_only)}
            onChange={toggle("logo_only")}
          />
        )}
        <Checkbox label="Show the phone number in the header" checked={Boolean(values.show_phone)} onChange={toggle("show_phone")} />
        {/* Off on a site made before it existed; a new site starts with it on. */}
        <fieldset className="rounded-lg border border-border px-3 pt-1 pb-3">
          <legend className="px-1 text-sm font-semibold text-fg">Phone bar</legend>
          <Switch
            label="Show a Call and Get a quote bar at the bottom of phones"
            description="It stays on screen while visitors scroll. It shows only on phones."
            checked={Boolean(values.call_bar)}
            onChange={(on) => setValues((current) => ({ ...current, call_bar: on }))}
          />
          {/* The bar needs a phone the header shows, or the request form, to have a button at all. */}
          {values.call_bar && !requestForm && !(values.show_phone && String(values.phone || "").trim()) && (
            <p className="mt-2 text-sm text-warning">Show a phone number in the header or turn on your request form, or the bar has nothing to show.</p>
          )}
        </fieldset>
        <Checkbox
          label="Show prices from my price book"
          description="Off: the Services block lists names and descriptions only. On: anyone can see your prices."
          checked={Boolean(values.show_prices)}
          onChange={toggle("show_prices")}
        />
        <TextArea label="Words in the footer (optional)" value={values.footer_text} onChange={set("footer_text")} maxLength={300} rows={2} />
        <TextArea
          label="About your business, in a sentence or two (optional)"
          hint="Shown under your name in Google results, and when someone shares a link to your site."
          value={values.description}
          onChange={set("description")}
          maxLength={300}
          rows={2}
        />
        <AddressInput
          label="Site address"
          value={slug}
          onValue={setSlug}
          hint={[`${siteAddress(siteBase(site, window.location.host), slug)}.`, addressNote(site, slug)].filter(Boolean).join(" ")}
          error={fieldError(error, "slug") || slugIssue || undefined}
        />
        {site.domain.available && onDomain && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3">
            <div className="min-w-0 text-sm">
              <p className="font-medium text-fg">Your own web address (optional)</p>
              <p className="text-muted [overflow-wrap:anywhere]">{ownAddressLine(site.domain)}</p>
              <span role="status" className="text-warning">{leaveFirst === "domain" && unsaved ? LEAVE_FIRST : ""}</span>
            </div>
            <Button variant="secondary" size="sm" onClick={openDomain}>{site.domain.name ? "Open the steps" : "Set it up"}</Button>
          </div>
        )}
        {isConflict(error) ? (
          <ConflictNotice message={SETTINGS_CHANGED} onReload={async () => { await onReload(); onClose(); }} />
        ) : (
          error && !fieldError(error, "slug") && <ErrorMessage error={error} />
        )}
        <FormActions>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || Boolean(slugIssue)}>{busy ? "Saving…" : "Save"}</Button>
        </FormActions>
      </form>
      <div className="mt-6 space-y-3 border-t border-border pt-4">
        {liveDone && <Alert tone="success">{liveDone}</Alert>}
        {site.published && !askDown && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">The site is live. Taking it down keeps everything you built.</p>
            <Button variant="secondary" size="sm" onClick={() => setAskDown(true)} disabled={busy}>Take the site down</Button>
          </div>
        )}
        {site.published && askDown && (
          <Alert tone="warning" title="Take your site down?">
            <span className="block">Visitors will see a page saying it is not here until you put it back up. Everything you built is kept.</span>
            <span className="mt-2 flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAskDown(false)}>Keep it up</Button>
              <Button variant="danger" size="sm" disabled={busy} onClick={() => liveChange("/api/site/unpublish", TAKEN_DOWN_NOTICE)}>
                Take it down
              </Button>
            </span>
          </Alert>
        )}
        {site.can_relaunch && !site.taken_down && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">The site is down. Put it back up as it was, without the changes you have made since.</p>
            <Button size="sm" disabled={busy} onClick={() => liveChange("/api/site/relaunch", BACK_UP_NOTICE)}>
              Put the site back up
            </Button>
          </div>
        )}
        {site.taken_down ? (
          <p className="text-sm text-muted">Support took this website down, so it cannot be published or deleted. Contact support to sort it out.</p>
        ) : (
          <ConfirmDelete
            label="Delete the website"
            description="Deletes every page of the website for good, and takes it down if it is live. This cannot be undone."
            onConfirm={async () => {
              await api("/api/site", { method: "DELETE" });
              onDeleted();
            }}
          />
        )}
      </div>
    </Modal>
  );
}
