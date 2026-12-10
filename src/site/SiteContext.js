import { createContext, useContext } from "react";

// What every block of a business's website can read:
// - site: { slug, name, settings (with defaults filled in), pages, request_url, services,
//   images: { <photo id>: { width, height } } for the site's own photos, and business:
//   { hours, timezone, emergency_calls, towns, city, region } from Settings, Business
//   details, there only when a block of the page reads it }
// - editing: true inside the editor, where links and buttons do not go anywhere.
// - covers: { hours, area }, what the page's Hours and ServiceArea blocks show (hours.js
//   pageCovers), so the Contact block leaves those lines out.
export const SiteContext = createContext(null);

export function useSite() {
  return useContext(SiteContext);
}

// What the editor's photo boxes read (the editor only; see PhotoLibrary.jsx):
// { images: [{ id, width, height, used_on, from_job }], choose({ several }) -> Promise<[id] | null> }
export const PhotosContext = createContext(null);

export function usePhotos() {
  return useContext(PhotosContext);
}
