import { Badge } from "../../components/ui/Badge";

// Whether what the owner sees in the editor is what visitors see, from the site's
// has_changes (which the server works out) and the save status (an edit not saved yet is a
// change too, even before the server knows of it).
function liveState(site, status) {
  if (!site.published) {
    // Down (taken down by the owner or by support) is not the same as never published.
    if (site.can_relaunch || site.taken_down) return { tone: "neutral", words: "Not live", tip: "Visitors cannot see your site right now." };
    return { tone: "neutral", words: "Not live yet", tip: "Visitors see your site after you press Publish." };
  }
  // A save that failed and is not being tried again: the edit was let go (403 or 404), set
  // aside after a newer copy turned up, or refused. Publish cannot send it, so promise nothing.
  if (status === "error") return { tone: "warning", words: "Changes not live yet", tip: "Some changes are not saved. See the message above." };
  if (site.has_changes || status !== "saved") {
    const tip = status === "saved" ? "Your changes are saved. Visitors see them after you press Publish." : "Visitors see your changes after you press Publish.";
    return { tone: "warning", words: "Changes not live yet", tip };
  }
  return { tone: "success", words: "Live", tip: "Visitors see what you see here." };
}

// The pill beside Preview and Publish. The tip shows on hover. A screen reader gets the
// words and the tip once, from the hidden text, and skips the pill drawn for the eye.
export default function LiveState({ site, status }) {
  const { tone, words, tip } = liveState(site, status);
  return (
    <span className="inline-flex">
      <span title={tip} aria-hidden="true" className="inline-flex">
        <Badge tone={tone}>{words}</Badge>
      </span>
      <span className="sr-only">
        {words}. {tip}
      </span>
    </span>
  );
}
