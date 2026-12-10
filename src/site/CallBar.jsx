import { onLinkClick } from "./countHit";
import { useSite } from "./SiteContext";
import { cx } from "../components/ui/styles";
import { requestHref, telHref } from "./siteUtils";

// Room for the bar under the footer: its buttons (3rem) and the space around them
// (0.75rem above and below), plus the iPhone's home bar. The buttons' words stay on one line
// (long ones end in "…"), so the bar is never taller than this room.
const BAR_HEIGHT = "h-[calc(4.5rem+env(safe-area-inset-bottom))]";
const BUTTON = "inline-flex h-12 min-w-0 flex-1 items-center justify-center rounded-[var(--site-button-radius,1.05rem)] px-4 text-base font-semibold no-underline";

// The phone bar (settings.call_bar): "Call" and "Get a quote" buttons along the bottom of
// phones, on screen while visitors scroll. Wider screens never show it.
// - Call: only with a phone number the header may show (show_phone on).
// - Get a quote: only when the site has its request form's link (request_url). The server
//   sends it while the bar is on; with the request form turned off there is none.
// With neither, there is no bar. Under the footer it leaves room the size of the bar, so it
// never covers the end of the page. In the editor it is drawn at the end of the page, not
// fixed, so it does not cover the blocks being edited. On the live site each tap is counted
// for the owner's Results (countHit.js): a call, or a tap on the quote button.
export default function CallBar() {
  const context = useSite();
  const { site, editing } = context;
  const { settings } = site;
  if (!settings.call_bar) return null;
  const call = settings.show_phone ? telHref(settings.phone) : null;
  const quote = requestHref(site);
  if (!call && !quote) return null;
  // The header button's own words, when that button goes to the request form too.
  const quoteLabel = (settings.cta === "request" && settings.cta_label) || "Get a quote";

  return (
    <>
      {!editing && <div aria-hidden="true" className={cx(BAR_HEIGHT, "sm:hidden")} />}
      <div
        data-call-bar=""
        className={cx("border-t px-3 pt-3 sm:hidden", !editing && "fixed inset-x-0 bottom-0 z-30")}
        style={{ borderColor: "var(--site-border)", background: "var(--site-bg)", paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}
      >
        <nav aria-label="Call or get a quote" className="mx-auto flex max-w-5xl gap-3">
          {call && (
            <a href={call} onClick={onLinkClick(context, "call")} className={BUTTON} style={{ border: "2px solid currentColor", color: "var(--site-accent)" }}>
              <span className="truncate">Call</span>
            </a>
          )}
          {quote && (
            <a
              href={quote}
              onClick={onLinkClick(context, "quote")}
              target="_blank"
              rel="noopener noreferrer"
              className={BUTTON}
              style={{ background: "var(--site-color)", color: "var(--site-on-color)" }}
            >
              <span className="truncate">{quoteLabel}</span>
            </a>
          )}
        </nav>
      </div>
    </>
  );
}
