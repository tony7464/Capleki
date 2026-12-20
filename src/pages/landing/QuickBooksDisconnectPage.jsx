import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ButtonLink } from "../../components/ui/Button";
import { LandingFooter, LandingHeader } from "./LandingPage";

const CONTACT_EMAIL = "rayos@capleki.com";

// Where Intuit sends someone after they disconnect Capleki from their QuickBooks Online
// company (the app's Disconnect URL). Public, so it works signed out. Intuit may add
// ?realmId=, the QuickBooks company id: it is only shown, never sent anywhere, and nothing
// is changed from this page.
function realmIdFrom(search) {
  const value = (new URLSearchParams(search).get("realmId") || "").trim();
  // QuickBooks company ids are digits. Anything else is not shown.
  return /^\d{1,32}$/.test(value) ? value : null;
}

export default function QuickBooksDisconnectPage() {
  const [searchParams] = useSearchParams();
  const realmId = realmIdFrom(searchParams.toString());

  useEffect(() => {
    document.title = "QuickBooks disconnected: Capleki";
    window.scrollTo({ top: 0 });
    return () => {
      document.title = "Capleki";
    };
  }, []);

  return (
    <div className="min-h-screen">
      <LandingHeader />
      <main id="main" className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight text-fg">QuickBooks Online disconnected</h1>
        <div className="mt-6 space-y-4 leading-relaxed text-muted">
          <p>
            Capleki&apos;s connection to your QuickBooks Online company has ended, or may have ended. Capleki stops
            copying invoices, clients, and payments to QuickBooks until you connect again.
          </p>
          <p>
            Nothing already copied to QuickBooks is deleted. Your invoices, clients, and payments in QuickBooks stay
            as they are.
          </p>
          {realmId && (
            <p className="text-sm">
              QuickBooks company ID: <span className="font-medium tabular-nums text-fg">{realmId}</span>
            </p>
          )}
          <p>
            To reconnect, or to check whether QuickBooks is still connected, open{" "}
            <Link to="/settings#quickbooks" className="link">
              Settings &rarr; QuickBooks
            </Link>
            . You may be asked to sign in first.
          </p>
          <p>
            <ButtonLink to="/settings#quickbooks">Open QuickBooks settings</ButtonLink>
          </p>
          <p className="text-sm">
            Didn&apos;t mean to disconnect, or need help? Email us at{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="link">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
