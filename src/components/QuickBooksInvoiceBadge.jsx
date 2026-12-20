import { Badge } from "../components/ui/Badge";

// The QuickBooks copy of one invoice, as the API reports it (quickbooks_status). null when the
// business has no QuickBooks connection, or the invoice is a draft.
const QUICKBOOKS_INVOICE_BADGES = {
  copied: { label: "Copied to QuickBooks", tone: "success" },
  waiting: { label: "Waiting for QuickBooks", tone: "neutral" },
  problem: { label: "QuickBooks problem", tone: "warning" },
  voided: { label: "Voided in QuickBooks", tone: "neutral" },
};

function quickBooksInvoiceBadge(status) {
  return (status && QUICKBOOKS_INVOICE_BADGES[status]) || null;
}

export default function QuickBooksInvoiceBadge({ invoice, className }) {
  const badge = quickBooksInvoiceBadge(invoice?.quickbooks_status);
  if (!badge) return null;
  const problem = invoice.quickbooks_status === "problem" && invoice.quickbooks_error;
  return (
    <Badge tone={badge.tone} className={className} title={problem ? invoice.quickbooks_error : undefined}>
      {badge.label}
    </Badge>
  );
}
