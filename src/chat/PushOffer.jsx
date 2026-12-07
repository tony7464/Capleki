import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { BellIcon, XIcon } from "../components/ui/Icons";
import { useAuth } from "../context/useAuth";
import { canRetryTurnOn, shouldOffer, turnOnWords } from "../utils/push";
import { inSupportView } from "../utils/roles";
import { chatIconButton } from "./chatStyles";
import { pushStore, usePush } from "./pushStore";

// The line itself, from what it is given.
// - state "off": an offer to turn notifications on, with a Turn on button.
// - state "needs_home_screen": an iPhone in a browser tab; a link to the how-to in Account.
// - problem: why turning on did not work, shown in place of the offer. With retry (the
//   question was closed, or something failed) a Try again button stays beside it; without
//   (blocked in the browser) there is nothing a button here could do.
// Either way it can be closed, and then it does not come back on this device.
export function PushOfferView({ state, busy = false, problem = "", retry = false, onTurnOn, onDismiss }) {
  const iphone = state === "needs_home_screen";
  const again = Boolean(problem) && retry;
  return (
    <div role="note" className="mb-2 flex items-center gap-2 rounded-xl bg-primary-soft py-1 pl-3 pr-1 text-primary-soft-fg">
      <BellIcon className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1 py-1.5 text-sm font-medium">
        {problem ||
          (iphone
            ? "To get notifications on this iPhone or iPad, add Capleki to your Home Screen."
            : "Get a notification when a message arrives.")}
      </p>
      {problem && !again ? null : iphone && !again ? (
        <Link to="/account#notifications" className="flex h-11 shrink-0 items-center rounded-lg px-2 text-sm font-semibold underline underline-offset-2">
          Show me how
        </Link>
      ) : (
        <Button className="h-11 shrink-0" onClick={onTurnOn} disabled={busy}>
          {busy ? "Turning on…" : again ? "Try again" : "Turn on"}
        </Button>
      )}
      <button type="button" aria-label="Not now" title="Not now" onClick={onDismiss} className={chatIconButton}>
        <XIcon className="h-4 w-4" />
      </button>
    </div>
  );
}

// One line at the top of the Chat list, once, for someone who has not decided about
// notifications on this device. Never shown where they cannot work, while the server has
// no keys, or in a support view. The browser's question is only asked when Turn on is tapped.
export default function PushOffer() {
  const { user } = useAuth();
  const push = usePush();
  const [failure, setFailure] = useState(null);
  if (inSupportView(user) || !push.loaded) return null;
  const offered = shouldOffer({ state: push.state, dismissed: push.dismissed });
  const problem = turnOnWords(failure);
  if (!offered && !problem) return null;

  async function turnOn() {
    setFailure((await pushStore.turnOn()) || null);
  }

  function dismiss() {
    setFailure(null);
    pushStore.dismiss();
  }

  return (
    <PushOfferView state={push.state} busy={push.busy} problem={problem} retry={canRetryTurnOn(failure)} onTurnOn={turnOn} onDismiss={dismiss} />
  );
}
