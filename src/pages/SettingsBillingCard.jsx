import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { BillingNotice } from "../components/billing/BillingNotice";
import PlanCompare from "../components/billing/PlanCompare";
import CardLoad from "../components/CardLoad";
import ErrorMessage from "../components/ErrorMessage";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Alert } from "../components/ui/Feedback";
import { planById } from "../config/plans";
import { useAuth } from "../context/useAuth";
import { usePageRestored, useRetryAsync, useScrollToCard } from "../hooks";
import {
  UPGRADE_PARAMS,
  applyUpgradeLink,
  canOpenUpgrade,
  RETURN_MESSAGES,
  billingErrorText,
  choiceLabel,
  choiceOf,
  forgetPickedPlan,
  mixedChangeNote,
  isSubscribed,
  pendingLine,
  pickedPlan,
  readUpgradeLink,
  previewLine,
  sameChoice,
  statusBadge,
  statusLines,
} from "../utils/billing";
import { crewNotice, downgradeCapNote, textsUsageLine, websiteNotice } from "../utils/billingNotices";
import { formatMoney } from "../utils/format";
import { inSupportView } from "../utils/roles";

const PATH = "/api/billing";

function post(path, body) {
  return api(`${PATH}/${path}`, { method: "POST", body: body || {} });
}

// A failed billing call: the server's message, and Stripe's own reason when it gave one
// (stripe_detail, with anything that looks like a key already removed by the server).
function BillingError({ error }) {
  if (!error) return null;
  const text = billingErrorText(error);
  if (!text) return <ErrorMessage error={error} />;
  const detail = error.data?.stripe_detail;
  return (
    <Alert tone="danger" title={text}>
      {detail ? <span className="break-words">Stripe said: {detail}</span> : null}
    </Alert>
  );
}

