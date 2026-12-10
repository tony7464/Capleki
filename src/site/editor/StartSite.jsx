import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import ErrorMessage from "../../components/ErrorMessage";
import { Button } from "../../components/ui/Button";
import { ChevronLeftIcon } from "../../components/ui/Icons";
import AddressInput from "../AddressInput";
import { siteAddress } from "../siteHistory";
import { slugProblem, starterPages, withDefaults } from "../siteUtils";
import { fieldError } from "./editorBits";

// Starting a site: the owner picks its address and gets a ready-made site to change.
export default function StartSite({ suggested, businessName, onCreated }) {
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
      const body = { slug, settings, pages: starterPages(businessName) };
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
      <h1 className="text-3xl font-bold tracking-tight text-fg">Build your website</h1>
      <p className="mt-2 text-sm text-muted">
        You get a ready-made site with four pages: Home, Services, About, and Contact. Your services come from your price
        book and the buttons lead to your request form. Then drag blocks around and change the words until it is yours.
        Nothing is public until you press Publish.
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
    </main>
  );
}
