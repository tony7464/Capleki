import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { useAsync, useMediaQuery, useSchedule, useSchedulePrefs } from "../../hooks";
import { DEFAULT_DURATION } from "../../utils/format";
import { hiddenFromPrefs, prefsFromHidden } from "../../utils/schedulePrefs";
import ErrorMessage from "../ErrorMessage";
import JobForm from "../JobForm";
import Loading from "../Loading";
import { Toast } from "../ui/Feedback";
import { Modal } from "../ui/Modal";
import Legend from "./Legend";
import { JobQuickView, LunchQuickView } from "./QuickViews";
import TeamDay from "./TeamDay";
import DayDriveTimes from "../DayDriveTimes";
import { backState, madeWithoutRepeat, repeatFailedNote, scheduleHint, scheduleJobPath } from "../../utils/jobs";
import { createJob as addJob } from "../../utils/series";

// FullCalendar is the largest dependency; load it only on pages with a calendar.
const ScheduleCalendar = lazy(() => import("./ScheduleCalendar"));

// A single click on the time grid selects one 30-minute slot; treat that as "a job here".
const CLICK_MINUTES = 30;
const PAGE_VIEWS = [
  ["teamDay", "Team"],
  ["timeGridDay", "Day"],
  ["timeGridWeek", "Week"],
  ["dayGridMonth", "Month"],
  ["listWeek", "List"],
];
const PAGE_VIEW_TYPES = new Set(PAGE_VIEWS.map(([type]) => type));
const PAGE_DEFAULT_VIEW = "teamDay";
const PHONE_QUERY = "(max-width: 639px)";
const TOUCH_QUERY = "(pointer: coarse)";

// Loaded only when the owner opens it, so client-admins never ask for owner-only lists.
function NewJobDialog({ initial, onSubmit, onClose }) {
  const employees = useAsync(api, "/api/employees");
  return (
    <Modal title="New job" description="Times are in your business time zone." onClose={onClose} size="lg">
      {employees.error ? (
        <ErrorMessage error={employees.error} />
      ) : !employees.data ? (
        <Loading />
      ) : (
        <>
          <p className="mb-4 text-sm text-muted">
            Going out to look at the work first?{" "}
            <Link
              className="link"
              to={`/visits/new?date=${initial?.date || ""}&time=${(initial?.time || "09:00").slice(0, 5)}`}
            >
              Book an estimate visit instead
            </Link>
          </p>
          <JobForm
            employees={employees.data}
            initial={initial}
            onSubmit={onSubmit}
            onCancel={onClose}
            submitLabel="Add job"
          />
        </>
      )}
    </Modal>
  );
}

function PrefsToast({ prefs }) {
  if (prefs.saveError) {
    return (
      <Toast
        onClose={prefs.dismissErrors}
        action={
          <button type="button" onClick={prefs.retry} className="rounded-md px-2 py-1 text-xs font-semibold underline-offset-2 hover:underline">
            Retry
          </button>
        }
      >
        Your schedule settings did not save. They still apply on this screen.
      </Toast>
    );
  }
  if (prefs.loadError) {
    return (
      <Toast tone="warning" onClose={prefs.dismissErrors}>
        Your saved schedule settings could not be loaded, so everyone is shown.
      </Toast>
    );
  }
  return null;
}

// The team calendar, shared by the owner dashboard and the Schedule page.
//
// mode: "owner" (create, drag, prices) or "admin" (an employee with client access:
// read-only, no prices, and "Open job" only on their own assigned jobs).
// variant: "page" adds the Team day view and remembers the chosen view; "dashboard"
// is the compact owner calendar. Both share the saved show/hide toggles.
// reloadKey: bump to refetch after a change made elsewhere on the page.
// onChanged: called after a job is created or moved, so the page can refresh its totals.
// What decides a day's drives: which jobs, when, how long, where, and who. When any of it
// changes (a job is moved or reassigned), the drives are worked out again.
function dayJobsKey(jobs, day) {
  return (jobs || [])
    .filter((job) => job.date === day)
    .map((job) => [job.id, job.time, job.duration_minutes, job.status, job.client_id, job.assignees.map((person) => person.id).join("+")].join(":"))
    .join(",");
}

