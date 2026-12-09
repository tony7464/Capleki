import { useAuth } from "../context/useAuth";
import { useOnline } from "../utils/online";
import { savedCopyWords } from "../utils/savedCopies";
import { cx } from "./ui/styles";

// The line that marks something as the phone's last copy, not the live page:
// "Saved copy from 2:15 PM. You're offline." (or, with a connection that does not reach
// the server, "... Can't reach Capleki right now."). children: anything to add after it.
// It goes away by itself when the page loads again with signal.
export default function SavedCopyNote({ at, children, className }) {
  const auth = useAuth();
  const online = useOnline();
  if (at === null || at === undefined) return null;
  return (
    <p role="status" className={cx("rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning-soft-fg", className)}>
      <span className="font-semibold">{savedCopyWords(at, { timeZone: auth?.user?.timezone, online })}</span>
      {children ? <> {children}</> : null}
    </p>
  );
}
