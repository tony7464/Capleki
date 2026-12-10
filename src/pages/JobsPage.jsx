import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import ErrorMessage from "../components/ErrorMessage";
import JobForm from "../components/JobForm";
import JobList from "../components/JobList";
import Loading from "../components/Loading";
import Pagination from "../components/Pagination";
import TryAgain from "../components/TryAgain";
import { Button, ButtonLink } from "../components/ui/Button";
import { CartIcon, PlusIcon } from "../components/ui/Icons";
import { Alert } from "../components/ui/Feedback";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { SearchInput } from "../components/ui/SearchInput";
import { StatusFilter } from "../components/ui/StatusFilter";
import { useAsync, usePaged } from "../hooks";
import {
  DEFAULT_WHEN,
  JOB_STATUS_FILTERS,
  WHEN_OPTIONS,
  jobsEmptyNote,
  jobsListFilter,
  jobsOrderNote,
  jobsQuery,
  madeWithoutRepeat,
  repeatFailedNote,
  withParam,
  withoutNewJob,
} from "../utils/jobs";
import { createJob as addJob } from "../utils/series";

// Search a moment after typing stops, as on the other lists.
const SEARCH_DELAY = 300;

export default function JobsPage() {
  // ?new=1 opens the new-job form; ?client=<id> also picks the client, unless it is archived.
  const [searchParams, setSearchParams] = useSearchParams();
  const presetClient = searchParams.get("client");
  const [creating, setCreating] = useState(() => Boolean(presetClient || searchParams.get("new")));
  // The list opens on today's jobs and later; Past and All dates are one tap away.
  const [when, setWhen] = useState(DEFAULT_WHEN);
  const [paid, setPaid] = useState("");
  // ?status= and ?q= keep the status and search across reloads and Back (see jobsListFilter).
  // search: what is in the box. q: what the list was last asked for.
  const { status, q } = jobsListFilter(searchParams);
  const [search, setSearch] = useState(q);
  const [actionError, setActionError] = useState(null);
  // A job that was added but could not be set to repeat: { job, text }.
  const [repeatProblem, setRepeatProblem] = useState(null);
  const [again, setAgain] = useState(0);
  const [pending, setPending] = useState({});
  const pendingKeys = useRef(new Set());
  const query = jobsQuery({ when, status, paid, q });
  const employeesState = useAsync(api, "/api/employees", again);
  const jobsState = usePaged("/api/jobs", query);

  function pick(setter) {
    return (value) => {
      setter(value);
      jobsState.setPage(1);
    };
  }

  const { setPage } = jobsState;
  useEffect(() => {
    if (search.trim() === q) return undefined;
    const id = setTimeout(() => {
      setSearchParams(withParam(searchParams, "q", search.trim()), { replace: true });
      setPage(1);
    }, SEARCH_DELAY);
    return () => clearTimeout(id);
  }, [search, q, searchParams, setSearchParams, setPage]);

  function setStatus(next) {
    setSearchParams(withParam(searchParams, "status", next), { replace: true });
  }

  function closeForm() {
    setCreating(false);
    // Only the form's own ?new and ?client go: the status and search stay.
    if (searchParams.has("new") || searchParams.has("client")) setSearchParams(withoutNewJob(searchParams), { replace: true });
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
    jobsState.reset();
    closeForm();
  }

  function retry() {
    setAgain((count) => count + 1);
    jobsState.reload();
  }

  async function updateJob(id, patch) {
    const key = `${id}:${Object.keys(patch)[0]}`;
    if (pendingKeys.current.has(key)) return;
    const existing = jobsState.result.items.find((job) => job.id === id);
    if (!existing) return;
    const previous = Object.fromEntries(Object.keys(patch).map((field) => [field, existing[field]]));
    pendingKeys.current.add(key);
    setPending((current) => ({ ...current, [key]: true }));
    setActionError(null);
    // Optimistic update: show the new value immediately, then roll back if the save fails.
    jobsState.setResult((current) => ({
      ...current,
      items: current.items.map((job) => (job.id === id ? { ...job, ...patch } : job)),
    }));
    try {
      await api(`/api/jobs/${id}`, { method: "PATCH", body: patch });
      jobsState.reload();
    } catch (err) {
      jobsState.setResult((current) => ({
        ...current,
        items: current.items.map((job) => (job.id === id ? { ...job, ...previous } : job)),
      }));
      setActionError(err);
    } finally {
      pendingKeys.current.delete(key);
      setPending((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  }

  async function deleteJob(id) {
    setActionError(null);
    try {
      await api(`/api/jobs/${id}`, { method: "DELETE" });
      jobsState.reload();
    } catch (err) {
      setActionError(err);
    }
  }

  const error = employeesState.error || jobsState.error;
  const ready = Boolean(employeesState.data && jobsState.result);

  const paidOptions = [["", "Paid and unpaid"], ["true", "Paid"], ["false", "Unpaid"]];
  const total = jobsState.result?.total;
  const filtered = Boolean(status || paid || q);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Jobs"
        description={jobsOrderNote(when)}
        actions={
          <>
            <ButtonLink to="/shopping" variant="secondary">
              <CartIcon />
              Shopping list
            </ButtonLink>
            <Button onClick={() => setCreating(true)}>
              <PlusIcon />
              New job
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <StatusFilter name="job-status" options={JOB_STATUS_FILTERS} value={status} onChange={pick(setStatus)} />
        <SearchInput label="Search jobs" value={search} onChange={setSearch} placeholder="Search client, address, service, notes" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Filter label="When" value={when} onChange={pick(setWhen)} options={WHEN_OPTIONS} />
        <Filter label="Paid" value={paid} onChange={pick(setPaid)} options={paidOptions} />
        {ready && !error && (
          <span className="ml-auto text-sm text-muted">
            {total} {total === 1 ? "job" : "jobs"}
          </span>
        )}
      </div>
      {repeatProblem && (
        <Alert tone="warning">
          {repeatProblem.text}{" "}
          <Link to={`/jobs/${repeatProblem.job.id}`} className="link">
            Open the job
          </Link>
        </Alert>
      )}
      <ErrorMessage error={actionError} />
      {error ? (
        <TryAgain error={error} onRetry={retry} retrying={employeesState.retrying || jobsState.retrying} />
      ) : !ready ? (
        <Loading />
      ) : (
        <>
          <JobList
            jobs={jobsState.result.items}
            showClient
            onUpdate={updateJob}
            onDelete={deleteJob}
            pending={pending}
            empty={jobsEmptyNote(when, filtered)}
            emptyAction={
              filtered || when === "past" ? null : (
                <Button onClick={() => setCreating(true)}>
                  <PlusIcon />
                  {when ? "New job" : "Schedule your first job"}
                </Button>
              )
            }
          />
          <Pagination page={jobsState.result.page} pages={jobsState.result.pages} onPage={jobsState.setPage} />
        </>
      )}
      {creating && employeesState.data && (
        <Modal title="New job" description="Times are in your business time zone." onClose={closeForm} size="lg">
          <JobForm
            employees={employeesState.data}
            initial={presetClient ? { client_id: presetClient } : null}
            onSubmit={createJob}
            onCancel={closeForm}
            submitLabel="Add job"
          />
        </Modal>
      )}
    </div>
  );
}

function Filter({ label, value, onChange, options }) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="field-sm h-9 pr-8 pointer-coarse:h-11">
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>{optionLabel}</option>
        ))}
      </select>
    </label>
  );
}
