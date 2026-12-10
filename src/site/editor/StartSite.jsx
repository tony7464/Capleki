import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import ErrorMessage from "../../components/ErrorMessage";
import { Button } from "../../components/ui/Button";
import { ChevronLeftIcon } from "../../components/ui/Icons";
import AddressInput from "../AddressInput";
import { siteAddress } from "../siteHistory";
import { slugProblem, withDefaults } from "../siteUtils";
import { fieldError } from "./editorBits";

// "Start with a blank site": the owner picks its address and gets one empty Home page to
// build on. New sites otherwise start with the guided start (GuidedStart.jsx); onGuided goes
// back to it.
export default function StartSite({ suggested, businessName, onCreated, onGuided }) {
  const [slug, setSlug] = useState(suggested);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const problem = slugProblem(slug, "site");

  async function start(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Every setting from the start, so saving the settings later without changing any is not a change.
      // A new site starts with the phone bar on; older sites keep it off until their owner turns it on.
      const settings = withDefaults({ call_bar: true }, (businessName || "").slice(0, 80));
      // No pages sent: the server starts the site with one empty Home page.
      const body = { slug, settings };
      onCreated((await api("/api/site", { method: "POST", body })).site);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-12 sm:px-6">
      <Link to="/dashboard" className="mb-6 inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-fg">
        <ChevronLeftIcon /> Back to the app
      </Link>
      <h1 className="text-3xl font-bold tracking-tight text-fg">Start with a blank site</h1>
      <p className="mt-2 text-sm text-muted">
        You get one empty Home page. Add blocks and pages yourself until it is yours. Nothing is public until you press
        Publish.
      </p>
      <form onSubmit={start} className="mt-6 space-y-4">
        <AddressInput
          label="Your site's address"
          value={slug}
          onValue={setSlug}
          hint={`${siteAddress(window.location.host, slug)}. You can change it later.`}
          error={fieldError(error, "slug") || (slug && problem) || undefined}
        />
        {error && !fieldError(error, "slug") && <ErrorMessage error={error} />}
        <Button type="submit" disabled={busy || Boolean(problem)}>
          {busy ? "Setting it up…" : "Start my website"}
        </Button>
      </form>
      {onGuided && (
        <button type="button" onClick={onGuided} className="tap-target mt-10 text-sm font-medium text-muted underline underline-offset-4 hover:text-fg">
          Answer a few questions instead
        </button>
      )}
    </main>
  );
}
