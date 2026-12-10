// The domain wizard (DomainWizard.jsx): its words, the steps for each company an address is
// bought from, what each record's check reads as, and the auto check's timing.

export const WIZARD_TITLE = "Use your own web address";
export const STEPS = ["Your address", "Add two records where you bought it", "We check it", "Turning on the lock"];

export const ADDRESS_PLACEHOLDER = "e.g. www.smithplumbing.com";
export const ADDRESS_HELP = "You need to own it already. Buy one from GoDaddy, Namecheap, Squarespace or Cloudflare if you do not.";
export const WWW_HELP = "Use the www address. Then, where you bought it, set smithplumbing.com to forward to www.smithplumbing.com.";
export const TAKES_TIME = "Changes can take up to an hour to show.";
export const TOO_MANY = "We checked a lot. Try again in a few minutes.";
export const NOT_CHECKED = "We could not check just now. Try again in a minute.";
// Under "Check now" while the auto check runs, and once it has ended.
export const AUTO_LINE = "We also check by ourselves every 2 minutes while this is open.";
export const AUTO_DONE = "Press Check now to look again.";
export const LOCK_WORDS = "We are turning on the secure lock (https) for your address. This takes up to 1 business day. We will email you when it is live.";
export const connectedWords = (domain) => `Connected. Your site is live at ${domain}.`;

// Where the site's own web address is at, in one line (Site settings). domain: site.domain.
export function ownAddressLine(domain) {
  if (!domain?.name) return "Use an address you own, like www.smithplumbing.com.";
  if (domain.connected) return connectedWords(domain.name);
  return `${domain.name} is not connected yet. Open the steps to see what is left.`;
}

// The auto check: every 2 minutes while the wizard is open, the first one at once, and none
// after 15 minutes. That is at most 8, well under the server's 30 checks an hour per owner.
export const AUTO_EVERY = 2 * 60 * 1000;
export const AUTO_FOR = 15 * 60 * 1000;
export const AUTO_MOST = 8;
// What a check answers to end the auto check: too many checks (429), or nothing left to wait for.
export const STOP = "stop";

// Runs check() on that schedule. check() may answer STOP (or a promise of it) to end it.
// Returns { stop() }, for when the wizard closes or "Check now" says to stop.
// onEnd() is told once when it ends by itself: a check answered STOP, or the last check of the
// schedule has answered. Not when stop() is called from outside.
export function autoCheck(check, { every = AUTO_EVERY, lasts = AUTO_FOR, most = AUTO_MOST, onEnd } = {}) {
  const started = Date.now();
  let count = 0;
  let timer = null;
  let stopped = false;
  let ended = false;

  function end() {
    if (ended) return;
    ended = true;
    onEnd?.();
  }

  function stop() {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function run() {
    timer = null;
    if (stopped) return;
    count += 1;
    // The next one is set now, so a slow answer does not push the schedule back.
    const next = Date.now() - started + every;
    const more = count < most && next < lasts;
    if (more) timer = setTimeout(run, every);
    const after = (answer) => {
      if (stopped) return;
      if (answer === STOP) {
        stop();
        end();
      } else if (!more) {
        stopped = true;
        end();
      }
    };
    Promise.resolve()
      .then(check)
      .then(after, () => after(null));
  }

  timer = setTimeout(run, 0);
  return { stop, count: () => count };
}

// What a record's check reads as. state: "ok", "missing", "wrong" or "unknown".
export function recordWord(kind, state) {
  if (state === "ok") return "Found";
  if (state === "missing") return "Not found yet";
  if (state === "wrong") return kind === "txt" ? "Found, but it holds a different code" : "Found, but it points somewhere else";
  if (state === "unknown") return "Could not check just now";
  return "";
}

// Whether both records are in place: the address can then be connected on our side.
export function bothFound(steps) {
  return steps?.cname === "ok" && steps?.txt === "ok";
}

// Where the wizard opens: the address box when there is none, the lock step once it is
// connected, and the records otherwise.
export function firstStep(domain) {
  if (!domain?.name) return 0;
  return domain.connected ? 3 : 1;
}

// The two-part endings, as in acme.co.uk (the server's site_hosts._SECOND_LEVEL).
const SECOND_LEVEL = new Set(["co", "com", "net", "org", "gov", "gob", "edu", "ac", "or", "ne"]);

// An address split for a company's DNS page: the bought name (smithplumbing.com), the part
// in front of it (www), and the TXT record's part (_capleki.www).
export function addressParts(domain, proofName) {
  const labels = String(domain || "").split(".").filter(Boolean);
  const twoPart = labels.length >= 3 && labels.at(-1).length === 2 && SECOND_LEVEL.has(labels.at(-2));
  const keep = twoPart ? 3 : 2;
  const bare = labels.slice(-keep).join(".");
  const host = labels.slice(0, -keep).join(".") || "@";
  const end = `.${domain}`;
  const proofHost = proofName && proofName.endsWith(end) ? `${proofName.slice(0, -end.length)}.${host}` : `_capleki.${host}`;
  return { bare, host, proofHost, www: host === "www" };
}

export const COMPANIES = [
  { key: "godaddy", name: "GoDaddy" },
  { key: "namecheap", name: "Namecheap" },
  { key: "squarespace", name: "Squarespace" },
  { key: "cloudflare", name: "Cloudflare" },
  { key: "other", name: "Other" },
];

// The steps at one company, 3 or 4 of them. parts: addressParts(). The forwarding step is
// there only for a www address: the bare name then has to lead to it.
export function companySteps(company, parts) {
  const { bare, host, proofHost, www } = parts;
  const forward = (where) => (www ? [`${where} ${bare} to https://www.${bare}.`] : []);
  // The two records, in the words each company's DNS page uses. tip: added to the CNAME step.
  const records = (name, value, tip = "", txtValue = value) => [
    `Add a CNAME record. ${name}: ${host}. ${value}: the address in the first row above.${tip}`,
    `Add a TXT record. ${name}: ${proofHost}. ${txtValue}: the code in the second row above.`,
  ];
  switch (company) {
    case "godaddy":
      return [
        `Sign in to GoDaddy. Open My Products, then DNS next to ${bare}.`,
        ...records("Name", "Value", ` If a ${host} record is there already, edit it instead.`),
        ...forward("Under Forwarding, forward"),
      ];
    case "namecheap":
      return [
        `Sign in to Namecheap. Open Domain List, press Manage next to ${bare}, then open Advanced DNS.`,
        ...records("Host", "Value"),
        ...forward("Add a URL Redirect Record for @ that sends"),
      ];
    case "squarespace":
      return [
        `Sign in to Squarespace Domains and pick ${bare}. Open DNS, then DNS Settings.`,
        ...records("Host", "Data"),
        ...forward("Under Domain forwarding, forward"),
      ];
    case "cloudflare":
      return [
        `Sign in to Cloudflare, pick ${bare}, then open DNS and Records.`,
        ...records("Name", "Target", " Set Proxy status to DNS only (grey cloud).", "Content"),
        ...forward("Under Rules, add a Redirect Rule that sends"),
      ];
    default:
      return [
        "Sign in where you bought the address and find its DNS settings.",
        ...records("Name", "Value"),
        ...forward("Find domain forwarding, and forward"),
      ];
  }
}
