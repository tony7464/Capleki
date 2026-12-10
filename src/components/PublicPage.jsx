import { telHref } from "../site/siteUtils";
import ThemeToggle from "./ThemeToggle";
import { CheckIcon, InfoIcon } from "./ui/Icons";
import { cx } from "./ui/styles";

// The frame for pages clients open from a link (request form, quote, invoice): no menu,
// no login, a theme toggle, and a small footer.
export function PublicShell({ title, footer, children }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-xl items-center justify-end px-4 pt-3 print:hidden sm:px-6">
        <ThemeToggle />
      </div>
      <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 pb-10 sm:px-6">
        {title}
        {children}
      </main>
      <footer className="px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center text-xs text-subtle">
        {footer}
      </footer>
    </div>
  );
}

// The business's initial and name, or fallback when it has not set a name.
export function BusinessHeading({ name, fallback, subtitle }) {
  return (
    <header className="mb-5 flex items-center gap-3 sm:mb-6">
      <span
        aria-hidden="true"
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand font-display text-xl font-bold text-primary-fg shadow-glow"
      >
        {name ? name.trim().charAt(0).toUpperCase() : <CheckIcon className="h-6 w-6" />}
      </span>
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-fg [overflow-wrap:anywhere] sm:text-2xl">{name || fallback}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
    </header>
  );
}

// A link to call the business, for lines that say "contact the business" (the pay page, and
// any other public page). phone: the number the owner set for customers in Settings.
// Nothing is drawn without one.
export function CallBusiness({ name, phone, className = "" }) {
  if (!phone) return null;
  const href = telHref(phone);
  // The link dials digits only (telHref); the number shows as typed. With nothing to dial
  // in what was typed ("ask for Sam"), it is plain words, not a dead link.
  if (!href) return <span className={`font-medium ${className}`}>Call {name || "the business"}: {phone}</span>;
  return (
    <a href={href} className={`tap-target inline-block font-medium underline underline-offset-2 ${className}`}>
      Call {name || "the business"}: {phone}
    </a>
  );
}

const TONES = {
  neutral: "bg-surface-2 text-muted",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

// A centered message card: thank-you, link not found, and so on.
export function StatusCard({ icon: Icon = InfoIcon, tone = "neutral", title, children }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-6 text-center shadow-card sm:p-8">
      <span className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${TONES[tone]}`}>
        <Icon className="h-6 w-6" />
      </span>
      <h2 className="mt-4 text-lg font-semibold text-fg">{title}</h2>
      <div className="mt-2 text-sm text-muted">{children}</div>
    </section>
  );
}

const BANNER_TONES = {
  success: "border-success/30 bg-success-soft text-success-soft-fg",
  warning: "border-warning/30 bg-warning-soft text-warning-soft-fg",
  neutral: "border-border bg-surface-2 text-fg",
  info: "border-primary/25 bg-primary-soft text-primary-soft-fg",
};

// A wide banner above a quote or invoice, for every state where it cannot be answered or paid.
export function Banner({ icon: Icon, tone, title, children }) {
  return (
    <div role="status" className={cx("mb-4 flex gap-3 rounded-2xl border p-4 sm:p-5", BANNER_TONES[tone])}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface/70">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 text-sm">
        <p className="text-base font-semibold">{title}</p>
        {children && <div className="mt-0.5 opacity-90">{children}</div>}
      </div>
    </div>
  );
}
