import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import ErrorMessage from "../../components/ErrorMessage";
import { Input, Select } from "../../components/Field";
import { Button } from "../../components/ui/Button";
import { Alert } from "../../components/ui/Feedback";
import { Modal } from "../../components/ui/Modal";
import ConflictNotice from "../ConflictNotice";
import { ifMatch, isConflict, SETTINGS_CHANGED } from "../saveConflict";
import {
  ADDRESS_HELP,
  AUTO_DONE,
  AUTO_LINE,
  ADDRESS_PLACEHOLDER,
  addressParts,
  autoCheck,
  bothFound,
  COMPANIES,
  companySteps,
  connectedWords,
  firstStep,
  LOCK_WORDS,
  NOT_CHECKED,
  recordWord,
  STEPS,
  STOP,
  TAKES_TIME,
  TOO_MANY,
  WIZARD_TITLE,
  WWW_HELP,
} from "./domainSteps";
import { fieldError } from "./editorBits";

// One row of the records table, with a Copy button for what is long or easy to mistype.
function CopyText({ text, label }) {
  const [said, setSaid] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("Copied");
    } catch {
      setSaid("Could not copy. Select it and copy it by hand.");
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 [overflow-wrap:anywhere] text-fg">{text}</code>
      <Button variant="secondary" size="sm" onClick={copy} aria-label={`Copy the ${label}`}>Copy</Button>
      <span role="status" className="text-xs text-muted">{said}</span>
    </span>
  );
}

function RecordsTable({ parts, target, proof }) {
  const rows = [
    { kind: "CNAME", name: parts.host, value: target, what: "address" },
    { kind: "TXT", name: parts.proofHost, value: proof.value, what: "code" },
  ];
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-surface-2 text-xs text-muted">
          <tr>
            <th scope="col" className="px-2.5 py-2 font-medium">Type</th>
            <th scope="col" className="px-2.5 py-2 font-medium">Name</th>
            <th scope="col" className="px-2.5 py-2 font-medium">Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.kind} className="border-t border-border align-top">
              <th scope="row" className="px-2.5 py-2 font-semibold text-fg">{row.kind}</th>
              <td className="px-2.5 py-2"><CopyText text={row.name} label={`${row.kind} name`} /></td>
              <td className="px-2.5 py-2"><CopyText text={row.value} label={`${row.kind} ${row.what}`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecordState({ name, kind, state }) {
  const word = recordWord(kind, state);
  const tone = state === "ok" ? "text-success" : state === "wrong" ? "text-warning" : "text-muted";
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
      <span className="font-medium text-fg">{name}</span>
      <span className={tone}>{word || "Not checked yet"}</span>
    </li>
  );
}

// "Use your own web address": four steps from typing the address to the site showing there.
// site: the editor's copy of the site. onSaved(site) gets it back after the address changes.
// onConnected() is told when a check finds the address connected (the editor reads the site
// again, for its new web address). lookOnly: the address cannot be changed here.
export default function DomainWizard({ onClose, ...rest }) {
  // Only an address typed and not saved counts as unsaved: picking a company loses nothing.
  const [dirty, setDirty] = useState(false);
  return (
    <Modal title={WIZARD_TITLE} onClose={onClose} size="lg" dirty={dirty}>
      <DomainWizardBody onClose={onClose} onDirty={setDirty} {...rest} />
    </Modal>
  );
}

