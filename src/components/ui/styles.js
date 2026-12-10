// Class helpers shared by the UI components. Kept out of .jsx files so Fast Refresh
// only sees components there.

export function cx(...classes) {
  return classes.filter(Boolean).join(" ");
}

// tap-target (index.css) makes the place to tap at least 44px on touch screens, whatever
// the size below, so the sizes can stay compact.
const BUTTON_BASE =
  "tap-target inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold " +
  "transition duration-150 active:scale-[.97] disabled:pointer-events-none disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55";

const BUTTON_VARIANTS = {
  primary: "bg-brand text-primary-fg shadow-glow hover:-translate-y-px hover:brightness-110",
  secondary: "border border-border-strong bg-surface text-fg shadow-card hover:bg-surface-2",
  ghost: "text-muted hover:bg-surface-2 hover:text-fg",
  soft: "bg-primary-soft text-primary-soft-fg hover:bg-surface-3",
  danger: "bg-danger text-danger-fg shadow-card hover:bg-danger-hover",
  "danger-outline": "border border-danger/45 text-danger hover:bg-danger-soft",
};

const BUTTON_SIZES = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-5 text-base",
  icon: "h-9 w-9",
};

export function buttonClass({ variant = "primary", size = "md", block = false, className } = {}) {
  return cx(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], block && "w-full", className);
}

export const BADGE_TONES = {
  neutral: "bg-neutral-soft text-neutral-soft-fg",
  primary: "bg-primary-soft text-primary-soft-fg",
  success: "bg-success-soft text-success-soft-fg",
  warning: "bg-warning-soft text-warning-soft-fg",
  danger: "bg-danger-soft text-danger-soft-fg",
};

export const STATUS_TONES = {
  scheduled: "primary",
  completed: "success",
  cancelled: "neutral",
};

// Service request statuses.
export const REQUEST_STATUS_TONES = {
  new: "primary",
  quoted: "warning",
  won: "success",
  lost: "neutral",
};

// Quote statuses.
export const QUOTE_STATUS_TONES = {
  draft: "neutral",
  sent: "primary",
  accepted: "success",
  declined: "danger",
};

// Invoice statuses.
export const INVOICE_STATUS_TONES = {
  draft: "neutral",
  sent: "primary",
  paid: "success",
  void: "neutral",
};

// A text box typed in often on a phone (chat). Like the app's "field", but 44px tall and
// 16px text at every width, so an iPhone never zooms in, also when it is held sideways.
export const TOUCH_FIELD =
  "block w-full rounded-lg border border-field-border bg-surface px-3 py-2.5 text-base text-fg shadow-card " +
  "placeholder:text-subtle focus:border-primary focus:ring-4 focus:ring-ring focus:outline-none";

// A round button holding only an icon, 44px across, for headers and toolbars (chat's
// close, back and menu buttons). components/ui/IconButton.jsx draws a <button> with it;
// a link that looks the same uses the class directly.
export const ICON_BUTTON =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg " +
  "disabled:opacity-55";

// A small icon button at the end of a list row (edit, remove). 28px with a mouse; a real
// 44px on touch screens, so two side by side never share a place to tap.
export const ROW_ICON_BUTTON =
  "mt-1.5 flex shrink-0 items-center justify-center rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-fg " +
  "disabled:opacity-55 pointer-coarse:mt-0 pointer-coarse:h-11 pointer-coarse:w-11";
