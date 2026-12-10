import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { appFilesOf, withAppFiles } from "./src/config/appFiles.js";
import { PUBLIC_PAGES, pageHeadHtml } from "./src/config/publicPages.js";

// Each public page (/pricing, /terms...) gets a copy of the built index.html at
// <page>/index.html, with its own title and address in the head. Link previews and some
// search engines run no script, so without it every one of them reads as the home page.
// The host serves a folder's index.html for its address before falling back to the app.
// It also lists the app's own files in index.html for the service worker (appFiles.js).
function publicPageHeads() {
  return {
    name: "public-page-heads",
    apply: "build",
    // After Vite has written index.html into the bundle.
    enforce: "post",
    generateBundle(_options, bundle) {
      const shell = bundle["index.html"];
      if (!shell || shell.type !== "asset") return;
      // First, list the app's own files for the service worker (src/config/appFiles.js).
      shell.source = withAppFiles(String(shell.source), appFilesOf(bundle));
      for (const path of Object.keys(PUBLIC_PAGES)) {
        this.emitFile({ type: "asset", fileName: `${path.slice(1)}/index.html`, source: pageHeadHtml(String(shell.source), path) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), publicPageHeads()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:5555",
    },
  },
});
