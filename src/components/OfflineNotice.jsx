import { Button } from "./ui/Button";
import { PinMark } from "./ui/Logo";

// The whole page when the app is opened with no connection by someone who was signed in:
// a calm message instead of the login page or a blank screen. It goes away by itself
// when the connection is back (see context/AuthContext.jsx).
// busy: a check is running now. onRetry: check again.
export default function OfflineNotice({ busy = false, onRetry }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-6 text-center">
      <PinMark className="h-14 w-14" />
      <h1 className="mt-5 font-display text-2xl font-bold tracking-tight">You're offline</h1>
      <p className="mt-2 text-sm text-muted" role="status">
        Capleki will reconnect when you have signal.
      </p>
      <div className="mt-6">
        <Button size="lg" onClick={onRetry} disabled={busy}>
          {busy ? "Checking…" : "Try again"}
        </Button>
      </div>
    </main>
  );
}
