import { Link } from "react-router-dom";
import useBilling from "../../hooks/useBilling";
import { upgradeLink } from "../../utils/billing";
import { nextTextPlan } from "../../utils/billingNotices";

// The plan above this one, for a higher daily text cap. Pro has the highest.

// Under a "text limit used up" message, for the owner only: a link to the upgrade panel with
// the next plan picked. Nothing for crew, support, or a business already on Pro.
export default function TextLimitUpgrade() {
  const { billing } = useBilling();
  const next = nextTextPlan(billing);
  if (!next) return null;
  const name = next === "crew" ? "Crew" : "Pro";
  return (
    <span className="block mt-1">
      <Link to={upgradeLink({ plan: next })} className="font-medium underline">
        Upgrade to {name} for a higher daily text limit
      </Link>
    </span>
  );
}
