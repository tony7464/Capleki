import { useState } from "react";
import { api } from "../api";
import CardLoad from "../components/CardLoad";
import ErrorMessage from "../components/ErrorMessage";
import { FormActions, Input, Select } from "../components/Field";
import { Button, ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Alert } from "../components/ui/Feedback";
import { useAuth } from "../context/useAuth";
import { prettyTimeZone } from "../utils/format";
import { MAX_BUSINESS_NAME, businessNameProblem, timeZoneChoices } from "../utils/settings";

// The business's name, at the top of Settings. It is on quotes, invoices, texts, and emails,
// so it cannot be saved empty. form: /api/business/request_form (useRetryAsync), where the
// name is kept; onSave sends a change there and gives back the new settings.
export function BusinessNameCard({ form, onSave }) {
  const { refresh } = useAuth();
  const saved = form.data?.business_name || "";
  const [name, setName] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const shown = name ?? saved;
  const problem = name === null ? "" : businessNameProblem(shown);
  const changed = name !== null && shown.trim() !== saved;

  async function submit(event) {
    event.preventDefault();
    if (problem || !changed) return;
    setSaving(true);
    setError(null);
    setDone(false);
    try {
      await onSave({ business_name: shown.trim() });
      setName(null);
      setDone(true);
      // The menu and the company switcher show the name too: read it again.
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Your business" description="Your business name is on your quotes, invoices, texts, and emails, and at the top of your request form.">
      {!form.data ? (
        <CardLoad load={form} />
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <Input
            label="Business name"
            value={shown}
            onChange={(event) => {
              setName(event.target.value);
              setDone(false);
            }}
            maxLength={MAX_BUSINESS_NAME}
            error={problem || error?.data?.errors?.business_name?.[0]}
            required
          />
          {error && !error.data?.errors?.business_name && <ErrorMessage error={error} />}
          {done && !changed && <Alert tone="success">Saved.</Alert>}
          <FormActions>
            <Button type="submit" disabled={saving || !changed || Boolean(problem)}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </FormActions>
        </form>
      )}
    </Card>
  );
}

function allTimeZones() {
  return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
}

// The business's time zone: job times, quiet hours, and reminder times are on its clock.
// business: /api/business, loaded once by the Settings page (useRetryAsync).
// The pick is saved with a Save button, not on every change: arrow keys on a closed select
// fire a change for each zone passed, and each save would move every time in the app.
export function TimeZoneCard({ business }) {
  const { refresh } = useAuth();
  const { data, setData } = business;
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const saved = data?.timezone || "";
  const shown = picked ?? saved;
  const changed = picked !== null && picked !== saved;
  const zones = timeZoneChoices(allTimeZones(), data?.timezone);

  async function submit(event) {
    event.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    setError(null);
    setDone(false);
    try {
      setData(await api("/api/business", { method: "PATCH", body: { timezone: shown } }));
      setPicked(null);
      setDone(true);
      // Times across the app are shown on the business's clock: read it again.
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      id="time-zone"
      className="scroll-mt-20"
      title="Time zone"
      description="Job times, quiet hours, and reminder times are on this clock. Employee calendar feeds use it so jobs show at the right hour."
    >
      {!data ? (
        <CardLoad load={business} />
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <Select
            label="Business time zone"
            value={shown}
            onChange={(event) => {
              setPicked(event.target.value);
              setDone(false);
            }}
          >
            <optgroup label="United States">
              {zones.common.map(([zone, name]) => (
                <option key={zone} value={zone}>
                  {`${name} (${prettyTimeZone(zone)})`}
                </option>
              ))}
            </optgroup>
            {zones.others.length > 0 && (
              <optgroup label="Everywhere else">
                {zones.others.map((zone) => (
                  <option key={zone} value={zone}>
                    {prettyTimeZone(zone)}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
          {done && !changed && <Alert tone="success">Saved.</Alert>}
          <ErrorMessage error={error} />
          <FormActions>
            <Button type="submit" disabled={saving || !changed}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </FormActions>
        </form>
      )}
    </Card>
  );
}

// Where the business's data can be taken out, and what that covers.
export function YourDataCard() {
  return (
    <Card
      title="Your data"
      description="Download your clients and your price book as CSV files, to open in a spreadsheet or bring into another app. Jobs, quotes, and invoices are not in these files yet."
    >
      <ButtonLink to="/import" variant="secondary">
        Import and export
      </ButtonLink>
    </Card>
  );
}
