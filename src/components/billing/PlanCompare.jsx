import { Checkbox } from "../Field";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { CheckIcon, SendIcon, UsersIcon } from "../ui/Icons";
import { cx } from "../ui/styles";
import { ANNUAL_MONTHS_FREE, PLANS, annualMonthly, annualPrice, crewLabel } from "../../config/plans";
import {
  WEBSITE_ADDON_MONTHLY,
  cardActionLabel,
  choiceLabel,
  choicePrice,
  cleanChoice,
  pickPlan,
  priceLabel,
  showPopular,
  websiteLine,
  yearlySavings,
} from "../../utils/billing";

// The compare/upgrade panel: Monthly/Yearly, the three plans side by side, and the Website
// add-on. Picking a card only picks; the billing card below it then subscribes (Stripe
// Checkout) or previews and confirms the change.
//
// choice: { plan, interval, website }, the one picked.
// current: the choice the business pays for now, or null when it has no subscription.
// subscribed: whether it pays for a plan now.
// onChange(choice): a card, the add-on or the interval was picked.
// disabled: nothing can be picked right now (a request is running, or support is looking).
export default function PlanCompare({ choice, current = null, subscribed = false, onChange, disabled = false }) {
  const yearly = choice.interval === "year";
  const currentPlan = subscribed && current ? current.plan : null;
  const setInterval = (interval) => onChange(cleanChoice({ ...choice, interval }));
  const addonYearly = WEBSITE_ADDON_MONTHLY * (12 - ANNUAL_MONTHS_FREE);

  return (
    <div className="space-y-5">
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="inline-flex rounded-full border border-border bg-surface-2 p-1" role="group" aria-label="Billing period">
          {[
            ["month", "Monthly"],
            ["year", `Yearly (${ANNUAL_MONTHS_FREE} months free)`],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={choice.interval === value}
              disabled={disabled}
              onClick={() => setInterval(value)}
              className={cx(
                "min-h-11 rounded-full px-4 py-1.5 text-sm font-semibold transition sm:min-h-9",
                choice.interval === value ? "bg-brand text-primary-fg shadow-glow" : "text-muted hover:text-fg",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {yearly && (
          <p className="text-sm text-muted">
            Yearly includes {ANNUAL_MONTHS_FREE} months free. Crew is ${annualPrice(PLANS[1]).toLocaleString("en-US")} a year
            instead of ${(PLANS[1].monthly * 12).toLocaleString("en-US")}.
          </p>
        )}
      </div>

      <ul className="grid items-stretch gap-4 lg:grid-cols-3" aria-label="Plans">
        {PLANS.map((plan) => {
          const picked = choice.plan === plan.id;
          const isCurrent = currentPlan === plan.id;
          const popular = showPopular(plan, currentPlan);
          return (
            <li
              key={plan.id}
              className={cx(
                "relative flex flex-col rounded-2xl border bg-surface p-5",
                picked ? "border-primary ring-2 ring-primary/40" : popular ? "border-primary/50" : "border-border",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-lg font-bold text-fg">{plan.name}</h4>
                {isCurrent && <Badge tone="success">Your plan</Badge>}
                {popular && !isCurrent && <Badge tone="primary">Most popular</Badge>}
              </div>
              <p className="mt-1 text-sm text-muted">{plan.blurb}</p>
              <p className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold tracking-tight tabular-nums text-fg">
                  ${yearly ? annualMonthly(plan) : plan.monthly}
                </span>
                <span className="text-muted">/ month</span>
              </p>
              <p className="mt-1 text-sm text-muted">
                {yearly ? `$${annualPrice(plan)} billed once a year, save $${yearlySavings(plan.monthly, ANNUAL_MONTHS_FREE)}` : "Billed monthly"}
              </p>
              <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-fg">
                <UsersIcon className="h-4 w-4 text-primary" /> {crewLabel(plan)}
              </p>
              <p className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-fg">
                <SendIcon className="h-4 w-4 text-primary" /> Up to {plan.textsPerDay} customer texts a day
              </p>
              <ul className="mt-3 flex-1 space-y-2 text-sm">
                {[...plan.features, websiteLine(plan)].map((feature) => (
                  <li key={feature} className="flex gap-2 text-fg">
                    <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                    {feature}
                  </li>
                ))}
              </ul>
              <Button
                variant={picked ? "primary" : "secondary"}
                aria-pressed={picked}
                disabled={disabled}
                onClick={() => onChange(pickPlan(choice, plan.id))}
                className="mt-5 w-full"
              >
                {picked ? "Selected" : cardActionLabel(plan, { subscribed, currentPlan })}
              </Button>
            </li>
          );
        })}
      </ul>

      {choice.plan === "pro" ? (
        <p className="text-sm text-muted">
          Pro includes your website
          {current?.website && current.plan !== "pro" ? `, so the $${WEBSITE_ADDON_MONTHLY} add-on comes off` : ""}.
        </p>
      ) : (
        <div className="rounded-2xl border border-border bg-surface-2 p-4">
          <Checkbox
            name="website"
            label="Add the Website"
            description={`Your own business website, $${WEBSITE_ADDON_MONTHLY} a month ($${addonYearly} a year, save $${yearlySavings(
              WEBSITE_ADDON_MONTHLY,
              ANNUAL_MONTHS_FREE,
            )}). Included in Pro. It is billed ${yearly ? "yearly" : "monthly"}, the same as your plan.`}
            checked={choice.website}
            disabled={disabled}
            onChange={(event) => onChange(cleanChoice({ ...choice, website: event.target.checked }))}
          />
        </div>
      )}

      <p className="text-sm font-medium text-fg" aria-live="polite">
        Picked: {choiceLabel(choice)}, {priceLabel(choicePrice(
          PLANS.find((plan) => plan.id === choice.plan) || PLANS[0],
          choice.interval,
          choice.website,
          ANNUAL_MONTHS_FREE,
        ), choice.interval)}
      </p>
    </div>
  );
}
