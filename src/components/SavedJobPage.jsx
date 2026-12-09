import { DEFAULT_DURATION, formatDay, formatDuration, formatTimeRange } from "../utils/format";
import { isEstimate } from "../utils/visits";
import ChecklistCard from "./ChecklistCard";
import JobPhotos from "./JobPhotos";
import MapLink from "./MapLink";
import MaterialsCard from "./MaterialsCard";
import SavedCopyNote from "./SavedCopyNote";
import { PersonChips } from "./ui/Avatar";
import { Badge, RepeatBadge, StatusBadge } from "./ui/Badge";
import { Card } from "./ui/Card";
import { CalendarIcon, ClockIcon, PhoneIcon } from "./ui/Icons";
import { PageHeader } from "./ui/PageHeader";
import { buttonClass } from "./ui/styles";

// A crew member's job page with no signal: the last copy the phone saw, clearly marked.
// It shows what can be read (who, where, when, the instructions, the checklist and the
// materials, each as last seen) and the one thing that works with no signal: adding
// photos, which wait on the phone and send by themselves. Clocking in, "on my way", the
// job chat, the signature and marking the job done all need the server, so they are left
// out and the note says so. The live page takes its place as soon as it loads.
// job: the saved answer of GET /api/jobs/<id> (it never holds a price). savedAt: when it
// was saved. back: { to, label } for the link above the title.
export default function SavedJobPage({ job, savedAt, back }) {
  const minutes = job.duration_minutes ?? DEFAULT_DURATION;
  const estimate = isEstimate(job);
  return (
    <div className="space-y-6">
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {job.service_type}
            <StatusBadge status={job.status} />
            {job.repeats && <RepeatBadge text={job.repeats} />}
            {estimate && <Badge tone="primary">Estimate visit</Badge>}
          </span>
        }
        description={
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-base text-fg">
            <span className="inline-flex items-center gap-1.5">
              <CalendarIcon className="h-4 w-4 text-muted" />
              {formatDay(job.date, "long")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ClockIcon className="h-4 w-4 text-muted" />
              {formatTimeRange(job.time, minutes)}
              <span className="text-sm text-muted">({formatDuration(minutes)})</span>
            </span>
          </span>
        }
      />
      <SavedCopyNote at={savedAt}>
        You can still add photos. Clocking in, the job chat and marking the job done need signal.
      </SavedCopyNote>
      <div className="grid items-start gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card title={job.client_name}>
            <div className="space-y-4">
              {job.client_address ? (
                <p className="text-sm">{job.client_address}</p>
              ) : (
                <p className="text-sm text-muted">No address on file.</p>
              )}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <MapLink address={job.client_address} asButton label="Directions" />
                {job.client_phone && (
                  <a href={`tel:${job.client_phone}`} className={buttonClass({ variant: "secondary" })}>
                    <PhoneIcon />
                    Call {job.client_phone}
                  </a>
                )}
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Crew</p>
                <PersonChips people={job.assignees || []} />
              </div>
              {job.notes && (
                <div className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning-soft-fg">
                  <p className="text-xs font-semibold uppercase tracking-wide">Instructions</p>
                  <p className="mt-1 whitespace-pre-wrap">{job.notes}</p>
                </div>
              )}
            </div>
          </Card>
          <ChecklistCard jobId={job.id} hideEmpty />
          <MaterialsCard jobId={job.id} />
        </div>
        <div className="space-y-6 lg:col-span-2">
          <JobPhotos jobId={job.id} defaultKind={!estimate && job.status === "completed" ? "after" : "before"} />
        </div>
      </div>
    </div>
  );
}
