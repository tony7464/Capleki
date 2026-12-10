import { formatMoney } from "../../utils/format";

// The words of the owner's Results card (ResultsCard.jsx), from GET /api/site/results:
// { days, visits, call_taps, email_taps, quote_taps, requests, quotes_sent, jobs_won,
//   won_cents, top_pages: [{ page_id, title, visits }] }.

// The periods the owner can pick, in days (the server's site_counts.PERIODS).
export const PERIODS = [7, 30, 90];
export const DEFAULT_DAYS = 30;
export const RESULTS_BUTTON = "Results";
export const CALLS_NOTE = "Calls tapped counts taps on your phone number. We cannot see if the call went through.";
export const PRIVACY_NOTE = "We do not keep who visited. Counts have no cookies. Numbers are a guide.";
export const OWN_ADDRESS_NOTE = "Visits you make to your own web address are counted too.";
export const EMPTY_WORDS = "No visits yet. Share your link to get your first ones.";
// The empty card while the site is not live (never published, or taken down): no link to share.
export const NOT_LIVE_WORDS = "Your site is not live yet. Publish it to start counting visits.";
export const TOP_PAGES = "Most visited pages";
export const LOAD_FAILED = "The results could not be loaded.";

export function resultsTitle(days) {
  return `Your website, last ${days} days`;
}

export function periodLabel(days) {
  return `${days} days`;
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// Money as the card shows it: whole dollars without ".00" ($1,840), cents only when there are some.
export function moneyWords(cents) {
  return formatMoney(cents).replace(/\.00$/, "");
}

// The four numbers, each as { key, value, words, label }: "214 visits", "9 calls tapped",
// "5 quote requests from your site", "2 jobs won, $1,840".
export function resultLines(data) {
  const number = (value) => (Number.isInteger(value) && value > 0 ? value : 0);
  const visits = number(data?.visits);
  const calls = number(data?.call_taps);
  const requests = number(data?.requests);
  const won = number(data?.jobs_won);
  const lines = [
    { key: "visits", value: visits, words: plural(visits, "visit", "visits") },
    { key: "calls", value: calls, words: plural(calls, "call tapped", "calls tapped") },
    { key: "requests", value: requests, words: plural(requests, "quote request from your site", "quote requests from your site") },
    {
      key: "won",
      value: won,
      words: won ? `${plural(won, "job won", "jobs won")}, ${moneyWords(number(data?.won_cents))}` : plural(won, "job won", "jobs won"),
    },
  ];
  // label: the words after the number, for the card's big number with its words under it.
  return lines.map((line) => ({ ...line, label: line.words.slice(String(line.value).length + 1) }));
}

// Nothing to show yet: no visits, taps or requests in the period.
export function isEmpty(data) {
  return !["visits", "call_taps", "email_taps", "quote_taps", "requests", "jobs_won"].some((key) => Number(data?.[key]) > 0);
}
