import { useEffect, useState } from "react";
import { api } from "../../api";
import { Button } from "../../components/ui/Button";
import { CheckIcon, CopyIcon } from "../../components/ui/Icons";
import { cx } from "../../components/ui/styles";
import { COPY_FAILED, copyText } from "../../utils/clients";
import {
  CALLS_NOTE,
  DEFAULT_DAYS,
  EMPTY_WORDS,
  NOT_LIVE_WORDS,
  isEmpty,
  LOAD_FAILED,
  OWN_ADDRESS_NOTE,
  PERIODS,
  periodLabel,
  PRIVACY_NOTE,
  resultLines,
  resultsTitle,
  TOP_PAGES,
} from "./results";

// What the owner's website did: visits, calls tapped, quote requests sent from it, and jobs
// won from those (GET /api/site/results). In the website editor (its "Results" button) and on
// the dashboard while the site is live.
// siteUrl: the live site's address, for "Copy link". ownAddress: the site has its own web
// address, where the owner's own visits are counted too. load: api (a test passes its own).
// initial: the period's first answer, when it is already known (a test passes one).
export default function ResultsCard({ siteUrl, ownAddress = false, load = api, initial = null }) {
  const [days, setDays] = useState(initial?.days || DEFAULT_DAYS);
  // What was loaded, with the period it is for, so a slow answer never shows under another.
  const [loaded, setLoaded] = useState(initial ? { days: initial.days, data: initial } : null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let cancelled = false;
    load(`/api/site/results?days=${days}`)
      .then((data) => !cancelled && setLoaded({ days, data }))
      .catch((error) => !cancelled && setLoaded({ days, error }));
    return () => {
      cancelled = true;
    };
  }, [days, load, tries]);

  const current = loaded?.days === days ? loaded : null;
  return <ResultsBody days={days} current={current} onDays={setDays} onRetry={() => setTries((value) => value + 1)} siteUrl={siteUrl} ownAddress={ownAddress} />;
}

// The card itself, drawn from what was loaded (current: { data } or { error }, or null while loading).
export function ResultsBody({ days, current, onDays, onRetry, siteUrl, ownAddress }) {
  const titleId = `results-title-${days}`;
  const data = current?.data;
  return (
    <section aria-labelledby={titleId} className="space-y-4 rounded-2xl border border-border bg-surface p-4 text-fg shadow-card sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId} className="text-lg font-semibold">{resultsTitle(days)}</h2>
        <div role="group" aria-label="Period" className="inline-flex rounded-xl border border-border bg-surface-2 p-0.5">
          {PERIODS.map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={choice === days}
              onClick={() => onDays(choice)}
              className={cx(
                "min-h-9 rounded-lg px-3 text-sm font-medium max-md:min-h-11",
                choice === days ? "bg-surface text-fg shadow-card" : "text-muted hover:text-fg",
              )}
            >
              {periodLabel(choice)}
            </button>
          ))}
        </div>
      </div>

      {!current && <p className="text-sm text-muted" role="status">Loading…</p>}
      {current?.error && (
        <div className="space-y-3" role="alert">
          <p className="text-sm">{LOAD_FAILED}</p>
          <Button variant="secondary" className="max-md:h-11" onClick={onRetry}>Try again</Button>
        </div>
      )}
      {data && (isEmpty(data) ? <Empty siteUrl={siteUrl} /> : <Numbers data={data} />)}

      <div className="space-y-1 text-xs text-muted">
        <p>{CALLS_NOTE}</p>
        <p>{PRIVACY_NOTE}</p>
        {ownAddress && <p>{OWN_ADDRESS_NOTE}</p>}
      </div>
    </section>
  );
}

function Numbers({ data }) {
  const pages = Array.isArray(data.top_pages) ? data.top_pages : [];
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {resultLines(data).map((line) => (
          <li key={line.key} className="rounded-xl border border-border bg-surface-2 p-3 text-sm">
            {/* The number big, then what it counts; read out as one: "214 visits". */}
            <span aria-hidden="true" className="block font-display text-2xl font-bold tabular-nums tracking-tight">{line.value}</span>
            <span aria-hidden="true" className="block text-muted [overflow-wrap:anywhere]">{line.label}</span>
            <span className="sr-only">{line.words}</span>
          </li>
        ))}
      </ul>
      {pages.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">{TOP_PAGES}</h3>
          <ol className="mt-1 divide-y divide-border text-sm">
            {pages.map((page) => (
              <li key={page.page_id ?? "removed"} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0 [overflow-wrap:anywhere]">{page.title}</span>
                <span className="shrink-0 tabular-nums text-muted">{page.visits}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}

function Empty({ siteUrl }) {
  // null, "copied", or "failed".
  const [copied, setCopied] = useState(null);
  async function copy() {
    setCopied(await copyText(globalThis.navigator?.clipboard, siteUrl));
  }
  return (
    <div className="space-y-3">
      <p className="text-sm">{siteUrl ? EMPTY_WORDS : NOT_LIVE_WORDS}</p>
      {siteUrl && (
        <Button variant="secondary" className="max-md:h-11" onClick={copy}>
          {copied === "copied" ? <CheckIcon className="h-4 w-4 text-success" /> : <CopyIcon />}
          {copied === "copied" ? "Copied" : "Copy link"}
        </Button>
      )}
      {copied === "failed" && (
        <p role="alert" className="text-sm font-medium text-danger [overflow-wrap:anywhere]">
          {COPY_FAILED} {siteUrl}
        </p>
      )}
    </div>
  );
}
