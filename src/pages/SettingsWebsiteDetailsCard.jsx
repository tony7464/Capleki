import { useEffect, useId, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api";
import { zoneName } from "../site/hours";
import { prettyTimeZone } from "../utils/format";
import CardLoad from "../components/CardLoad";
import ErrorMessage from "../components/ErrorMessage";
import { FormActions, Input, Select } from "../components/Field";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Alert } from "../components/ui/Feedback";
import { PlusIcon, XIcon } from "../components/ui/Icons";
import { TOUCH_FIELD, cx } from "../components/ui/styles";
import {
  DAYS,
  MAX_CITY,
  MAX_LICENSE,
  MAX_RANGES,
  MAX_REGION,
  MAX_TOWN,
  TRADES,
  addSecondHours,
  canAddHours,
  copyMonday,
  detailsBody,
  detailsChanged,
  detailsDraft,
  hoursIssue,
  pendingTown,
  townProblem,
} from "../utils/businessProfile";

// The fields the server may name in an error, so each shows under its own control.
const FIELDS = ["trade", "service_towns", "business_city", "business_region", "business_hours", "emergency_calls", "license_text"];

function fieldError(error, field) {
  return error?.data?.errors?.[field]?.[0] || "";
}

function FieldError({ children }) {
  if (!children) return null;
  return <p className="mt-1.5 text-xs font-medium text-danger">{children}</p>;
}

