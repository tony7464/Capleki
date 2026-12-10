import { PublicShell, StatusCard } from "./PublicPage";
import { ButtonLink } from "./ui/Button";
import { EmptyState } from "./ui/Feedback";
import { SearchIcon } from "./ui/Icons";
import { PageHeader } from "./ui/PageHeader";

// An address the app has no page at, such as an old or mistyped link. Shown in place of a
// blank screen. home: where the button goes, and its words.
export default function NotFound({ home = "/", homeLabel = "Go to the home page" }) {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState
        icon={SearchIcon}
        title="There is no page at this address"
        description="The link may be old or mistyped."
        action={<ButtonLink to={home}>{homeLabel}</ButtonLink>}
      />
    </>
  );
}

// The same for the links clients are sent (request form, quote, pay page): no app menu, and
// no button into the app, which is not theirs.
export function LinkNotFound() {
  return (
    <PublicShell>
      <div className="pt-10">
        <StatusCard icon={SearchIcon} title="Page not found">
          The link may be old or mistyped. Check the link you were sent, or ask the business for a new one.
        </StatusCard>
      </div>
    </PublicShell>
  );
}
