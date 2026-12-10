import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ErrorMessage from "../components/ErrorMessage";
import Loading from "../components/Loading";
import Pagination from "../components/Pagination";
import { Badge, RequestStatusBadge } from "../components/ui/Badge";
import { ButtonLink } from "../components/ui/Button";
import { DataTable } from "../components/ui/DataTable";
import { EmptyState } from "../components/ui/Feedback";
import { CameraIcon, InboxIcon, SearchIcon, SettingsIcon } from "../components/ui/Icons";
import { PageHeader } from "../components/ui/PageHeader";
import { SearchInput } from "../components/ui/SearchInput";
import { StatusFilter } from "../components/ui/StatusFilter";
import { cx } from "../components/ui/styles";
import { useAuth } from "../context/useAuth";
import { usePaged, useUrlPage } from "../hooks";
import { statusLabel } from "../utils/format";
import { LIST_PAGE_SIZE } from "../utils/clients";
import { FROM_WEBSITE, REQUEST_STATUSES, formatReceived } from "../utils/requests";
import { isOwner } from "../utils/roles";

const FILTERS = [["", "All"], ...REQUEST_STATUSES.map((status) => [status, statusLabel(status)])];
const SEARCH_DELAY = 300;

function UnreadDot({ request }) {
  if (request.seen) return <span className="inline-block h-2 w-2 shrink-0" aria-hidden="true" />;
  return (
    <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-primary" title="Not opened yet">
      <span className="sr-only">Unread</span>
    </span>
  );
}

// A small tag on a request sent from the form on the business's own website
// (came_from "website"). Requests from the request form page have none.
export function FromWebsite({ request }) {
  if (request.came_from !== "website") return null;
  return <Badge tone="primary">{FROM_WEBSITE}</Badge>;
}

function RequestName({ request }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <UnreadDot request={request} />
      <Link
        to={`/requests/${request.id}`}
        className={cx("hover:text-primary hover:underline", request.seen ? "font-medium text-fg" : "font-semibold text-fg")}
      >
        {request.name}
      </Link>
      <FromWebsite request={request} />
    </span>
  );
}

// Phone and email on their own lines, so an email only wraps when it cannot fit.
function Contact({ request }) {
  if (!request.phone && !request.email) return <span className="text-subtle">—</span>;
  return (
    <span className="block text-muted">
      {request.phone && <span className="block whitespace-nowrap">{request.phone}</span>}
      {request.email && <span className="block [overflow-wrap:anywhere]">{request.email}</span>}
    </span>
  );
}

function PhotoCount({ count }) {
  if (!count) return <span className="text-subtle">—</span>;
  return (
    <span className="inline-flex items-center gap-1 text-muted" title={`${count} ${count === 1 ? "photo" : "photos"}`}>
      <CameraIcon className="h-4 w-4" />
      {count}
      <span className="sr-only">{count === 1 ? "photo" : "photos"}</span>
    </span>
  );
}

function columns(timeZone) {
  return [
    { key: "name", header: "Client", cell: (request) => <RequestName request={request} /> },
    { key: "service", header: "Service", cell: (request) => request.service_type },
    { key: "contact", header: "Contact", className: "max-w-56", cell: (request) => <Contact request={request} /> },
    { key: "photos", header: "Photos", cell: (request) => <PhotoCount count={request.photo_count} /> },
    { key: "status", header: "Status", cell: (request) => <RequestStatusBadge status={request.status} /> },
    {
      key: "received",
      header: "Received",
      align: "right",
      className: "whitespace-nowrap text-muted",
      cell: (request) => formatReceived(request.created_at, timeZone),
    },
  ];
}

function MobileCard({ request, timeZone }) {
  return (
    <Link to={`/requests/${request.id}`} className="-mx-4 -my-3.5 block px-4 py-3.5 active:bg-surface-2">
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <UnreadDot request={request} />
          <span className={cx("truncate text-fg", request.seen ? "font-medium" : "font-semibold")}>{request.name}</span>
        </span>
        <RequestStatusBadge status={request.status} />
      </div>
      <p className="mt-1 pl-4 text-sm text-fg">
        {request.service_type}
        {request.came_from === "website" && (
          <Badge tone="primary" className="ml-2 align-middle">{FROM_WEBSITE}</Badge>
        )}
        {request.photo_count > 0 && (
          <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-muted">
            <CameraIcon className="h-3.5 w-3.5" />
            {request.photo_count}
          </span>
        )}
      </p>
      <p className="mt-0.5 truncate pl-4 text-sm text-muted">{request.address}</p>
      <p className="mt-0.5 pl-4 text-xs text-subtle">{formatReceived(request.created_at, timeZone)}</p>
    </Link>
  );
}


export default function RequestsPage() {
  const { user } = useAuth();
  // ?status= and ?q= keep the filter across reloads and shared links.
  const [searchParams, setSearchParams] = useSearchParams();
  const status = REQUEST_STATUSES.includes(searchParams.get("status")) ? searchParams.get("status") : "";
  const q = searchParams.get("q") || "";
  const [search, setSearch] = useState(q);
  const query = new URLSearchParams({ per_page: String(LIST_PAGE_SIZE), ...(status && { status }), ...(q && { q }) }).toString();
  // ?page= keeps the page across reloads and Back from a request.
  const { setPage, result, error } = usePaged("/api/requests", query, useUrlPage(searchParams, setSearchParams));

  function updateParams(patch) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete("page");
    setSearchParams(next, { replace: true });
  }

  // Search a moment after typing stops.
  useEffect(() => {
    if (search.trim() === q) return undefined;
    const id = setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (search.trim()) next.set("q", search.trim());
      else next.delete("q");
      next.delete("page");
      setSearchParams(next, { replace: true });
    }, SEARCH_DELAY);
    return () => clearTimeout(id);
  }, [search, q, searchParams, setSearchParams]);

  const owner = isOwner(user);
  const timeZone = user.timezone;
  const filtered = Boolean(status || q);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Requests"
        description={
          result
            ? `${result.total} ${result.total === 1 ? "request" : "requests"}${filtered ? " found" : ""}`
            : "Requests sent through your request form"
        }
        actions={
          owner && (
            <ButtonLink to="/settings" variant="secondary">
              <SettingsIcon />
              Request form
            </ButtonLink>
          )
        }
      />
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <StatusFilter name="request-status" options={FILTERS} value={status} onChange={(next) => updateParams({ status: next })} />
        <SearchInput label="Search requests" value={search} onChange={setSearch} placeholder="Search name, phone, email, address" className="md:w-80" />
      </div>
      {error ? (
        <ErrorMessage error={error} />
      ) : !result ? (
        <Loading variant="list" label="Loading requests…" />
      ) : result.items.length ? (
        <DataTable
          columns={columns(timeZone)}
          rows={result.items}
          caption="Requests"
          renderMobile={(request) => <MobileCard request={request} timeZone={timeZone} />}
        />
      ) : filtered ? (
        <EmptyState
          icon={SearchIcon}
          title="No matching requests"
          description="Try another status or search."
        />
      ) : (
        <EmptyState
          icon={InboxIcon}
          title="No requests yet"
          description={
            owner
              ? "Share your request form link with clients. What they send shows up here."
              : "Requests that clients send through the business's request form show up here."
          }
          action={owner && <ButtonLink to="/settings">Get your form link</ButtonLink>}
        />
      )}
      {result && <Pagination page={result.page} pages={result.pages} onPage={setPage} />}
    </div>
  );
}