// Towns as chips: type one and press Enter (or Add). Town names only, never an address.
// The text in the box belongs to the form (text, onText): a town typed but not added is
// saved with Save too. problem: why the typed town cannot be added, set by Add or Save.
function TownsField({ towns, onChange, text, onText, problem, onProblem, error }) {
  const ids = useId();
  const labelId = `${ids}-label`;
  const noteId = `${ids}-note`;

  function add() {
    const name = text.split(/\s+/).filter(Boolean).join(" ");
    if (!name) return;
    const why = townProblem(name, towns);
    if (why) return onProblem(why);
    onChange([...towns, name]);
    onText("");
    onProblem("");
  }

  const shown = problem || error;
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-fg" id={labelId}>
        Towns you work in
      </p>
      {towns.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2" aria-labelledby={labelId}>
          {towns.map((town) => (
            <li
              key={town}
              className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface-2 py-1 pl-3 pr-1 text-sm text-fg"
            >
              {town}
              <button
                type="button"
                onClick={() => onChange(towns.filter((item) => item !== town))}
                aria-label={`Remove ${town}`}
                className="tap-target inline-flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-surface-3 hover:text-fg"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          value={text}
          onChange={(event) => {
            onText(event.target.value);
            onProblem("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
          placeholder="Add a town, like Bellevue"
          aria-labelledby={labelId}
          aria-describedby={noteId}
          aria-invalid={shown ? true : undefined}
          maxLength={MAX_TOWN}
          className={cx("field min-w-0 flex-1", shown && "border-danger")}
        />
        <Button variant="secondary" className="h-11 md:h-10" onClick={add} disabled={!text.trim()}>
          <PlusIcon />
          Add
        </Button>
      </div>
      {shown ? (
        <p id={noteId} className="mt-1.5 text-xs font-medium text-danger">{shown}</p>
      ) : (
        <p id={noteId} className="mt-1.5 text-xs text-muted">Type a town and press Enter. Only town names, never a customer's address.</p>
      )}
    </div>
  );
}

function TimeBox({ label, value, onChange, invalid, describedBy }) {
  return (
    <input
      type="time"
      required
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cx(TOUCH_FIELD, "min-w-0 md:text-sm", invalid && "border-danger")}
    />
  );
}

// The second set of hours in a day is read out as "Monday opens again".
function again(index) {
  return index > 0 ? " again" : "";
}

// One row a day: a Closed tick, and up to two sets of hours. problem: what is wrong with
// this day's hours, shown under them, with its time boxes marked.
function DayRow({ label, value, onChange, problem }) {
  const noteId = useId();
  function setRange(index, part, time) {
    onChange({ ...value, ranges: value.ranges.map((range, at) => (at === index ? { ...range, [part]: time } : range)) });
  }

  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-start">
      <div className="flex items-center justify-between gap-3 sm:w-40 sm:shrink-0">
        <span className="text-sm font-medium text-fg">{label}</span>
        <label className="tap-target inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg sm:min-h-10">
          <input
            type="checkbox"
            checked={value.closed}
            onChange={(event) => onChange({ ...value, closed: event.target.checked })}
            className="h-4 w-4 cursor-pointer rounded"
            aria-label={`Closed on ${label}`}
          />
          Closed
        </label>
      </div>
      {!value.closed && (
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {value.ranges.map((range, index) => (
            <div key={index} className="grid max-w-sm grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_2.25rem] items-center gap-2">
              <TimeBox
                label={`${label} opens${again(index)}`}
                value={range.open}
                onChange={(time) => setRange(index, "open", time)}
                invalid={Boolean(problem)}
                describedBy={problem ? noteId : undefined}
              />
              <span className="text-sm text-muted">to</span>
              <TimeBox
                label={`${label} closes${again(index)}`}
                value={range.close}
                onChange={(time) => setRange(index, "close", time)}
                invalid={Boolean(problem)}
                describedBy={problem ? noteId : undefined}
              />
              {index > 0 && (
                <button
                  type="button"
                  onClick={() => onChange({ ...value, ranges: value.ranges.filter((_range, at) => at !== index) })}
                  aria-label={`Remove the second hours on ${label}`}
                  className="tap-target inline-flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {problem && (
            <p id={noteId} className="text-xs font-medium text-danger">
              {`${label}: ${problem}`}
            </p>
          )}
          {value.ranges.length < MAX_RANGES && canAddHours(value) && (
            <button
              type="button"
              onClick={() => onChange(addSecondHours(value))}
              className="link tap-target self-start text-sm font-medium"
            >
              Add more hours on {label}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

// issue: { day, message } from hoursIssue, shown under that day. error: what the server
// said about the hours, which names no day.
function HoursField({ hours, onChange, issue, error, timezone }) {
  const mondayClosed = hours.mon.closed;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-fg">Hours</legend>
      <ul className="rounded-xl border border-border p-3 sm:p-4">
        {DAYS.map(([day, label]) => (
          <DayRow
            key={day}
            label={label}
            value={hours[day]}
            onChange={(next) => onChange({ ...hours, [day]: next })}
            problem={issue?.day === day ? issue.message : ""}
          />
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" className="h-11 md:h-9" onClick={() => onChange(copyMonday(hours))} disabled={mondayClosed}>
          Copy Monday to all weekdays
        </Button>
        {mondayClosed && <span className="text-xs text-muted">Untick Closed on Monday first.</span>}
      </div>
      {error ? (
        <FieldError>{error}</FieldError>
      ) : (
        <p className="mt-1.5 text-xs text-muted">
          Times are in {timezone || "your business time zone"}. Leave every day closed to show no hours.
        </p>
      )}
    </fieldset>
  );
}

function YesNo({ value, onChange }) {
  const choices = [
    [true, "Yes"],
    [false, "No"],
  ];
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-fg">Do you take emergency calls?</legend>
      <div className="grid max-w-xs grid-cols-2 gap-2">
        {choices.map(([choice, label]) => (
          <label
            key={label}
            className={cx(
              "flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-semibold text-fg transition-colors has-focus-visible:ring-4 has-focus-visible:ring-ring",
              value === choice ? "border-primary bg-primary-soft ring-1 ring-primary" : "border-border hover:bg-surface-2",
            )}
          >
            <input
              type="radio"
              name="emergency-calls"
              checked={value === choice}
              onChange={() => onChange(choice)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function DetailsForm({ saved, onSave }) {
  const [draft, setDraft] = useState(() => detailsDraft(saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [townIssue, setTownIssue] = useState("");
  const changed = detailsChanged(draft, saved);
  const issue = hoursIssue(draft.hours);
  const hoursError = issue?.message || "";

  function change(next) {
    setDraft((current) => ({ ...current, ...next }));
    setDone(false);
  }

  async function submit(event) {
    event.preventDefault();
    if (!changed || hoursError || saving) return;
    // A town still in the box is saved too, unless it cannot be: then say why and stop.
    const pending = pendingTown(draft.townText, draft.towns);
    if (pending.problem) return setTownIssue(pending.problem);
    setSaving(true);
    setError(null);
    setDone(false);
    try {
      const next = await onSave(detailsBody(draft));
      setDraft(detailsDraft(next));
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const named = FIELDS.some((field) => fieldError(error, field));
  return (
    <form onSubmit={submit} className="space-y-5">
      <Select
        label="Your trade"
        value={draft.trade}
        onChange={(event) => change({ trade: event.target.value })}
        error={fieldError(error, "trade")}
      >
        <option value="">Pick your trade</option>
        {TRADES.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </Select>
      <TownsField
        towns={draft.towns}
        onChange={(towns) => change({ towns })}
        text={draft.townText}
        onText={(townText) => change({ townText })}
        problem={townIssue}
        onProblem={setTownIssue}
        error={fieldError(error, "service_towns")}
      />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Input
          label="City for search results"
          value={draft.city}
          onChange={(event) => change({ city: event.target.value })}
          maxLength={MAX_CITY}
          placeholder="Omaha"
          error={fieldError(error, "business_city")}
        />
        <Input
          label="State"
          value={draft.region}
          onChange={(event) => change({ region: event.target.value })}
          maxLength={MAX_REGION}
          placeholder="NE"
          error={fieldError(error, "business_region")}
        />
      </div>
      <HoursField
        hours={draft.hours}
        onChange={(hours) => change({ hours })}
        issue={issue}
        error={fieldError(error, "business_hours")}
        timezone={(saved.timezone && zoneName(saved.timezone)) || prettyTimeZone(saved.timezone)}
      />
      <div>
        <YesNo value={draft.emergency} onChange={(emergency) => change({ emergency })} />
        <FieldError>{fieldError(error, "emergency_calls")}</FieldError>
      </div>
      <Input
        label="License and insurance"
        value={draft.license}
        onChange={(event) => change({ license: event.target.value })}
        maxLength={MAX_LICENSE}
        hint="One line. Only add what is true."
        error={fieldError(error, "license_text")}
      />
      {error && !named && <ErrorMessage error={error} />}
      {done && !changed && <Alert tone="success">Saved.</Alert>}
      <FormActions>
        <Button type="submit" disabled={saving || !changed || Boolean(hoursError)}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </FormActions>
    </form>
  );
}

// Business details for the website: trade, towns, city and state, hours, emergency calls,
// and a license line. business: /api/business, loaded once by the Settings page
// (useRetryAsync). Nothing is saved until Save is pressed.
export default function SettingsWebsiteDetailsCard({ business }) {
  const { data, setData } = business;

  // The website editor links here (/settings#business-details): bring the card into view once it has loaded.
  const { hash } = useLocation();
  const loaded = Boolean(data);
  useEffect(() => {
    if (loaded && hash === "#business-details") document.getElementById("business-details")?.scrollIntoView({ block: "start" });
  }, [loaded, hash]);

  async function save(body) {
    const next = await api("/api/business", { method: "PATCH", body });
    setData(next);
    return next;
  }

  return (
    <Card
      id="business-details"
      className="scroll-mt-20"
      title="Business details"
      description="Used on your website. We will also use it on quotes and your request form later."
    >
      {!data ? <CardLoad load={business} /> : <DetailsForm saved={data} onSave={save} />}
    </Card>
  );
}
