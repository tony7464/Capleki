import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { ChatIcon } from "../components/ui/Icons";
import { useMediaQuery } from "../hooks";
import { FROM_LIST, threadBack } from "../utils/chat";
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
export default function ChatPage() {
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
