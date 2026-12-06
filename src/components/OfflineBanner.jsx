import { useOnline } from "../utils/online";

// A slim bar under the menu while this device has no connection, so a save that fails
// is no surprise. Hidden when online, and never printed.
export default function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="border-b border-warning/30 bg-warning-soft text-warning-soft-fg print:hidden">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2 text-sm sm:px-6">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="font-semibold">No connection.</span> Changes will not save until you are back online.
        </span>
      </div>
    </div>
  );
}
