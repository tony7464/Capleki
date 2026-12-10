import { useState } from "react";
import { api } from "../api";
import CardLoad from "../components/CardLoad";
import ErrorMessage from "../components/ErrorMessage";
import { Card } from "../components/ui/Card";
import { Switch } from "../components/ui/Switch";

// Automatic emails to clients about overdue invoices. Off until the owner turns it on.
// business: /api/business, loaded once by the Settings page (useRetryAsync).
export default function SettingsRemindersCard({ business }) {
  const { data, setData } = business;
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  async function toggle(value) {
    setSaving(true);
    setSaveError(null);
    try {
      setData(await api("/api/business", { method: "PATCH", body: { invoice_reminders: value } }));
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Invoice reminders">
      {!data ? (
        <CardLoad load={business} />
      ) : (
        <div className="space-y-3">
          <Switch
            checked={data.invoice_reminders}
            onChange={toggle}
            disabled={saving}
            label="Email clients about overdue invoices"
            description="A friendly reminder with the pay link, 1, 7, and 14 days after the due date. Only invoices with a due date and a client email get them, and never more than one a day."
          />
          <ErrorMessage error={saveError} />
        </div>
      )}
    </Card>
  );
}
