import { useEffect, useState } from "react";
import useBilling from "../../hooks/useBilling";
import { crewNotice, dismiss, isDismissed, paymentNotice, trialNotice, websiteNotice } from "../../utils/billingNotices";
import { ButtonLink } from "../ui/Button";
import { cx } from "../ui/styles";

const TONES = {
  neutral: "border-border bg-surface-2 text-fg",
  info: "border-primary/30 bg-primary-soft text-primary-soft-fg",
  warning: "border-warning/40 bg-warning-soft text-warning-soft-fg",
  danger: "border-danger/40 bg-danger-soft text-danger-soft-fg",
};

// One prompt or reminder: a sentence, a link, and (when allowed) a dismiss button.
// slim: the banner across the top of the app.
export function BillingNotice({ notice, slim = false, onDismiss }) {
  const [hidden, setHidden] = useState(false);
  if (!notice || hidden) return null;
  if (notice.dismissible && isDismissed(globalThis.localStorage, notice.key)) return null;
  return (
    <div
      role={notice.tone === "danger" ? "alert" : "status"}
      className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 border text-sm", TONES[notice.tone] || TONES.info, slim ? "rounded-none border-x-0 px-4 py-2 sm:px-6" : "rounded-xl px-4 py-3")}
    >
      <p className={cx("min-w-0 flex-1", slim && "mx-auto max-w-6xl")}>{notice.text}</p>
      {notice.action && notice.to && (
        <ButtonLink to={notice.to} size="sm" variant="secondary" className="shrink-0">
          {notice.action}
        </ButtonLink>
      )}
      {notice.dismissible && (
        <button
          type="button"
          aria-label="Dismiss"
          className="tap-target shrink-0 rounded-lg px-2 py-1 text-xs font-semibold underline-offset-2 hover:underline"
          onClick={() => {
            dismiss(globalThis.localStorage, notice.key);
            setHidden(true);
            onDismiss?.();
          }}
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

// The slim banner at the top of the app, for the owner only: a failed payment first, then a
// subscription set to end, then the trial in its last 7 days (or ended with no plan).
export function BillingBanner({ notices }) {
  const notice = notices.find(Boolean);
  if (!notice) return null;
  return <BillingNotice notice={notice} slim />;
}

// The app-wide banner. Owner only (useBilling asks nothing for anyone else).
export default function AppBillingBanner() {
  const { billing } = useBilling();
  return <BillingBanner notices={[paymentNotice(billing), trialNotice(billing, { place: "shell" })]} />;
}

// The Dashboard's reminders, owner only: payment problems, the trial, and crew close to the
// plan's limit. The same as the top banner, plus crew, shown as cards in the page.
export function DashboardBillingNotices() {
  const { billing } = useBilling();
  if (!billing) return null;
  const notices = [paymentNotice(billing), trialNotice(billing, { place: "dashboard" }), crewNotice(billing)].filter(Boolean);
  if (!notices.length) return null;
  return (
    <div className="space-y-2">
      {notices.map((notice) => (
        <BillingNotice key={notice.key} notice={notice} />
      ))}
    </div>
  );
}

// The Crew page: how many crew the plan allows, and an upgrade prompt when close to the limit.
export function CrewUsageNotice() {
  const { billing } = useBilling();
  const notice = crewNotice(billing, { always: true });
  return notice ? <BillingNotice notice={notice} /> : null;
}

// The website builder: the website trial's end date while it runs, or the offer of the
// Website add-on or Pro. publishedAt changes after a Publish, which may have started the trial.
export function WebsitePlanNotice({ site }) {
  const { billing, refresh } = useBilling();
  const publishedAt = site?.published_at || null;
  useEffect(() => {
    if (publishedAt) refresh();
  }, [publishedAt, refresh]);
  const notice = websiteNotice(billing, site);
  return notice ? <BillingNotice notice={notice} /> : null;
}
