import { useEffect, useState } from "react";
import { api } from "../api";
import DayDriveTimes from "../components/DayDriveTimes";
import ErrorMessage from "../components/ErrorMessage";
import JobList from "../components/JobList";
import Loading from "../components/Loading";
import Pagination from "../components/Pagination";
import SavedCopyNote from "../components/SavedCopyNote";
import { ButtonLink } from "../components/ui/Button";
import { EmptyState } from "../components/ui/Feedback";
import { CalendarIcon, CartIcon, PlusIcon } from "../components/ui/Icons";
import { PageHeader, SectionHeader } from "../components/ui/PageHeader";
import { useAuth } from "../context/useAuth";
import { getSavedCopies, useSavedAsync } from "../hooks";
import { prettyTimeZone } from "../utils/format";
import { useOnline } from "../utils/online";
import { aheadPaths, copyFallback, savedOwner, unreachableWords } from "../utils/savedCopies";
import { businessToday } from "../utils/time";

// The employee home page: jobs assigned to this employee, soonest first, then past jobs.
// With no signal the lists show the last copy the phone saw, marked as a saved copy, and
// load again by themselves when signal is back. While there is signal, the pages of
// today's jobs are fetched ahead and kept, so each of them opens with no signal too.
export default function MyJobsPage() {
  const { user } = useAuth();
  // When each list on the page is a saved copy, and from when: the note shows once, at
  // the top, with the older of the two times.
  const [copies, setCopies] = useState({});
  const [noteCopy] = useState(() => (when, at) => setCopies((current) => (current[when] === at ? current : { ...current, [when]: at })));
  const times = Object.values(copies).filter((at) => at !== null && at !== undefined);
  const savedAt = times.length ? Math.min(...times) : null;

  return (
    <div className="space-y-8">
      <PageHeader
        title="My jobs"
        description={`Jobs assigned to you. Times are ${prettyTimeZone(user.timezone)} time.`}
        actions={
          <>
            <ButtonLink to="/calendar" variant="secondary">
              <CalendarIcon />
              Calendar
            </ButtonLink>
            <ButtonLink to="/shopping" variant="secondary">
              <CartIcon />
              Shopping list
            </ButtonLink>
            <ButtonLink to="/calendar?addLunch=1">
              <PlusIcon />
              Add lunch
            </ButtonLink>
          </>
        }
      />
      <DayDriveTimes date={businessToday(user.timezone)} title="Today's drives" />
      <SavedCopyNote at={savedAt} />
      <JobSection title="Upcoming" when="upcoming" empty="No upcoming jobs assigned to you." ahead onSavedAt={noteCopy} />
      <JobSection title="Past" when="past" empty="No past jobs yet." onSavedAt={noteCopy} />
    </div>
  );
}

// ahead: keep the pages of today's jobs in this list on the phone (see aheadPaths).
// onSavedAt(when, at): whether this list is a saved copy right now (at: when it was saved,
// or null), so the page can say so once for both lists.
function JobSection({ title, when, empty, ahead = false, onSavedAt }) {
  const { user } = useAuth();
  const online = useOnline();
  const [page, setPage] = useState(1);
  const { data, error, savedAt } = useSavedAsync(`/api/jobs?when=${when}&page=${page}`);
  // The page last shown stays on screen while another one loads, so the list does not
  // blank and jump under the thumb.
  const [shown, setShown] = useState(null);
  // The last row on this page is gone (the job was moved or taken away): step back.
  const emptyPage = Boolean(data) && savedAt === null && data.items.length === 0 && page > 1;
  if (emptyPage) setPage(page - 1);
  else if (data && data !== shown) setShown(data);
  const result = emptyPage ? shown : data || shown;
  useEffect(() => {
    onSavedAt?.(when, savedAt);
  }, [onSavedAt, when, savedAt]);
  const owner = savedOwner(user);
  const today = businessToday(user.timezone);
  const fresh = ahead && page === 1 && savedAt === null ? data : null;

  useEffect(() => {
    if (!fresh || !owner) return;
    getSavedCopies().keepAhead(owner, aheadPaths(fresh.items, today), api);
  }, [fresh, owner, today]);

  return (
    <section className="space-y-3">
      <SectionHeader title={title} />
      {error && copyFallback(error) === "copy" ? (
        <EmptyState title={unreachableWords(online)} description="This list was not saved on this phone. It loads when you have signal." />
      ) : error ? (
        <ErrorMessage error={error} />
      ) : !result ? (
        <Loading variant="list" />
      ) : (
        <>
          <JobList jobs={result.items} showClient linkBase="/my-jobs" showMoney={false} empty={empty} />
          <Pagination page={result.page} pages={result.pages} onPage={setPage} />
        </>
      )}
    </section>
  );
}
