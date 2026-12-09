import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import HostSite from "./site/HostSite";
import { wasSignedIn } from "./context/signedIn";
import { reloadForNewVersion } from "./utils/chunkReload";
import { backGuard } from "./utils/leaveGuard";
import { registerServiceWorker, updateServiceWorker } from "./utils/serviceWorker";
import { siteHost } from "./utils/siteHost";
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import "./index.css";

// Vite fires this when a page's file cannot be loaded, which after a deploy means the tab
// is on an old version. Reload once; if that was already tried, let the error reach the
// ErrorBoundary, which explains and offers a Reload button.
// Also ask the browser to look for a newer service worker.
window.addEventListener("vite:preloadError", (event) => {
  updateServiceWorker();
  if (reloadForNewVersion()) event.preventDefault();
});

// Before the router is drawn, so the guard hears of a Back press first (utils/leaveGuard.js).
backGuard.install(window);

// On a business's own web address this is that business's website and nothing else:
// no login, no session check, none of the app's pages.
const host = siteHost();

// The service worker lets the signed-in app open with no signal. Only in a built release,
// only on the app's own address (never on a business's own website), and only for people
// using the app. See utils/serviceWorker.js and public/sw.js.
registerServiceWorker({ prod: import.meta.env.PROD, host, signedIn: wasSignedIn() });

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary plain={Boolean(host)}>
      {host ? (
        <BrowserRouter>
          <HostSite site={host} />
        </BrowserRouter>
      ) : (
        <ThemeProvider>
          <BrowserRouter>
            <AuthProvider>
              <App />
            </AuthProvider>
          </BrowserRouter>
        </ThemeProvider>
      )}
    </ErrorBoundary>
  </StrictMode>,
);
