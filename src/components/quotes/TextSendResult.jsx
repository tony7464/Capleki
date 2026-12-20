import { useTextingSummary } from "../../hooks";
import { textingAlert } from "../../utils/texting";
import TextingAlert from "../TextingAlert";
import TextLimitUpgrade from "../billing/TextLimitUpgrade";
import { Alert } from "../ui/Feedback";

// Whether the quote link also went out by text. Shown after sending a quote, on the owner's
// quote page and on the visit page of someone who quotes on site.
// result: what POST /api/quotes/<id>/send answered. phone: the number on the quote.
export default function TextSendResult({ result, phone }) {
  // Twilio took the text, but carriers may be blocking texts right now (owners are told).
  const handed = result?.sms === "queued" && result.sms_delivery === "twilio";
  const texting = useTextingSummary(handed);
  if (!result?.sms) return null;
  if (result.sms === "queued") {
    return handed ? (
      <>
        {textingAlert(texting) ? (
          <Alert tone="warning">The link went to Twilio for {phone}, but texts are not arriving right now (see below).</Alert>
        ) : (
          <Alert tone="success">The link was also texted to {phone}.</Alert>
        )}
        <TextingAlert summary={texting} />
      </>
    ) : (
      <Alert tone="info">Texting isn't set up yet, so the link was not texted to {phone}.</Alert>
    );
  }
  const reasons = {
    skipped_opted_out: "Not texted: they are marked not to be texted.",
    skipped_no_consent: "Not texted: they have not agreed to job texts at this number.",
    recently_texted: "Not texted again: the link was texted to them a few minutes ago.",
    limit: "Not texted: today's text limit for your business is used up.",
  };
  return reasons[result.sms] ? (
    <Alert tone="info">
      {reasons[result.sms]}
      {result.sms === "limit" && <TextLimitUpgrade />}
    </Alert>
  ) : null;
}
