import { Link } from "react-router-dom";
import { onlinePaymentWarning } from "../utils/invoices";
import { Alert } from "./ui/Feedback";

// Shown to the owner by an invoice's Send button and pay link when the client could not
// pay it online (Stripe not connected, or not ready). Sending stays allowed: the owner may
// be taking cash or a check. stripe: the answer of GET /api/business/stripe, or null.
export default function OnlinePaymentWarning({ stripe, className }) {
  const warning = onlinePaymentWarning(stripe);
  if (!warning) return null;
  return (
    <Alert tone="warning" title={warning.title} className={className}>
      {warning.text}{" "}
      {warning.fixInSettings && (
        <Link to="/settings" className="font-medium underline">
          Set up Stripe in Settings
        </Link>
      )}
    </Alert>
  );
}
