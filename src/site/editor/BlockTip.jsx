import { createUsePuck } from "@puckeditor/core";
import { pageTitle } from "../seo";
import { useSite } from "../SiteContext";
import { blockTip, pageTip } from "../tips";
import { tradeName } from "../trades";

const usePuck = createUsePuck();

// One line of help at the top of the editor's side panel (tips.js), drawn by the editor's
// "fields" override (WebsitePage.jsx): for the block that is picked, or, with none picked, in
// Page settings when the page's title for Google names no town and the business has towns.
// The panel is always light, so this uses plain light colors (see panelStyles.js).
export function TipLine({ text }) {
  if (!text) return null;
  return (
    <p role="note" className="mx-4 mt-3 rounded-md bg-blue-50 px-3 py-2 text-sm leading-snug text-blue-900">
      {text}
    </p>
  );
}

export function BlockTip() {
  const type = usePuck((state) => state.selectedItem?.type || "");
  const source = usePuck((state) => state.selectedItem?.props?.source);
  const data = usePuck((state) => (state.selectedItem ? null : state.appState.data));
  // The page being edited ({ title, home }) is given to Page settings' title field (puckConfig.jsx).
  const page = usePuck((state) => state.config.root?.fields?.seo_title?.page);
  if (type) return <TipLine text={blockTip(type, { source })} />;
  if (!data || !page) return null;
  return <PageTip data={data} page={page} />;
}

// Page settings' tip, for the page data and page given. Reads the site from the editor's
// { editing, site, covers } (SiteContext.js).
export function PageTip({ data, page }) {
  const site = useSite()?.site;
  const business = site?.business || {};
  const title = pageTitle({ data, name: site?.name || "", pageTitle: page.title, home: page.home });
  return <TipLine text={pageTip({ title, towns: business.towns, city: business.city, trade: tradeName(site?.trade) })} />;
}

// The side panel's fields, with the tip over them.
export function FieldsWithTip({ children }) {
  return (
    <>
      <BlockTip />
      {children}
    </>
  );
}
