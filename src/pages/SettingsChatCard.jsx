import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api";
import CardLoad from "../components/CardLoad";
import ErrorMessage from "../components/ErrorMessage";
import { Card } from "../components/ui/Card";
import { Switch } from "../components/ui/Switch";
import { QuietHoursForm } from "../chat/QuietHoursForm";
import { useAuth } from "../context/useAuth";
import { prettyTimeZone } from "../utils/format";

// Team chat for the whole company: the owner's switch for direct messages, and what it
// does and does not let the owner see; and the business's quiet hours, when nobody on the
// team gets a notification.
// business: /api/business, loaded once by the Settings page (useRetryAsync).
export default function SettingsChatCard({ business }) {
  const { user } = useAuth();
  const { data, setData } = business;
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  // The Notifications card in Account links here (/settings#quiet-hours): bring it into view.
  const quiet = useRef(null);
  const { hash } = useLocation();
  const loaded = Boolean(data);
  useEffect(() => {
    if (loaded && hash === "#quiet-hours") quiet.current?.scrollIntoView({ block: "start" });
  }, [loaded, hash]);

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
    <Card title="Team chat" description="Your team talks in Everyone, in groups, and in direct messages. Clients are never in chat.">
      {!data ? (
        <CardLoad load={business} />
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
          <div id="quiet-hours" ref={quiet} className="scroll-mt-24 border-t border-border pt-4">
            <QuietHoursForm
              saved={data.quiet_hours}
              timezone={prettyTimeZone(data.timezone || user?.timezone)}
              onSave={async (body) => setData(await api("/api/business", { method: "PATCH", body: { quiet_hours: body } }))}
            >
              <p className="text-sm text-muted">
                This is for everyone on your team, in every conversation. Whoever runs a group can add more quiet hours for
                that group. Anyone can mute a conversation for themselves.
              </p>
              <p className="text-sm text-muted">
                Quiet hours follow your business time zone. <a href="#time-zone" className="tap-target link">Change the time zone</a>.
              </p>
            </QuietHoursForm>
          </div>
        </div>
      )}
    </Card>
  );
}
