import { ICON_BUTTON, cx } from "./styles";

// A round 44px button holding only an icon. label is what a screen reader says, and the
// tooltip; every other prop goes to the <button>.
export function IconButton({ label, title = label, className, children, ...props }) {
  return (
    <button type="button" aria-label={label} title={title} className={cx(ICON_BUTTON, className)} {...props}>
      {children}
    </button>
  );
}
