import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { usePush, pushStore } from "../chat/pushStore";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Alert } from "../components/ui/Feedback";
import { Switch } from "../components/ui/Switch";
import { useAuth } from "../context/useAuth";
import { serverWords } from "../utils/chat";
import { prettyTimeZone } from "../utils/format";
import { HOME_SCREEN_STEPS, canSwitchDevice, deviceWords } from "../utils/push";
import { QUIET_HOURS_MEANING, quietHoursWords } from "../utils/quietHours";
import { inSupportView, isOwner } from "../utils/roles";

const STATE_TONES = { on: "success", off: "neutral", blocked: "warning", unsupported: "neutral", needs_home_screen: "primary", unavailable: "neutral" };

// How to add the app to an iPhone's home screen, where notifications only work from there.
export function HomeScreenSteps() {
  return (
    <div className="rounded-xl bg-surface-2 px-4 py-3">
      <p className="text-sm font-medium text-fg">On an iPhone or iPad:</p>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-fg">
        {HOME_SCREEN_STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  );
}

// The Notifications card as it is drawn, from what it is given (no requests of its own).
// - push: the store's snapshot plus `state` (see usePush).  me: the person signed in.
// - result: what the last test did ({ tone, words }) or null.
// - onDevice(on), onMessages(on), onTest(), onRetry(): what the controls do.
export function NotificationsView({ push, me, result, onDevice, onMessages, onTest, onRetry }) {
  const { state, server, busy } = push;
  if (!push.loaded) {
    return <p role="status" className="text-sm text-muted">Checking notifications…</p>;
  }
  if (!server) {
    return (
      <div role="alert" className="space-y-3">
        <p className="text-sm text-fg">Notifications did not load. {serverWords(push.loadError)}</p>
        <Button variant="secondary" className="h-11" onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  const words = deviceWords(state);
  const available = state !== "unavailable";
  const messagesOn = server.preferences?.messages !== false;
  const quiet = quietHoursWords(server.quiet_hours);
  const zone = prettyTimeZone(server.quiet_hours?.timezone || me?.timezone);
  return (
    <div className="space-y-4">
      <div>
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
          This device
          <Badge tone={STATE_TONES[state] || "neutral"}>{words.title}</Badge>
        </p>
        <p className="mt-1 text-sm text-muted">{words.detail}</p>
      </div>
      {state === "needs_home_screen" && <HomeScreenSteps />}
      {available && (
        <>
          <Switch
            checked={state === "on"}
            onChange={onDevice}
            disabled={busy || !canSwitchDevice(state)}
            label="Notifications on this device"
            description={
              canSwitchDevice(state)
                ? "Only this phone or computer. Turning it on asks your browser for permission."
                : "This cannot be changed here right now. See above."
            }
          />
          <Switch
            checked={messagesOn}
            onChange={onMessages}
            disabled={busy}
            label="Chat messages"
            description={
              messagesOn
                ? `On for your account. ${server.devices === 1 ? "1 device is" : `${server.devices || 0} devices are`} turned on.`
                : "Off for your account. None of your devices get notifications until you turn this back on."
            }
          />
          {push.error && <p role="alert" className="text-sm font-medium text-danger">{push.error}</p>}
          <div className="space-y-2">
            <Button variant="secondary" className="h-11" onClick={onTest} disabled={busy}>
              {busy ? "Working…" : "Send me a test"}
            </Button>
            {result && <Alert tone={result.tone}>{result.words}</Alert>}
          </div>
          <div className="border-t border-border pt-3 text-sm">
            <p className="font-medium text-fg">
              Quiet hours: {quiet ? `${quiet}${zone ? `, ${zone}` : ""}` : "off"}
            </p>
            <p className="mt-0.5 text-muted">
              {quiet ? QUIET_HOURS_MEANING : "Your business has no quiet hours. A group can have its own."}{" "}
              {isOwner(me) ? (
                <Link to="/settings#quiet-hours" className="font-medium text-primary underline underline-offset-2">Change quiet hours</Link>
              ) : (
                "Your business owner sets them."
              )}
            </p>
            <p className="mt-1 text-muted">To stop one conversation only, open it in Chat and choose Mute notifications from its menu. A job's conversation is under Jobs there.</p>
          </div>
        </>
      )}
    </div>
  );
}

// Notifications, in the person's own settings: what this device can do, the switch for
// this device, the switch for the whole account, and a test. A support view is read
// only, so it has no card.
export default function NotificationsCard() {
  const { user } = useAuth();
  const push = usePush();
  const [result, setResult] = useState(null);

  // Links come here (/account#notifications): bring the card into view.
  const card = useRef(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === "#notifications") card.current?.scrollIntoView({ block: "start" });
  }, [hash]);

  if (inSupportView(user)) return null;

  function onDevice(on) {
    setResult(null);
    if (on) pushStore.turnOn();
    else pushStore.turnOff();
  }

  async function onTest() {
    setResult(null);
    setResult(await pushStore.test());
  }

  return (
    <div id="notifications" ref={card} className="scroll-mt-24">
      <Card title="Notifications" description="Get a notification on this phone or computer when a chat message arrives and you are not looking at it.">
        <NotificationsView
          push={push}
          me={user}
          result={result}
          onDevice={onDevice}
          onMessages={(on) => pushStore.setMessages(on)}
          onTest={onTest}
          onRetry={pushStore.reload}
        />
      </Card>
    </div>
  );
}