// What is inside the wizard: the step it is on. autoStart: false leaves the auto check off (tests).
// onDirty(true or false) is told whether an address is typed and not saved.
export function DomainWizardBody({ site, onSaved, onConnected, onReload, onClose, onDirty, lookOnly = false, startAt, autoStart = true }) {
  const asked = site.domain.name;
  const [step, setStep] = useState(() => startAt ?? firstStep(site.domain));
  const [typed, setTyped] = useState(asked);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [removed, setRemoved] = useState(false);
  const [company, setCompany] = useState("");
  const [found, setFound] = useState(null);
  const [checking, setChecking] = useState(false);
  const [limited, setLimited] = useState(false);
  const [failed, setFailed] = useState(false);
  // The auto check starts on reaching "We check it", so time spent adding the records does not
  // use it up, and runs until it ends (then "Check now" is the way to look again).
  const [reached, setReached] = useState(() => (startAt ?? firstStep(site.domain)) >= 2);
  // Which run of the auto check (address and whether connected) has ended by itself.
  const runKey = `${asked}|${Boolean(site.domain.connected)}`;
  const [endedFor, setEndedFor] = useState(null);
  const autoOn = endedFor !== runKey;
  // Moving to a step. Reaching "We check it" starts the auto check (below).
  const goTo = (next) => {
    setStep(next);
    if (next >= 2) setReached(true);
  };
  const auto = useRef(null);
  const told = useRef(false);
  // Kept in a ref, so a new function from the editor on each draw does not restart the auto check.
  const whenConnected = useRef(onConnected);
  useEffect(() => {
    whenConnected.current = onConnected;
  }, [onConnected]);

  const connected = site.domain.connected || Boolean(found?.connected);
  const proof = site.domain.proof;
  const parts = addressParts(asked, proof?.name);

  // One check. Answers STOP when there is nothing more to wait for here, or after too many.
  const check = useCallback(async () => {
    setChecking(true);
    try {
      const answer = await api("/api/site/domain/check");
      setFound(answer.steps);
      setFailed(false);
      if (answer.steps.connected) {
        if (!told.current) {
          told.current = true;
          whenConnected.current?.();
        }
        return STOP;
      }
      return bothFound(answer.steps) ? STOP : null;
    } catch (err) {
      if (err.status === 429) {
        setLimited(true);
        return STOP;
      }
      setFailed(true);
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  const unsaved = (typed || "").trim() !== (asked || "");
  useEffect(() => {
    onDirty?.(unsaved);
  }, [unsaved, onDirty]);

  // The auto check runs while the wizard is open on an address that is not connected yet,
  // from the time "We check it" was first reached.
  useEffect(() => {
    if (!autoStart || !reached || !asked || site.domain.connected) return undefined;
    const run = autoCheck(check, { onEnd: () => setEndedFor(runKey) });
    auto.current = run;
    return () => {
      run.stop();
      auto.current = null;
    };
  }, [autoStart, reached, asked, site.domain.connected, check, runKey]);

  async function checkNow() {
    if ((await check()) === STOP) {
      auto.current?.stop();
      setEndedFor(runKey);
    }
  }

  async function saveAddress(event) {
    event.preventDefault();
    const value = typed.trim();
    setError(null);
    setRemoved(false);
    if (value === asked) {
      if (value) goTo(1);
      return;
    }
    setSaving(true);
    try {
      const answer = await api("/api/site", { method: "PATCH", body: { domain: value }, headers: ifMatch(site.revision) });
      // A new address starts its checks afresh.
      setFound(null);
      setLimited(false);
      setFailed(false);
      onSaved(answer.site);
      setTyped(answer.site.domain.name);
      if (answer.site.domain.name) goTo(1);
      else setRemoved(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const footer = (back, next) => (
    <div className="flex flex-wrap justify-between gap-2 pt-2">
      {back ? <Button variant="ghost" onClick={() => goTo(step - 1)}>Back</Button> : <span />}
      {next}
    </div>
  );

  return (
    <div className="space-y-4 text-sm text-muted">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Step {step + 1} of 4</p>
      {step > 0 && <h3 className="text-base font-semibold text-fg">{STEPS[step]}</h3>}
      {step === 0 && (
        <form onSubmit={saveAddress} className="space-y-3">
          <Input
            label={STEPS[0]}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            maxLength={253}
            placeholder={ADDRESS_PLACEHOLDER}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            readOnly={lookOnly}
            hint={ADDRESS_HELP}
            error={fieldError(error, "domain")}
          />
          <p>{WWW_HELP}</p>
          {asked && !typed.trim() && (
            <p className="text-warning">
              {site.domain.connected ? `Saving this stops your site showing at ${asked}.` : `Saving this drops ${asked}.`} Your Capleki address keeps working.
            </p>
          )}
          {removed && <Alert tone="success" inline>Your own address is removed. Your site stays at its Capleki address.</Alert>}
          {isConflict(error) ? (
            <ConflictNotice message={SETTINGS_CHANGED} onReload={async () => { await onReload(); onClose(); }} />
          ) : (
            error && !fieldError(error, "domain") && <ErrorMessage error={error} />
          )}
          {footer(
            false,
            <Button type="submit" disabled={saving || lookOnly || (!typed.trim() && !asked)}>
              {saving ? "Saving…" : typed.trim() ? "Next" : "Save"}
            </Button>,
          )}
        </form>
      )}

      {step === 1 && asked && proof && (
        <>
          <p>Sign in where you bought {asked} and find its DNS settings. Add these two records:</p>
          <RecordsTable parts={parts} target={site.domain.target} proof={proof} />
          <Select label="Where did you buy it?" value={company} onChange={(event) => setCompany(event.target.value)}>
            <option value="">Pick one</option>
            {COMPANIES.map((entry) => <option key={entry.key} value={entry.key}>{entry.name}</option>)}
          </Select>
          {company && (
            <ol className="list-decimal space-y-1.5 pl-5 text-fg">
              {companySteps(company, parts).map((line) => <li key={line}>{line}</li>)}
            </ol>
          )}
          {footer(true, <Button onClick={() => goTo(2)}>Next</Button>)}
        </>
      )}

      {step === 2 && asked && (
        <>
          <p>We look for your two records. {TAKES_TIME}</p>
          <ul className="space-y-2">
            <RecordState name={`CNAME for ${parts.host}`} kind="cname" state={found?.cname} />
            <RecordState name={`TXT for ${parts.proofHost}`} kind="txt" state={found?.txt} />
          </ul>
          {limited && <Alert tone="warning" inline>{TOO_MANY}</Alert>}
          {failed && !limited && <Alert tone="warning" inline>{NOT_CHECKED}</Alert>}
          {(found?.cname === "wrong" || found?.txt === "wrong") && (
            <p>Check the record against the table in the step before. Copy it again if a letter is off.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={checkNow} disabled={checking}>{checking ? "Checking…" : "Check now"}</Button>
            {!limited && !bothFound(found) && !connected && (
              <span className="text-xs">{autoStart && autoOn ? AUTO_LINE : AUTO_DONE}</span>
            )}
          </div>
          {footer(true, <Button onClick={() => goTo(3)} disabled={!bothFound(found) && !connected}>Next</Button>)}
        </>
      )}

      {step === 3 && asked && (
        <>
          {connected ? (
            <Alert tone="success">{connectedWords(asked)}</Alert>
          ) : (
            <p className="text-fg">{LOCK_WORDS}</p>
          )}
          {footer(true, <Button onClick={onClose}>Done</Button>)}
        </>
      )}
    </div>
  );
}
