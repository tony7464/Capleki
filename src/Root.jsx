import { Suspense, lazy } from "react";
import Loading from "./components/Loading";

// Loaded after the small first file (main.jsx), so nobody downloads more than their address
// needs: the app (AppRoot.jsx), or a business's own website (HostSite.jsx).
const AppRoot = lazy(() => import("./AppRoot"));
const HostSite = lazy(() => import("./site/HostSite"));

// host: the business's site name on its own web address (utils/siteHost.js), else null.
export default function Root({ host }) {
  return <Suspense fallback={<Loading />}>{host ? <HostSite site={host} /> : <AppRoot />}</Suspense>;
}
