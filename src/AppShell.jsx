import { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import ChatShell from "./chat/ChatShell";
// How photos waiting in the outbox are sent: loaded with the app, so they go out with no
// job page open.
import "./components/photos/photoOutbox";
import AppBillingBanner from "./components/billing/BillingNotice";
import BottomTabs from "./components/BottomTabs";
import NavBar from "./components/NavBar";
import NotFound from "./components/NotFound";
import OfflineBanner from "./components/OfflineBanner";
import ProtectedRoute from "./components/ProtectedRoute";
import QuickAddButton from "./components/QuickAddButton";
import SupportViewBanner from "./components/SupportViewBanner";
import ClockBanner from "./components/time/ClockBanner";
import VerifyEmailBanner from "./components/VerifyEmail";
import Loading from "./components/Loading";
import { useAuth } from "./context/useAuth";
import { homePath } from "./utils/roles";

// The app with its menu: login, sign-up and every page behind them. App.jsx loads this file
// only for these addresses, so a client opening a quote, pay or request link, or a business's
// website, never downloads it. Each page also loads on first use.

// Each page loads on first use. For the app to open with no signal, the build lists every
// file this one can load, and the service worker saves them all (src/config/appFiles.js).
// Pages are not fetched from here in the background: a failed fetch there would look like
// a new release and reload the tab (main.jsx).

const AccountPage = lazy(() => import("./pages/AccountPage"));
const CalendarPage = lazy(() => import("./pages/CalendarPage"));
const ClientDetail = lazy(() => import("./pages/ClientDetail"));
const ClientsPage = lazy(() => import("./pages/ClientsPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const EmployeesPage = lazy(() => import("./pages/EmployeesPage"));
const JobDetail = lazy(() => import("./pages/JobDetail"));
const JobsPage = lazy(() => import("./pages/JobsPage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const MyJobDetail = lazy(() => import("./pages/MyJobDetail"));
const MyJobsPage = lazy(() => import("./pages/MyJobsPage"));
const NewVisitPage = lazy(() => import("./pages/NewVisitPage"));
const QuoteDetail = lazy(() => import("./pages/QuoteDetail"));
const QuotesPage = lazy(() => import("./pages/QuotesPage"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));
const RequestDetail = lazy(() => import("./pages/RequestDetail"));
const RequestsPage = lazy(() => import("./pages/RequestsPage"));
const SchedulePage = lazy(() => import("./pages/SchedulePage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const ShoppingListPage = lazy(() => import("./pages/ShoppingListPage"));
const SignupPage = lazy(() => import("./pages/SignupPage"));
const TimesheetsPage = lazy(() => import("./pages/TimesheetsPage"));
const InvoiceDetail = lazy(() => import("./pages/InvoiceDetail"));
const InvoicesPage = lazy(() => import("./pages/InvoicesPage"));
const PriceBookPage = lazy(() => import("./pages/PriceBookPage"));
const StatsPage = lazy(() => import("./pages/StatsPage"));
const ImportPage = lazy(() => import("./pages/ImportPage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
const AdminBusiness = lazy(() => import("./pages/AdminBusiness"));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));
// Team chat: the list and one conversation. The corner chat window loads the same way (see ChatShell).
const ChatPage = lazy(() => import("./chat/ChatPage"));

// [path, page, who may visit]. See canVisit in utils/roles.js.
const PRIVATE = [
  ["/dashboard", DashboardPage, "owner"],
  ["/schedule", SchedulePage, "team"],
  ["/jobs", JobsPage, "owner"],
  ["/jobs/:id", JobDetail, "owner"],
  ["/employees", EmployeesPage, "owner"],
  ["/timesheets", TimesheetsPage, "owner"],
  ["/clients", ClientsPage, "clients"],
  ["/clients/:id", ClientDetail, "clients"],
  ["/requests", RequestsPage, "requests"],
  ["/requests/:id", RequestDetail, "requests"],
  // "New quote": book an estimate visit. The owner and leads, who book visits for clients.
  ["/visits/new", NewVisitPage, "clients"],
  // Quotes are money, so owner-only. /quotes/new takes ?request_id= or ?client_id=.
  ["/quotes", QuotesPage, "owner"],
  ["/quotes/new", QuoteDetail, "owner"],
  ["/quotes/:id", QuoteDetail, "owner"],
  // Invoices are money too. They are made from a job or an accepted quote, on those pages.
  ["/invoices", InvoicesPage, "owner"],
  ["/invoices/:id", InvoiceDetail, "owner"],
  ["/price-book", PriceBookPage, "owner"],
  ["/reports", ReportsPage, "owner"],
  ["/stats", StatsPage, "owner"],
  ["/settings", SettingsPage, "owner"],
  // Bring clients and the price book over from Jobber, and download them as CSV files.
  ["/import", ImportPage, "owner"],
  // For the people who run Capleki: every business that has signed up.
  ["/admin", AdminPage, "admin"],
  ["/admin/businesses/:id", AdminBusiness, "admin"],
  ["/my-jobs", MyJobsPage, "employee"],
  ["/my-jobs/:id", MyJobDetail, "employee"],
  ["/calendar", CalendarPage, "employee"],
  ["/my-hours", TimesheetsPage, "employee"],
  // Materials still to pick up, across the jobs each person can see.
  ["/shopping", ShoppingListPage, undefined],
  ["/account", AccountPage, undefined],
  // Team chat, for everyone on the team: the conversation list, and one conversation.
  ["/chat", ChatPage, undefined],
  ["/chat/:id", ChatPage, undefined],
];

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return <Navigate to={homePath(user)} replace />;
}

export default function AppShell() {
  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop"
      >
        Skip to content
      </a>
      <SupportViewBanner />
      <NavBar />
      <ClockBanner />
      <OfflineBanner />
      <AppBillingBanner />
      <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-[calc(var(--tabbar-space)+4rem)] pt-6 sm:px-6 sm:pt-8 md:pb-16">
        <VerifyEmailBanner />
        <Suspense fallback={<Loading />}>
          <Routes>
            {/* Where the installed app opens: straight to your jobs, or the login page. */}
            <Route path="/start" element={<Home />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            {PRIVATE.map(([path, Page, allow]) => (
              <Route
                key={path}
                path={path}
                element={
                  <ProtectedRoute allow={allow}>
                    <Page />
                  </ProtectedRoute>
                }
              />
            ))}
            {/* Any other address: an old or mistyped link. */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <QuickAddButton />
      <BottomTabs />
      <ChatShell />
    </div>
  );
}
