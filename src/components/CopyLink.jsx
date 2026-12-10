import { useState } from "react";
import { COPY_FAILED, copyText } from "../utils/clients";
import { CheckIcon, CopyIcon, ExternalIcon } from "./ui/Icons";
import { buttonClass } from "./ui/styles";

// A public link in a read-only box, with Copy and Open buttons. When the browser blocks the
// clipboard, it says so: the link is in the box to copy by hand.
export default function CopyLink({ url, label = "Link", openLabel = "Open client page" }) {
  // null, "copied", or "failed".
  const [copied, setCopied] = useState(null);
  const linkButton = buttonClass({ variant: "secondary", className: "w-full sm:w-auto" });

  async function copy() {
    const result = await copyText(globalThis.navigator?.clipboard, url);
    setCopied(result);
    if (result === "copied") setTimeout(() => setCopied(null), 2000);
  }

  return (
    <div className="space-y-3">
      <input
        readOnly
        value={url}
        aria-label={label}
        onFocus={(event) => event.target.select()}
        className="field font-mono md:text-xs"
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={copy} className={linkButton}>
          {copied === "copied" ? <CheckIcon className="h-4 w-4 text-success" /> : <CopyIcon />}
          {copied === "copied" ? "Copied" : "Copy link"}
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer" className={linkButton}>
          <ExternalIcon />
          {openLabel}
        </a>
      </div>
      {copied === "failed" && (
        <p role="alert" className="text-sm font-medium text-danger">
          {COPY_FAILED}
        </p>
      )}
    </div>
  );
}
