import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import ConfirmDelete from "../components/ConfirmDelete";
import CreateInvoiceButton from "../components/CreateInvoiceButton";
import JobForm from "../components/JobForm";
import ChecklistCard from "../components/ChecklistCard";
import MaterialsCard from "../components/MaterialsCard";
import JobPhotos from "../components/JobPhotos";
import OnMyWayCard from "../components/OnMyWayCard";
import JobTimeCard from "../components/time/JobTimeCard";
import JobChatCard from "../chat/JobChatCard";
import SeriesCard from "../components/SeriesCard";
import SignatureCard from "../components/SignatureCard";
import VisitCard from "../components/VisitCard";
import Loading from "../components/Loading";
import TryAgain from "../components/TryAgain";
import { PersonChips } from "../components/ui/Avatar";
import { Badge, InvoiceStatusBadge, PaidBadge, RepeatBadge, StatusBadge } from "../components/ui/Badge";
import { ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/Feedback";
import { CalendarIcon, ClockIcon, DollarIcon, PhoneIcon } from "../components/ui/Icons";
import MapLink from "../components/MapLink";
import { PageHeader } from "../components/ui/PageHeader";
import { useAsync } from "../hooks";
import { deleteJobCopy } from "../utils/deleteJob";
import { DEFAULT_DURATION, formatDay, formatDuration, formatTimeRange } from "../utils/format";
import { jobBack, jobFormKey } from "../utils/jobs";
import { isEstimate } from "../utils/visits";

// Bill the job, or open the invoice it already has. A paid job's invoice decides its paid flag.
function InvoiceCard({ job }) {
  const invoice = job.invoice;
  if (invoice) {
    return (
      <Card title="Invoice">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm">
            <span className="font-medium tabular-nums text-fg">{invoice.label}</span>
            <InvoiceStatusBadge invoice={invoice} />
          </span>
          <ButtonLink to={`/invoices/${invoice.id}`} variant="secondary" size="sm">
            <DollarIcon />
            Open invoice
          </ButtonLink>
        </div>
        <p className="mt-2 text-xs text-muted">Paid is set by the invoice. Record payments there.</p>
      </Card>
    );
  }
  const reason =
    job.status === "cancelled" ? "Cancelled jobs are not billed." : job.paid ? "This job is already marked paid." : null;
  return (
    <Card title="Invoice" description="Bill this job: one line at its price. The client gets a link to pay online.">
      <CreateInvoiceButton source={{ job_id: job.id }} disabledReason={reason} />
    </Card>
  );
}

// Where the visit is and how to reach the customer, for the owner planning or calling ahead.
function CustomerCard({ job }) {
  return (
    <Card title="Customer">
      <div className="space-y-2 text-sm">
        <Link to={`/clients/${job.client_id}`} className="link font-medium">
          {job.client_name}
        </Link>
        {job.client_address ? (
          <p className="flex flex-wrap items-center gap-x-2 text-muted">
            {job.client_address} <MapLink address={job.client_address} />
          </p>
        ) : (
          <p className="text-muted">No address on file.</p>
        )}
        {job.client_phone && (
          <a href={`tel:${job.client_phone}`} className="link inline-flex items-center gap-1.5">
            <PhoneIcon className="h-3.5 w-3.5" /> {job.client_phone}
          </a>
        )}
      </div>
    </Card>
  );
}

export default function JobDetail() {
  const { id } = useParams();
  return <JobDetailView key={id} id={id} />;
}

function JobDetailView({ id }) {
  const navigate = useNavigate();
  const location = useLocation();
  // Bumped by Try again, to ask for the job and the crew list again.
  const [again, setAgain] = useState(0);
  const jobState = useAsync(api, `/api/jobs/${id}`, again);

  // After a series change: reload this visit (the series may have updated it). Stopping a
  // series can remove this visit; then go back to the jobs list.
  async function seriesChanged({ stopped = false } = {}) {
    try {
      jobState.setData(await api(`/api/jobs/${id}`));
    } catch (err) {
      if (stopped && err.status === 404) navigate("/jobs");
    }
  }
  const employeesState = useAsync(api, "/api/employees", again);
  const error = jobState.error || employeesState.error;
  const job = jobState.data;
  const employees = employeesState.data;
  // The Photos card and the job chat each catch up when the other changes a photo; the
  // chat also asks at once after anything else here writes a line into it.
  const [photosKey, setPhotosKey] = useState(0);
  const [chatKey, setChatKey] = useState(0);

  async function save(body) {
    jobState.setData(await api(`/api/jobs/${id}`, { method: "PATCH", body }));
  }

  // Back goes where the person came from (the calendar, a client, the shopping list), or to Jobs.
  const back = jobBack(location.state, { to: "/jobs", label: "Jobs" });
  if (error?.status === 404) {
    return (
      <>
        <PageHeader title="Job not found" back={back} />
        <EmptyState title="This job does not exist or was deleted." />
      </>
    );
  }
  if (error) {
    return (
      <>
        <PageHeader title="Job" back={back} />
        <TryAgain
          error={error}
          onRetry={() => setAgain((count) => count + 1)}
          retrying={jobState.retrying || employeesState.retrying}
        />
      </>
    );
  }
  if (!job || !employees) return <Loading />;
  const crewKey = job.assignees.map((person) => person.id).join(",");
  const minutes = job.duration_minutes ?? DEFAULT_DURATION;
  const estimate = isEstimate(job);
  // Saving the job can write a line into its chat (moved, crew changed, completed, cancelled).
  const chatPoke = `${chatKey}-${job.status}-${job.date}-${job.time}-${crewKey}`;

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {job.service_type}
            <StatusBadge status={job.status} />
            {job.repeats && <RepeatBadge text={job.repeats} />}
            {estimate ? <Badge tone="primary">Estimate visit</Badge> : <PaidBadge paid={job.paid} />}
          </span>
        }
        description={
          <span className="flex flex-col gap-1.5">
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <Link to={`/clients/${job.client_id}`} className="link w-fit">
                {job.client_name}
              </Link>
              {job.quote_id && (
                <Link to={`/quotes/${job.quote_id}`} className="link w-fit">
                  From quote #{job.quote_id}
                </Link>
              )}
              {job.from_visit && (
                <Link to={`/jobs/${job.from_visit.id}`} className="link w-fit">
                  From estimate visit on {formatDay(job.from_visit.date)}
                </Link>
              )}
            </span>
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <CalendarIcon className="h-3.5 w-3.5" />
                {formatDay(job.date, "long")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ClockIcon className="h-3.5 w-3.5" />
                {formatTimeRange(job.time, minutes)} ({formatDuration(minutes)})
              </span>
            </span>
          </span>
        }
      >
        <div className="mt-3">
          <PersonChips people={job.assignees} />
        </div>
      </PageHeader>
      {estimate ? (
        // An estimate visit: the customer and the visit's details and quote first, then what the
        // crew found there (photos, materials, the job chat). The crew's tools sit beside.
        <div className="grid items-start gap-6 lg:grid-cols-5">
          <div className="space-y-6 lg:col-span-3">
            <CustomerCard job={job} />
            <VisitCard job={job} onChanged={jobState.setData} canEdit canOpenQuote />
            <JobPhotos
              jobId={job.id}
              reloadKey={photosKey}
              defaultKind="before"
              onPhotosChanged={() => setChatKey((key) => key + 1)}
            />
            <MaterialsCard key={`materials-${job.status}`} jobId={job.id} />
            <JobChatCard jobId={job.id} pokeKey={chatPoke} onPhotosChanged={() => setPhotosKey((key) => key + 1)} />
          </div>
          <div className="space-y-6 lg:col-span-2">
            <OnMyWayCard key={`on-my-way-${job.status}`} jobId={job.id} onSent={() => setChatKey((key) => key + 1)} />
            <ChecklistCard key={`checklist-${job.service_type}`} jobId={job.id} hideEmpty />
            <JobTimeCard jobId={job.id} crew={job.assignees} reloadKey={`${job.status}-${minutes}`} />
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-5">
          <Card title="Edit job" className="lg:col-span-3">
            <JobForm
              key={jobFormKey(job)}
              employees={employees}
              initial={job}
              onSubmit={save}
              submitLabel="Save changes"
            />
          </Card>
          <div className="space-y-6 lg:col-span-2">
            <CustomerCard job={job} />
            <InvoiceCard job={job} />
            <SeriesCard job={job} employees={employees} onChanged={seriesChanged} />
            <OnMyWayCard key={`on-my-way-${job.status}`} jobId={job.id} onSent={() => setChatKey((key) => key + 1)} />
            <ChecklistCard key={`checklist-${job.service_type}`} jobId={job.id} />
            <MaterialsCard key={`materials-${job.status}`} jobId={job.id} />
            <JobTimeCard jobId={job.id} crew={job.assignees} reloadKey={`${job.status}-${minutes}`} />
            <JobPhotos
              jobId={job.id}
              reloadKey={photosKey}
              onPhotosChanged={() => setChatKey((key) => key + 1)}
            />
            <SignatureCard jobId={job.id} onSigned={() => setChatKey((key) => key + 1)} />
            <JobChatCard jobId={job.id} pokeKey={chatPoke} onPhotosChanged={() => setPhotosKey((key) => key + 1)} />
          </div>
        </div>
      )}
      <ConfirmDelete
        {...deleteJobCopy(job)}
        onConfirm={async () => {
          await api(`/api/jobs/${id}`, { method: "DELETE" });
          navigate("/jobs");
        }}
      />
    </div>
  );
}
