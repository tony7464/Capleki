import { createUsePuck, FieldLabel } from "@puckeditor/core";
import { apiUrl } from "../../api";
import { PANEL_BUTTON, PANEL_INPUT, PANEL_NOTE } from "../panelStyles";
import { PhotoPick } from "../photoFields";
import {
  counter,
  DESCRIPTION_LIMIT,
  pageDescription,
  pageTitle,
  sharePhoto,
  shareTitle,
  shorten,
  shownAddress,
  shownHost,
  standardTitle,
  suggestedTitle,
  TITLE_LIMIT,
} from "../seo";
import { useSite } from "../SiteContext";
import { photoPath } from "../siteUtils";
import { tradeName } from "../trades";

// Page settings in the editor's side panel: how this page shows in Google and when its link
// is texted or posted. Three of the page's own settings (seo_title, seo_description,
// share_image), each drawn here, and two previews that follow what the owner types.
// field.page: { title, home } of the page being edited (puckConfig.jsx).

export const SECTION_TITLE = "How this page shows in search and texts";
export const OVER = "Google may cut this.";
export const DESCRIPTION_EXAMPLE = "e.g. Drain cleaning and water heaters in Omaha and Bellevue. Call for a same-week visit.";
export const SHARE_HELP = "Shows when someone texts or posts your link.";

const usePuck = createUsePuck();

// "52 of 70", amber with a warning past the limit.
export function Counter({ id, text, limit }) {
  const { label, over } = counter(text, limit);
  return (
    <p id={id} className={`mt-1 text-xs ${over ? "font-medium text-amber-700" : "text-slate-500"}`}>
      {label}
      {over && `. ${OVER}`}
    </p>
  );
}

// The editor's site (SiteContext.js), from the { editing, site, covers } every block reads.
function useEditorSite() {
  return useSite()?.site || null;
}

// The site's name and address for the previews, from the editor's site.
function siteFacts(site) {
  return { name: site?.name || "", url: site?.url || "", description: site?.settings?.description || "" };
}

export function SeoTitleField({ field, id, value, onChange, readOnly }) {
  const site = useEditorSite();
  const { name } = siteFacts(site);
  const page = field.page || {};
  const typed = typeof value === "string" ? value : "";
  const business = site?.business || {};
  const idea = suggestedTitle({ trade: tradeName(site?.trade), city: business.city, region: business.region, name, pageTitle: page.title, home: page.home });
  const box = id || "seo_title";
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{SECTION_TITLE}</h3>
      <FieldLabel label={field.label} el="div" readOnly={readOnly}>
        <input
          id={box}
          type="text"
          value={typed}
          onChange={(event) => onChange(event.target.value)}
          placeholder={standardTitle({ name, pageTitle: page.title, home: page.home })}
          aria-label={field.label}
          aria-describedby={`${box}-count`}
          disabled={readOnly}
          className={`${PANEL_INPUT} max-md:h-11`}
        />
        <Counter id={`${box}-count`} text={typed} limit={TITLE_LIMIT} />
        {idea && idea !== typed.trim() && !readOnly && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={PANEL_NOTE}>Idea from your Business details: {idea}</span>
            <button type="button" className={`${PANEL_BUTTON} max-md:h-11`} onClick={() => onChange(idea)} aria-label={`Use this title: ${idea}`}>
              Use this
            </button>
          </div>
        )}
      </FieldLabel>
    </div>
  );
}

export function SeoDescriptionField({ field, id, value, onChange, readOnly }) {
  const typed = typeof value === "string" ? value : "";
  const box = id || "seo_description";
  return (
    <FieldLabel label={field.label} el="div" readOnly={readOnly}>
      <textarea
        id={box}
        rows={3}
        value={typed}
        onChange={(event) => onChange(event.target.value)}
        placeholder={DESCRIPTION_EXAMPLE}
        aria-label={field.label}
        aria-describedby={`${box}-count`}
        disabled={readOnly}
        className={`${PANEL_INPUT} h-auto py-1.5`}
      />
      <Counter id={`${box}-count`} text={typed} limit={DESCRIPTION_LIMIT} />
    </FieldLabel>
  );
}

// The share photo, then the two previews of the page as it is now.
export function SharePhotoField(props) {
  const data = usePuck((state) => state.appState.data);
  return <SharePhotoParts {...props} data={data} />;
}

// The same, for page data given (SharePhotoField reads it from the editor).
export function SharePhotoParts({ field, value, onChange, readOnly, data }) {
  const site = useEditorSite();
  return (
    <div>
      <FieldLabel label={field.label} el="div" readOnly={readOnly}>
        <PhotoPick value={value} onChange={onChange} readOnly={readOnly} what="when the link is shared" tall />
        <p className={`${PANEL_NOTE} mt-1`}>{SHARE_HELP}</p>
      </FieldLabel>
      <SearchPreview data={data} site={siteFacts(site)} page={field.page || {}} />
    </div>
  );
}

// "On Google" and "In a text message", for page data as the editor holds it.
// site: { name, url, description }. page: { title, home, slug }.
export function SearchPreview({ data, site, page }) {
  const url = page.home || !page.slug ? site.url : `${site.url}/${page.slug}`;
  const title = shorten(pageTitle({ data, name: site.name, pageTitle: page.title, home: page.home }), TITLE_LIMIT);
  const description = shorten(pageDescription({ data, siteDescription: site.description, home: page.home }), DESCRIPTION_LIMIT);
  const photo = sharePhoto(data);
  const photoUrl = photo ? apiUrl(photoPath(photo, "thumb")) : null;
  const shared = shareTitle({ data, name: site.name, pageTitle: page.title, home: page.home });
  return (
    <div className="mt-4 space-y-4">
      <section aria-label="On Google">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">On Google</p>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <p className="truncate text-xs text-green-800">{shownAddress(url)}</p>
          <p className="text-base leading-snug text-blue-800">{title}</p>
          {description ? <p className="mt-0.5 text-sm text-slate-600">{description}</p> : <p className={PANEL_NOTE}>Add a short description so people know what you do.</p>}
        </div>
      </section>
      <section aria-label="In a text message">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">In a text message</p>
        <div className="max-w-64 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
          {photoUrl ? (
            <img src={photoUrl} alt="" className="aspect-[1.91/1] w-full object-cover" />
          ) : (
            <div className="flex aspect-[1.91/1] w-full items-center justify-center bg-slate-200 text-2xl font-semibold text-slate-500">
              {(site.name || "?").slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="px-3 py-2">
            <p className="text-sm font-semibold text-slate-900">{shared}</p>
            <p className="text-xs text-slate-500">{shownHost(url)}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
