import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Spinner } from "../components/ui/Feedback";
import { ChatIcon } from "../components/ui/Icons";
import { useAuth } from "../context/useAuth";
import { useMediaQuery } from "../hooks";
import { FROM_LIST, serverWords, threadBack } from "../utils/chat";
import { companyStep } from "../utils/push";
import ChatList from "./ChatList";
import ChatThread from "./ChatThread";
import { useVisibleArea } from "./useThread";

// The md width, where the phone tab bar gives way to the top menu.
const WIDE = "(min-width: 48rem)";

const linkTo = (id) => `/chat/${id}`;

// /chat and /chat/:id.
// - On a phone, /chat is the conversation list and /chat/:id is one conversation over the
//   whole screen (the tab bar is covered while it is open), with a back arrow. It is sized
//   to the part of the screen the keyboard leaves free, so the box to type in stays in view.
//   The arrow goes back to the list without adding a page to the phone's history (see
//   threadBack), so the phone's own back button then leaves chat.
// - On a computer both show two panes: the list on the left, the conversation on the right.
function ChatPages() {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const wide = useMediaQuery(WIDE);
  const id = params.id === undefined ? null : Number(params.id);
  const area = useVisibleArea(!wide && id !== null);
  if (id !== null && !(Number.isInteger(id) && id > 0)) return <Navigate to="/chat" replace />;
  const open = (next) => navigate(linkTo(next), wide ? undefined : { state: FROM_LIST });
  const backToList = () => navigate("/chat", { replace: true });

  if (!wide) {
    if (id === null) {
      return (
        <div className="mx-auto max-w-2xl">
          <h1 className="mb-4 text-3xl font-bold tracking-tight text-fg">Chat</h1>
          <ChatList linkTo={linkTo} linkState={FROM_LIST} onOpen={open} floating />
        </div>
      );
    }
    return (
      <div
        className="fixed inset-x-0 top-0 z-40 flex h-dvh flex-col bg-bg"
        style={area ? { height: `${area.height}px`, top: `${area.top}px` } : undefined}
      >
        <ChatThread key={id} conversationId={id} back={threadBack(location.state, () => navigate(-1))} onLeft={backToList} />
      </div>
    );
  }

  return (
    <div>
      <h1 className="sr-only">Chat</h1>
      <div className="grid h-[calc(100dvh-11rem)] min-h-[26rem] grid-cols-[20rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
        <aside aria-label="Conversations" className="min-h-0 overflow-y-auto border-r border-border p-2">
          <ChatList activeId={id} linkTo={linkTo} onOpen={open} />
        </aside>
        <div className="flex min-h-0 min-w-0 flex-col">
          {id === null ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-muted">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-fg">
                <ChatIcon className="h-5 w-5" />
              </span>
              <p className="text-sm">Pick a conversation, or start one with New message.</p>
            </div>
          ) : (
            <ChatThread key={id} conversationId={id} onLeft={backToList} />
          )}
        </div>
      </div>
    </div>
  );
}

// What shows while the app changes company for a notification, and when that did not work.
export function SwitchingCompany({ error, onStay }) {
  if (error) {
    return (
      <div role="alert" className="mx-auto max-w-md px-4 py-12 text-center">
        <p className="font-medium text-fg">That conversation is in another of your companies, and switching did not work.</p>
        <p className="mt-1 text-sm text-muted">{serverWords(error)}</p>
        <Button variant="secondary" className="mt-4 h-11" onClick={onStay}>Stay in this company</Button>
      </div>
    );
  }
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-16 text-sm text-muted">
      <Spinner className="h-5 w-5 motion-reduce:animate-none" />
      Switching company…
    </div>
  );
}

// /chat and /chat/:id, as the app's routes open them. A notification's link says which of
// the person's companies its conversation is in (/chat/7?company=3). When that is another
// company than the one open, the app switches to it first, the same way the company menu
// does (a full reload, so nothing of the company left behind stays on screen), and lands
// on the conversation. Otherwise the address is tidied and the page shows as usual.
export default function ChatPage() {
  const { user, switchCompany } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const step = companyStep(user, location.search);
  const [failed, setFailed] = useState(null);
  const { action, id: companyId, search } = step;
  const { pathname, hash, state } = location;

  useEffect(() => {
    if (action === "strip") navigate({ pathname, search, hash }, { replace: true, state });
  }, [action, search, pathname, hash, state, navigate]);

  // Once for each company asked for, however often the page is drawn.
  const started = useRef(null);
  useEffect(() => {
    if (action !== "switch" || started.current === companyId) return;
    started.current = companyId;
    switchCompany(companyId, pathname).catch((error) => setFailed({ companyId, error }));
    // switchCompany is made again on every draw of the app; the company and the page are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, companyId, pathname]);

  if (action === "switch") {
    const error = failed?.companyId === companyId ? failed.error : null;
    return <SwitchingCompany error={error} onStay={() => navigate({ pathname: "/chat", search: "" }, { replace: true })} />;
  }
  return <ChatPages />;
}
