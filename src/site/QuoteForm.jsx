import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { Alert } from "../components/ui/Feedback";
import { CheckIcon } from "../components/ui/Icons";
import { cx } from "../components/ui/styles";
import { RequestForm } from "../pages/PublicRequestPage";
import { quoteThanks } from "./siteUtils";

// The request form drawn inside a business's website (a RequestQuote block with mode "form").
// It is the request page's own form (RequestForm in pages/PublicRequestPage.jsx): the same
// boxes, the same checks, the same box for consent to texts with the same words, and every
// guard the server has (the bot trap, the form token, the too-fast check, the photo limits).
// The request is sent with came_from "website", so the owner sees "From your website".
// token: the request form's token (siteUtils.requestToken). site: the site, from SiteContext.
// demo: the editor or the owner's preview, where the form is there to look at and cannot be
// sent. fallback: what to show when the form cannot be used (the band's own button).
//
// It takes the site's look: its light or dark colors, its corners and its color on Send.

const CARD = "space-y-5 rounded-[var(--site-radius,1.4rem)] border border-border bg-surface p-4 text-fg shadow-card sm:p-6";
const SEND_STYLE = { background: "var(--site-color)", color: "var(--site-on-color)", borderRadius: "var(--site-button-radius,1.05rem)" };
// Said over the form in the editor and the preview.
export const DEMO_NOTE = "The form works on your live site.";
// Said under a form that was open, when loading it again (after the server said it changed)
// found it turned off or could not reach it. What was typed stays in the boxes.
export const STUCK_NOTE = "The form cannot take your request just now. What you typed is still here.";

function fetchForm(token) {
  return api(`/api/public/requests/${encodeURIComponent(token)}`, { skipAuth: true });
}

export default function QuoteForm({ token, site, demo = false, fallback = null }) {
  // status: loading | open | closed | failed | sent
  // stuck: the open form was loaded again and is now off or out of reach (STUCK_NOTE).
  const [state, setState] = useState({ status: "loading", form: null, stuck: false });
  const thanks = useRef(null);
  // The app's colors for the form follow the site's light or dark look, not the app's theme.
  const look = site.settings?.mode === "dark" ? "dark" : "site-light";
  const sample = useMemo(() => ({ business_name: site.name || "", service_types: [], form_token: null }), [site.name]);

  const take = useCallback((form) => setState({ status: form.accepting ? "open" : "closed", form }), []);

  useEffect(() => {
    if (demo) return undefined;
    let cancelled = false;
    fetchForm(token)
      .then((form) => !cancelled && take(form))
      .catch(() => !cancelled && setState({ status: "failed", form: null }));
    return () => {
      cancelled = true;
    };
  }, [token, demo, take]);

  // Once sent, the long form is swapped for a short thanks. Bring it into view and give it the
  // focus, so a visitor who pressed Send at the bottom sees it, and the keyboard is not lost.
  useEffect(() => {
    if (state.status !== "sent" || !thanks.current) return;
    thanks.current.scrollIntoView?.({ block: "center" });
    thanks.current.focus?.({ preventScroll: true });
  }, [state.status]);

  // The server said the form changed while it was open: load it again, keeping what was typed.
  // When it is now turned off or out of reach, the form stays with what was typed, and a note
  // and the band's button show under it, instead of the form going away.
  async function reload() {
    try {
      const form = await fetchForm(token);
      setState((current) => ({ ...current, form: form.accepting ? form : current.form, stuck: !form.accepting }));
      return form;
    } catch {
      setState((current) => ({ ...current, stuck: true }));
      return null;
    }
  }

  if (demo) {
    return (
      <div className={look}>
        <p className="mb-3 text-center text-sm" style={{ color: "inherit" }}>{DEMO_NOTE}</p>
        <RequestForm token={token} form={sample} demo className={CARD} sendStyle={SEND_STYLE} onReload={async () => null} onSent={() => {}} />
      </div>
    );
  }
  // While it loads, the band's button is there too, so a slow connection still has a way to ask.
  if (state.status === "loading") {
    return (
      <div className="text-center">
        <p role="status" className="text-base opacity-90">
          Loading the form…
        </p>
        {fallback && <div className="mt-4">{fallback}</div>}
      </div>
    );
  }
  // Turned off, or not reachable: the band's button to the request page (or a call) instead.
  if (state.status === "closed" || state.status === "failed") return <div className="text-center">{fallback}</div>;
  if (state.status === "sent") {
    return (
      <div className={look}>
        <div ref={thanks} tabIndex={-1} role="status" className={cx(CARD, "flex items-start gap-3 outline-none")}>
          <CheckIcon className="mt-0.5 h-5 w-5 shrink-0 text-success" />
          <p className="text-base">{quoteThanks(state.form?.business_name || site.name)}</p>
        </div>
      </div>
    );
  }
  return (
    <div className={look}>
      <RequestForm
        token={token}
        form={state.form}
        cameFrom="website"
        className={CARD}
        sendStyle={SEND_STYLE}
        onReload={reload}
        onSent={() => setState((current) => ({ ...current, status: "sent", stuck: false }))}
      />
      {state.stuck && (
        <div className="mt-4 space-y-4 text-center">
          <Alert tone="warning">{STUCK_NOTE}</Alert>
          {fallback}
        </div>
      )}
    </div>
  );
}
