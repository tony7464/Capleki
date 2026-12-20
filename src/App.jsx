import { Suspense, lazy, useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useMatch } from "react-router-dom";
import NotFound, { LinkNotFound } from "./components/NotFound";
import ProtectedRoute from "./components/ProtectedRoute";
import SupportViewBanner from "./components/SupportViewBanner";
import Loading from "./components/Loading";
import { applyPageHead } from "./config/publicPages";
import { useAuth } from "./context/useAuth";
import { wasSignedIn } from "./context/signedIn";
import { homePath } from "./utils/roles";

// Every page loads on first use, so a client opening a quote, pay or request link loads
// only that page, not the whole app.
// The app with its menu (login, sign-up and every page behind them), with chat and the
// photo outbox: see AppShell.jsx.
const AppShell = lazy(() => import("./AppShell"));
const LandingPage = lazy(() => import("./pages/landing/LandingPage"));
const PublicQuotePage = lazy(() => import("./pages/PublicQuotePage"));
const PublicRequestPage = lazy(() => import("./pages/PublicRequestPage"));
// A business's website: the editor (it loads the drag-and-drop library) and the pages visitors see.
const WebsitePage = lazy(() => import("./pages/WebsitePage"));
const PublicSitePage = lazy(() => import("./pages/PublicSitePage"));
const MockCheckoutPage = lazy(() => import("./pages/MockCheckoutPage"));
const PublicInvoicePage = lazy(() => import("./pages/PublicInvoicePage"));
const AcceptInvitePage = lazy(() => import("./pages/AcceptInvitePage"));
const VerifyEmailPage = lazy(() => import("./pages/VerifyEmailPage"));
const LegalPage = lazy(() => import("./pages/landing/LegalPage"));
const SmsConsentPage = lazy(() => import("./pages/landing/SmsConsentPage"));
// Where Intuit sends someone who disconnected Capleki from their QuickBooks Online company.
const QuickBooksDisconnectPage = lazy(() => import("./pages/landing/QuickBooksDisconnectPage"));

// capleki.com: the landing page for visitors; people who are logged in go to their home page.
// Someone who was signed in on this device waits for the session check instead of seeing the
// landing page flash first; a new visitor sees it at once.
function LandingGate() {
  const { user, loading } = useAuth();
  if (user) return <Navigate to={homePath(user)} replace />;
  if (loading && wasSignedIn()) return <Loading />;
  return <LandingPage />;
}

// The marketing pages' own address in the head (canonical, og:url), as the build writes it
// for each one, kept right as a visitor goes from page to page.
function PublicPageHead() {
  const { pathname } = useLocation();
  useEffect(() => applyPageHead(document, pathname), [pathname]);
  return null;
}

export default function App() {
  // The public request form, quote page, and pay page are their own pages for clients: no menu, no login.
  // So are the links we email: verifying an email, and an employee invite.
  const publicForm = useMatch("/request/:token/*");
  const publicQuote = useMatch("/quote/:token/*");
  const publicPay = useMatch("/pay/:token/*");
  const publicInvite = useMatch("/invite/:token/*");
  const verifyEmail = useMatch("/verify-email");
  const publicSite = useMatch("/site/:slug/*");
  const websiteEditor = useMatch("/website/*");
  // The marketing pages have their own header and footer, and need no login. Terms, Privacy, and
  // SMS consent are also what carriers read when business texting is registered (A2P 10DLC).
  const landing = useMatch("/");
  const pricing = useMatch("/pricing");
  const terms = useMatch("/terms");
  const privacy = useMatch("/privacy");
  const smsConsent = useMatch("/sms-consent");
  const quickBooksDisconnect = useMatch("/quickbooks/disconnect");
  if (landing || pricing || terms || privacy || smsConsent || quickBooksDisconnect) {
    return (
      <Suspense fallback={<Loading />}>
        <PublicPageHead />
        <Routes>
          <Route path="/" element={<LandingGate />} />
          <Route path="/pricing" element={<LandingPage section="pricing" />} />
          <Route path="/terms" element={<LegalPage page="terms" />} />
          <Route path="/privacy" element={<LegalPage page="privacy" />} />
          <Route path="/sms-consent" element={<SmsConsentPage />} />
          <Route path="/quickbooks/disconnect" element={<QuickBooksDisconnectPage />} />
        </Routes>
      </Suspense>
    );
  }
  // A business's website is its own thing: no app menu around it.
  if (publicSite) {
    return (
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/site/:slug" element={<PublicSitePage />} />
          <Route path="/site/:slug/:page" element={<PublicSitePage />} />
          {/* Deeper than a page: the site has nothing there. */}
          <Route path="/site/:slug/*" element={<PublicSitePage missing />} />
        </Routes>
      </Suspense>
    );
  }
  // The website editor fills the screen, and so does the owner's preview of their drafts.
  if (websiteEditor) {
    return (
      <Suspense fallback={<Loading />}>
        <SupportViewBanner />
        <Routes>
          <Route path="/website" element={<ProtectedRoute allow="owner"><WebsitePage /></ProtectedRoute>} />
          <Route path="/website/preview" element={<ProtectedRoute allow="owner"><PublicSitePage preview /></ProtectedRoute>} />
          <Route path="/website/preview/:page" element={<ProtectedRoute allow="owner"><PublicSitePage preview /></ProtectedRoute>} />
          <Route path="/website/preview/*" element={<ProtectedRoute allow="owner"><PublicSitePage preview missing /></ProtectedRoute>} />
          <Route path="/website/*" element={<ProtectedRoute allow="owner"><main id="main" className="mx-auto w-full max-w-3xl px-4 py-10"><NotFound home="/website" homeLabel="Back to your website" /></main></ProtectedRoute>} />
        </Routes>
      </Suspense>
    );
  }
  if (publicForm || publicQuote || publicPay || publicInvite || verifyEmail) {
    return (
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/request/:token" element={<PublicRequestPage />} />
          <Route path="/quote/:token" element={<PublicQuotePage />} />
          <Route path="/pay/:token" element={<PublicInvoicePage />} />
          <Route path="/pay/:token/mock-checkout" element={<MockCheckoutPage />} />
          <Route path="/invite/:token" element={<AcceptInvitePage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          {/* An old or mistyped link, such as /pay/<token>/something-else. */}
          <Route path="*" element={<LinkNotFound />} />
        </Routes>
      </Suspense>
    );
  }

  // Everything else: the app with its menu, and a "Page not found" for unknown addresses.
  return (
    <Suspense fallback={<Loading />}>
      <AppShell />
    </Suspense>
  );
}