// Change plan: pick on the compare panel, see what it costs and when it starts, then confirm.
function ChangePlan({ account, hasPending, initial, onChanged, onClose }) {
  const [choice, setChoice] = useState(() => initial || choiceOf(account));
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  function choose(next) {
    setChoice(next);
    setPreview(null);
    setError(null);
  }

  async function run(work) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const current = choiceOf(account);
  // Choosing what they already have only does something when a change is waiting (it drops it).
  const nothingToDo = sameChoice(choice, current) && !hasPending;
  // An upgrade and a downgrade at once is refused by the server; say so here first.
  const mixed = mixedChangeNote(current, choice);
  const check = () => run(async () => setPreview(await post("preview", choice)));
  const confirm = () =>
    run(async () => {
      const result = await post("change", { ...choice, proration_date: preview?.proration_date });
      onChanged(result);
    });

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-fg">Change plan</h3>
      <PlanCompare choice={choice} current={current} subscribed onChange={choose} disabled={busy} />
      {mixed && !nothingToDo && <Alert tone="warning">{mixed}</Alert>}
      {preview && (
        <Alert tone="info" title={`Change to ${choiceLabel(preview)}`}>
          <p>{previewLine(preview, formatMoney)}</p>
          {downgradeCapNote(preview, account.plan) && <p className="mt-2">{downgradeCapNote(preview, account.plan)}</p>}
          {preview.when === "now" && preview.lines.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {preview.lines.map((line, index) => (
                <li key={index} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{line.description}</span>
                  <span className="shrink-0">{formatMoney(line.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      <BillingError error={error} />
      <div className="flex flex-col gap-2 sm:flex-row">
        {preview ? (
          <Button onClick={confirm} disabled={busy} className="w-full sm:w-auto">
            {busy ? "Changing…" : preview.when === "now" ? `Confirm and pay ${formatMoney(preview.amount_due)}` : "Confirm change"}
          </Button>
        ) : (
          <Button onClick={check} disabled={busy || nothingToDo || Boolean(mixed)} className="w-full sm:w-auto">
            {busy ? "Checking…" : nothingToDo ? "Current plan" : "See what changes"}
          </Button>
        )}
        <Button variant="secondary" onClick={onClose} disabled={busy} className="w-full sm:w-auto">
          Cancel
        </Button>
      </div>
      <p className="text-xs text-muted">
        A bigger plan, adding the Website, or going yearly starts now and is charged now. A smaller plan, removing the
        Website, or going monthly starts when the time you already paid for ends. Yearly gives you 2 months free.
      </p>
    </div>
  );
}

const CHANGED_MESSAGES = {
  now: "Your plan is changed and paid for.",
  period_end: "Your plan will change when the time you paid for ends.",
  keep: "You are keeping the plan you have. The change that was waiting is dropped.",
};

// The website trial, in the summary: when it ends, or that it ended.
function websiteSummary(billing) {
  const source = billing.access?.website_source;
  const notice = websiteNotice(billing, null);
  if (!notice) return null;
  if (source === "trial") return notice.text;
  if (notice.key === "website-trial-ended") return notice.text;
  return null;
}

const TITLE = "Your plan";
const DESCRIPTION = "What you pay for the app: your plan, your card, and your invoices. Payments are handled by Stripe.";

export default function SettingsBillingCard() {
  const load = useRetryAsync(api, PATH);
  const { data: billing, setData } = load;
  // Support looking at the account cannot change anything, so nothing is asked of Stripe
  // on load and the buttons are off.
  const { user } = useAuth();
  const lookOnly = inSupportView(user);
  // Back from Stripe (?billing=…): bring this card into view once it has loaded.
  useScrollToCard("plan", Boolean(billing));
  const [searchParams, setSearchParams] = useSearchParams();
  const [returned] = useState(() => searchParams.get("billing"));
  // A deep link, /settings?upgrade=1 (with plan, interval and website optional), from an
  // upgrade prompt: opens the compare/upgrade panel once the plan has loaded.
  const [upgradeAsk] = useState(() => readUpgradeLink(searchParams));
  const [upgradeInitial, setUpgradeInitial] = useState(null);
  const [sessionId] = useState(() => searchParams.get("session_id"));
  // The plan picked on the pricing page before signing up, else Crew, monthly.
  const [choice, setChoice] = useState(
    () => pickedPlan(globalThis.localStorage, (id) => Boolean(planById(id))) || { plan: "crew", interval: "month", website: false },
  );
  const [opening, setOpening] = useState(false);
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(null);
  const [error, setError] = useState(null);
  const syncedOnLoad = useRef(false);
  // Back from Stripe with the Back button: the checkout and billing buttons work again.
  usePageRestored(() => setOpening(false));

  // Drop ?billing=…, the session id and the upgrade link from the address so a reload does not repeat them.
  useEffect(() => {
    const upgrade = searchParams.get("upgrade") === "1";
    if (!searchParams.has("billing") && !searchParams.has("session_id") && !upgrade) return;
    const next = new URLSearchParams(searchParams);
    next.delete("billing");
    next.delete("session_id");
    if (upgrade) for (const key of UPGRADE_PARAMS) next.delete(key);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // The page shows what the app last heard, then asks Stripe once: after Checkout the
  // owner does not wait for the webhook, and a change that is waiting is shown.
  const syncOnLoad = Boolean(
    !lookOnly && billing?.config.configured && (billing.account.has_customer || returned === "success"),
  );
  const [syncDone, setSyncDone] = useState(false);
  useEffect(() => {
    if (!syncOnLoad || syncedOnLoad.current) return;
    syncedOnLoad.current = true;
    post("sync", returned === "success" && sessionId ? { session_id: sessionId } : {})
      .then(setData)
      .catch((err) => {
        if (err.data?.billing) setData(err.data.billing);
        setError(err);
      })
      .finally(() => setSyncDone(true));
  }, [syncOnLoad, returned, sessionId, setData]);
  const checking = syncOnLoad && !syncDone;

  // Once there is a plan, the one picked on the pricing page has done its job.
  const hasPlan = Boolean(billing && isSubscribed(billing.account));
  useEffect(() => {
    if (hasPlan) forgetPickedPlan(globalThis.localStorage);
  }, [hasPlan]);

  // The deep link, applied once the plan has loaded (and checked with Stripe, if it is), under
  // the same rules as the buttons: never in a support view, only when a first plan can be
  // bought or the plan can be changed. Done while drawing, not in an effect.
  const [upgradeDone, setUpgradeDone] = useState(false);
  const [upgradeScroll, setUpgradeScroll] = useState(false);
  if (upgradeAsk && billing && !checking && !upgradeDone) {
    setUpgradeDone(true);
    const nowSubscribed = isSubscribed(billing.account);
    const allowed = canOpenUpgrade(billing, lookOnly);
    if (allowed) {
      if (nowSubscribed) {
        setUpgradeInitial(applyUpgradeLink(choiceOf(billing.account), upgradeAsk));
        setChanging(true);
      } else {
        setChoice((current) => applyUpgradeLink(current, upgradeAsk));
      }
      setUpgradeScroll(true);
    }
  }
  // Bring the Your plan card into view for a deep link that opened the panel.
  useEffect(() => {
    if (upgradeScroll) document.getElementById("plan")?.scrollIntoView({ block: "start" });
  }, [upgradeScroll]);

  async function open(path, body) {
    setOpening(true);
    setError(null);
    try {
      const result = await post(path, body);
      window.location.assign(result.url);
    } catch (err) {
      if (err.data?.billing) setData(err.data.billing);
      setError(err);
      setOpening(false);
    }
  }

  if (!billing) {
    return (
      <Card id="plan" className="scroll-mt-20" title={TITLE} description={DESCRIPTION}>
        <CardLoad load={load} label="Loading your plan…" />
      </Card>
    );
  }

  const { account, config } = billing;
  const subscribed = isSubscribed(account);
  const badge = statusBadge(billing);
  const returnMessage = RETURN_MESSAGES[returned];
  const pending = pendingLine(billing.pending_change);
  const canChange = subscribed && ["active", "trialing"].includes(account.status);
  const modeBadge =
    config.configured &&
    (config.live ? null : (
      <Badge tone="warning" title="No real money moves">
        {config.mode === "mock" ? "Mock mode" : "Test mode"}
      </Badge>
    ));

  return (
    <Card id="plan" className="scroll-mt-20" title={TITLE} description={DESCRIPTION} actions={modeBadge}>
      <div className="space-y-5">
        {lookOnly && <p className="text-sm text-muted">Support view: the plan can be read here, not changed.</p>}
        {returnMessage && <Alert tone={returnMessage[0]}>{returnMessage[1]}</Alert>}
        {changed && <Alert tone="success">{CHANGED_MESSAGES[changed]}</Alert>}

        <div className="space-y-2">
          <Badge tone={badge.tone}>{badge.label}</Badge>
          {statusLines(billing).map((line) => (
            <p key={line} className="text-sm">
              {line}
            </p>
          ))}
          {pending && <p className="text-sm font-medium text-fg">{pending}</p>}
          {!lookOnly && crewNotice(billing, { always: true }) && (
            <BillingNotice notice={{ ...crewNotice(billing, { always: true }), dismissible: false }} />
          )}
          {!lookOnly && websiteSummary(billing) && <p className="text-sm">{websiteSummary(billing)}</p>}
          {textsUsageLine(billing) && <p className="text-sm text-muted">{textsUsageLine(billing)}</p>}
          {checking && <p className="text-xs text-muted">Checking with Stripe…</p>}
        </div>

        {!changing && <BillingError error={error} />}

        {!subscribed && !config.checkout_available && (
          <Alert tone="info" title="Plans cannot be bought here yet">
            Nothing changes for you in the meantime.
          </Alert>
        )}

        {!subscribed && config.checkout_available && (
          <div className="space-y-4 border-t border-border pt-4">
            <h3 className="text-sm font-semibold text-fg">Choose a plan</h3>
            <PlanCompare choice={choice} onChange={setChoice} disabled={opening || lookOnly} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button onClick={() => open("checkout", choice)} disabled={opening || checking || lookOnly} className="w-full sm:w-auto">
                {opening ? "Opening Stripe…" : `Subscribe to ${planById(choice.plan)?.name || "a plan"}`}
              </Button>
              {account.has_customer && (
                <Button variant="secondary" onClick={() => open("portal")} disabled={opening || lookOnly} className="w-full sm:w-auto">
                  Manage billing
                </Button>
              )}
            </div>
            <p className="text-xs text-muted">You pay on Stripe&apos;s secure page, and you can cancel any time.</p>
          </div>
        )}

        {subscribed && !changing && (
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              {canChange && (
                <Button
                  onClick={() => {
                    setChanged(null);
                    setError(null);
                    setChanging(true);
                  }}
                  disabled={opening || lookOnly}
                  className="w-full sm:w-auto"
                >
                  Compare and change plans
                </Button>
              )}
              <Button
                variant={canChange ? "secondary" : undefined}
                onClick={() => open("portal")}
                disabled={opening || !config.portal_available || lookOnly}
                className="w-full sm:w-auto"
              >
                {opening ? "Opening Stripe…" : "Manage billing"}
              </Button>
            </div>
            <p className="text-xs text-muted">
              Manage billing opens Stripe, where you can change your card, see your invoices, and cancel.
            </p>
          </div>
        )}

        {subscribed && changing && (
          <ChangePlan
            account={account}
            initial={upgradeInitial}
            hasPending={Boolean(billing.pending_change)}
            onClose={() => {
              setChanging(false);
              setUpgradeInitial(null);
            }}
            onChanged={(result) => {
              setData(result.billing);
              setChanged(result.result);
              setChanging(false);
              setUpgradeInitial(null);
            }}
          />
        )}
      </div>
    </Card>
  );
}
