import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { ChevronLeftIcon, ExternalIcon, MinusIcon, XIcon } from "../components/ui/Icons";
import { cx } from "../components/ui/styles";
import { badgeText, unreadWords } from "../utils/chat";
import ChatList from "./ChatList";
import ChatThread from "./ChatThread";
import { CHAT_BUTTON_ID, JOB_CHAT_CARD_ID, chatDock, useChatDock, useChatUnread, usePageChats } from "./chatStore";
import { chatIconButton } from "./chatStyles";

function close() {
  chatDock.close();
  document.getElementById(CHAT_BUTTON_ID)?.focus();
}

// The window's own buttons: open the same thing as a full page, fold it down, close it.
function WindowButtons({ fullPage }) {
  return (
    <>
      <Link to={fullPage} aria-label="Open full page" title="Open full page" className={chatIconButton} onClick={chatDock.close}>
        <ExternalIcon className="h-4 w-4" />
      </Link>
      <button type="button" aria-label="Minimise chat" title="Minimise" className={chatIconButton} onClick={chatDock.minimize}>
        <MinusIcon className="h-4 w-4" />
      </button>
      <button type="button" aria-label="Close chat" title="Close" className={chatIconButton} onClick={close}>
        <XIcon className="h-4 w-4" />
      </button>
    </>
  );
}

// Fold the window down and bring the page's own Job chat card into view.
function showOnPage() {
  chatDock.minimize();
  document.getElementById(JOB_CHAT_CARD_ID)?.scrollIntoView({ block: "center" });
}

// What the window shows in place of a conversation that the page behind it is already
// showing (a job's page, in its Job chat card). One conversation is only ever drawn once:
// two copies would each ask the server and mark messages read on their own, and a change
// made in one would lag in the other.
export function OnPageNotice({ onBack, onShow, actions }) {
  return (
    <>
      <header className="flex items-center gap-1 border-b border-border px-1.5 py-1.5">
        <button type="button" onClick={onBack} aria-label="Back to conversations" className={chatIconButton}>
          <ChevronLeftIcon className="h-5 w-5" />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-fg">Job chat</h2>
        {actions}
      </header>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-muted">This chat is open on the job page, under Job chat.</p>
        <Button variant="secondary" className="h-11" onClick={onShow}>Show it there</Button>
      </div>
    </>
  );
}

// The chat window in the bottom right corner of a computer screen, about 380 by 560. It
// shows the conversation list, then a conversation inside the same window, and can be
// folded down to its title bar or closed. It is drawn by the app's layout (ChatShell), so
// it stays open while the person moves between pages. A conversation the page is showing
// itself is not drawn here a second time (see OnPageNotice).
export default function ChatDock() {
  const dock = useChatDock();
  const unread = useChatUnread();
  const box = useRef(null);
  const restore = useRef(null);
  const { minimized, conversationId } = dock;
  const onPage = usePageChats().includes(conversationId);

  // Focus stays in the window. Folding it down takes away the button that was pressed, so
  // focus goes to the title bar's button that opens it again. Opening the window, or going
  // back to its list, puts focus on the window; so does opening a conversation, unless the
  // conversation took focus itself (the box to type in on a computer).
  useEffect(() => {
    if (minimized) restore.current?.focus();
    else if (conversationId === null || !box.current?.contains(document.activeElement)) box.current?.focus();
  }, [minimized, conversationId, onPage]);

  return (
    <aside
      ref={box}
      role="dialog"
      aria-label="Chat"
      tabIndex={-1}
      className={cx(
        "fixed bottom-4 right-4 z-40 flex w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-pop outline-none print:hidden",
        !minimized && "h-[560px] max-h-[calc(100dvh-6rem)]",
      )}
    >
      {minimized ? (
        <div className="flex items-center gap-1 px-1.5 py-1.5">
          <button
            ref={restore}
            type="button"
            onClick={chatDock.restore}
            aria-expanded="false"
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-left text-base font-semibold text-fg hover:bg-surface-2"
          >
            Chat
            {unread > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-none text-primary-fg">
                <span aria-hidden="true">{badgeText(unread)}</span>
                <span className="sr-only">, {unreadWords(unread)}</span>
              </span>
            )}
            <span className="sr-only">. Open the chat window</span>
          </button>
          <button type="button" aria-label="Close chat" title="Close" className={chatIconButton} onClick={close}>
            <XIcon className="h-4 w-4" />
          </button>
        </div>
      ) : conversationId === null ? (
        <>
          <header className="flex items-center gap-1 border-b border-border px-1.5 py-1.5">
            <h2 className="min-w-0 flex-1 pl-2.5 text-base font-semibold text-fg">Chat</h2>
            <WindowButtons fullPage="/chat" />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <ChatList onOpen={chatDock.show} />
          </div>
        </>
      ) : onPage ? (
        <OnPageNotice
          onBack={() => chatDock.show(null)}
          onShow={showOnPage}
          actions={<WindowButtons fullPage={`/chat/${conversationId}`} />}
        />
      ) : (
        <ChatThread
          key={conversationId}
          conversationId={conversationId}
          back={{ onClick: () => chatDock.show(null) }}
          headerActions={<WindowButtons fullPage={`/chat/${conversationId}`} />}
          onLeft={() => chatDock.show(null)}
        />
      )}
    </aside>
  );
}
