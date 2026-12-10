import { Suspense, lazy } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { useMediaQuery } from "../hooks";
import { isUnder } from "../utils/navLinks";
import { useChatDock, useChatShell } from "./chatStore";
import { usePushShell } from "./pushStore";

// The chat window loads on first use, so the main bundle stays small.
const ChatDock = lazy(() => import("./ChatDock"));

// The md width, where the phone tab bar gives way to the top menu.
const WIDE = "(min-width: 48rem)";

// Chat's part of the signed-in layout, drawn once by AppShell.jsx beside the pages. It starts
// the outbox for whoever is signed in (so messages typed before a reload are sent at app
// start), and shows the corner chat window while it is open: only on a computer-sized
// screen, and not on the chat pages themselves, which already show the same thing.
// Whether it is open is kept outside the pages, so it survives moving between them.
// It also looks after push notifications for whoever is signed in (see usePushShell).
export default function ChatShell() {
  useChatShell();
  usePushShell();
  const { user, loading } = useAuth();
  const dock = useChatDock();
  const wide = useMediaQuery(WIDE);
  const { pathname } = useLocation();
  if (loading || !user || !dock.open || !wide || isUnder(pathname, "/chat")) return null;
  return (
    <Suspense fallback={null}>
      <ChatDock />
    </Suspense>
  );
}