export default function TeamSchedule({ mode, variant, timezone, selfId, reloadKey = 0, onChanged }) {
  const page = variant === "page";
  const owner = mode === "owner";
  const [range, setRange] = useState(null);
  const [ownKey, setOwnKey] = useState(0);
  const schedule = useSchedule(range, `${reloadKey}.${ownKey}`, page ? "/api/schedule/team" : "/api/schedule");
  const prefs = useSchedulePrefs();
  const [dialog, setDialog] = useState(null);
  const [moveError, setMoveError] = useState(null);
  const [notice, setNotice] = useState(null);
  // A job that was added but could not be set to repeat: { job, text }.
  const [repeatProblem, setRepeatProblem] = useState(null);
  const hidden = useMemo(() => hiddenFromPrefs(prefs.prefs), [prefs.prefs]);
  const zone = schedule.data?.timezone || timezone;
  const phone = useMediaQuery(PHONE_QUERY);
  const touch = useMediaQuery(TOUCH_QUERY);

  const changeRange = useCallback((next) => {
    setRange((current) => (current && current.start === next.start && current.end === next.end ? current : next));
  }, []);

  async function moveJob(job, patch) {
    setMoveError(null);
    const updated = await api(`/api/jobs/${job.id}`, { method: "PATCH", body: patch });
    schedule.setData((data) => ({ ...data, jobs: data.jobs.map((item) => (item.id === updated.id ? updated : item)) }));
    onChanged?.();
  }

  // From the quick view. A job someone already deleted elsewhere (404) is gone either way.
  async function deleteJob(job) {
    try {
      await api(`/api/jobs/${job.id}`, { method: "DELETE" });
    } catch (err) {
      if (err.status !== 404) throw err;
    }
    schedule.setData((data) => ({ ...data, jobs: data.jobs.filter((item) => item.id !== job.id) }));
    setDialog(null);
    setNotice(`Deleted ${job.service_type}${job.client_name ? ` for ${job.client_name}` : ""}.`);
    onChanged?.();
  }

  async function createJob(body) {
    setRepeatProblem(null);
    try {
      await addJob(body);
    } catch (err) {
      const job = madeWithoutRepeat(err);
      if (!job) throw err;
      // The job is saved. Close the form so "Add job" cannot add it a second time.
      setRepeatProblem({ job, text: repeatFailedNote(err) });
    }
    setDialog(null);
    setOwnKey((key) => key + 1);
    onChanged?.();
  }

  function startCreate({ date, time, minutes, allDay, employeeId }) {
    setDialog({
      type: "create",
      initial: {
        date,
        time: time ?? "09:00",
        duration_minutes: allDay || !minutes || minutes <= CLICK_MINUTES ? DEFAULT_DURATION : minutes,
        ...(employeeId ? { assignees: [{ id: employeeId }] } : {}),
      },
    });
  }

  // "admin" mode is a lead: they can also open any estimate visit, such as one they booked
  // for someone else.
  function openTo(job) {
    return scheduleJobPath(job, { owner, lead: mode === "admin", selfId });
  }
  // So "back" on the job returns here, not to the Jobs list.
  const cameFrom = page ? backState("/schedule", "Schedule") : backState("/dashboard", "Dashboard");

  if (!prefs.prefs) return <Loading label="Loading calendar…" />;

  // ScheduleCalendar leaves Week out on phones and starts on fallbackView there instead,
  // without changing what is saved for the person's other devices.
  const savedView = PAGE_VIEW_TYPES.has(prefs.prefs.view) ? prefs.prefs.view : PAGE_DEFAULT_VIEW;
  const customViews = page
    ? {
        teamDay: ({ day, today, now }) => (
          <>
            <TeamDay
              day={day}
              today={today}
              now={now}
              data={schedule.data}
              hidden={hidden}
              mode={mode}
              onJobClick={(job) => setDialog({ type: "job", job })}
              onLunchClick={(lunch) => setDialog({ type: "lunch", lunch })}
              onCreate={owner ? startCreate : undefined}
            />
            <div className="mt-4">
              <DayDriveTimes date={day} team refreshKey={dayJobsKey(schedule.data?.jobs, day)} />
            </div>
          </>
        ),
      }
    : undefined;

  return (
    <div>
      <ErrorMessage error={schedule.error || moveError} className="mb-3" />
      <Suspense fallback={<Loading label="Loading calendar…" />}>
        <ScheduleCalendar
          mode={mode}
          timezone={zone}
          data={schedule.data}
          loading={schedule.loading}
          hidden={hidden}
          {...(page
            ? {
                views: PAGE_VIEWS,
                fallbackView: PAGE_DEFAULT_VIEW,
                customViews,
                initialView: savedView,
                onViewChange: (view) => prefs.update({ view }),
              }
            : {})}
          onRangeChange={changeRange}
          onJobClick={(job) => setDialog({ type: "job", job })}
          onLunchClick={(lunch) => setDialog({ type: "lunch", lunch })}
          onSelect={owner ? startCreate : undefined}
          onJobMove={owner ? moveJob : undefined}
          onMoveError={setMoveError}
        >
          <Legend data={schedule.data} hidden={hidden} onChange={(next) => prefs.update(prefsFromHidden(next))} />
        </ScheduleCalendar>
      </Suspense>
      <p className="mt-3 text-xs text-muted">
        {scheduleHint({ owner, page, phone, touch })}
      </p>
      {dialog?.type === "job" && (
        <JobQuickView
          job={dialog.job}
          showMoney={owner}
          openTo={openTo(dialog.job)}
          openState={cameFrom}
          onClose={() => setDialog(null)}
          onDelete={owner ? () => deleteJob(dialog.job) : undefined}
        />
      )}
      {dialog?.type === "lunch" && <LunchQuickView lunch={dialog.lunch} onClose={() => setDialog(null)} />}
      {dialog?.type === "create" && owner && (
        <NewJobDialog initial={dialog.initial} onSubmit={createJob} onClose={() => setDialog(null)} />
      )}
      {notice && (
        <Toast tone="success" onClose={() => setNotice(null)}>
          {notice}
        </Toast>
      )}
      {repeatProblem && (
        <Toast
          tone="warning"
          onClose={() => setRepeatProblem(null)}
          action={
            <Link
              to={`/jobs/${repeatProblem.job.id}`}
              state={cameFrom}
              className="tap-target shrink-0 rounded-md px-2 py-1 text-xs font-semibold underline-offset-2 hover:underline"
            >
              Open the job
            </Link>
          }
        >
          {repeatProblem.text}
        </Toast>
      )}
      <PrefsToast prefs={prefs} />
    </div>
  );
}
