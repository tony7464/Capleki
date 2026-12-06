import { useState } from "react";
import { api } from "../api";
import ErrorMessage from "../components/ErrorMessage";
import Loading from "../components/Loading";
import { Card } from "../components/ui/Card";
import { Switch } from "../components/ui/Switch";
import { useAsync } from "../hooks";

// Team chat for the whole company: the owner's switch for direct messages, and what it
// does and does not let the owner see.
export default function SettingsChatCard() {
  const { data, setData, error } = useAsync(api, "/api/business");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  async function toggle(value) {
    setSaving(true);
    setSaveError(null);
    try {
      setData(await api("/api/business", { method: "PATCH", body: { direct_messages: value } }));
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Team chat" description="Your team talks in Everyone, in groups, and in direct messages. Customers are never in chat.">
      {error ? (
        <ErrorMessage error={error} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="space-y-3">
          <Switch
            checked={data.direct_messages !== false}
            onChange={toggle}
            disabled={saving}
            label="Direct messages"
            description={
              data.direct_messages !== false
                ? "On. Two people on your team can message each other directly."
                : "Off. Nobody on your team can send a direct message."
            }
          />
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>
              A direct message is between two people. It does not show in your account or in a support view. Someone
              who can log in as one of the two people can read it.
            </li>
            <li>Turning this off stops new direct messages for everyone. It does not show you old ones.</li>
            <li>A group with only two people in it counts as a direct message, so it stops too.</li>
            <li>You can also turn direct messages off for one person, on the Employees page.</li>
          </ul>
          <ErrorMessage error={saveError} />
        </div>
      )}
    </Card>
  );
}
