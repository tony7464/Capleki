// The files the signed-in app needs to open with no signal, written into index.html at
// build time (vite.config.js) so the service worker (public/sw.js) can save them.
//
// index.html names only the small first file. The app itself (AppRoot.jsx, AppShell.jsx,
// every page behind the login, and the pieces they share) loads on first use, so the
// worker would never hear of those files from the page. They are listed in one tag:
//   <meta name="capleki-app-files" content="/assets/a.js /assets/b.css ...">
// The worker saves every file listed whenever it saves the app, and never drops one the
// saved app lists. Client links, marketing pages and business websites are not listed.
// Plain JavaScript with no imports, so the build config can read it too.

export const APP_FILES_META = "capleki-app-files";

// The two files the app starts from: everything AppRoot needs as it loads, and everything
// AppShell can ever load (its pages too).
const ROOT = /\/src\/AppRoot\.jsx$/;
const SHELL = /\/src\/AppShell\.jsx$/;
// Left out: the 3D picture beside the login form. It is large, and the signed-in app opens
// without it.
const SKIP = /\/src\/components\/three\//;

// The /assets/ paths of the app's files in a Rollup bundle ({ fileName: chunk }), sorted.
// First every file AppRoot loads at once. AppRoot also holds the public pages' routes, so
// what it loads on first use is not followed. Then every file AppShell can load, at once
// or on first use, but again not past the files AppRoot already loads.
export function appFilesOf(bundle) {
  const chunks = Object.values(bundle).filter((item) => item && item.type === "chunk");
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const found = new Set();
  const atStart = new Set();
  function visit(chunk, followLazy) {
    if (found.has(chunk.fileName) || chunk.isEntry || SKIP.test(chunk.facadeModuleId || "")) return;
    found.add(chunk.fileName);
    if (!followLazy) atStart.add(chunk.fileName);
    for (const css of chunk.viteMetadata?.importedCss || []) found.add(css);
    const lazy = followLazy && !atStart.has(chunk.fileName) ? chunk.dynamicImports || [] : [];
    for (const name of [...(chunk.imports || []), ...lazy]) {
      const child = byName.get(name);
      if (child) visit(child, followLazy);
    }
  }
  const root = chunks.find((chunk) => ROOT.test(chunk.facadeModuleId || ""));
  const shell = chunks.find((chunk) => SHELL.test(chunk.facadeModuleId || ""));
  if (root) visit(root, false);
  if (shell) visit(shell, true);
  return [...found].map((name) => `/${name}`).sort();
}

// index.html with the list in its head. Unchanged when there is nothing to list.
export function withAppFiles(html, files) {
  if (!files.length) return html;
  const tag = `<meta name="${APP_FILES_META}" content="${files.join(" ")}">`;
  return html.replace("</head>", `  ${tag}\n  </head>`);
}
