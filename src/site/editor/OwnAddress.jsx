import { useState } from "react";
import { api } from "../../api";
import { Input } from "../../components/Field";
import { Button } from "../../components/ui/Button";
import { proofLabel } from "../siteHistory";

// One DNS record for the owner to add: what kind, under what name, with what value.
function DnsRecord({ kind, name, value }) {
  return (
    <span className="mt-1 block rounded-lg bg-surface-2 px-2.5 py-2 text-xs text-fg">
      <span className="block">Type: <strong>{kind}</strong></span>
      <span className="block [overflow-wrap:anywhere]">Name: <code>{name}</code></span>
      <span className="block [overflow-wrap:anywhere]">Value: <code>{value}</code></span>
    </span>
  );
}

function Mark({ done }) {
  if (done === true) return <span className="font-medium text-success">Found.</span>;
  if (done === false) return <span>Not found yet.</span>;
  return null;
}

// The site's own web address: asking for one, and what is left to do before it works.
export default function OwnAddress({ site, domain, onDomain, error }) {
  const [found, setFound] = useState(null);
  const [checking, setChecking] = useState(false);
  const asked = site.domain.name;
  const proof = site.domain.proof;

  async function check() {
    setChecking(true);
    try {
      const answer = await api("/api/site/domain/check");
      setFound({ points: answer.points_here, proved: answer.proved });
    } catch {
      setFound({ points: null, proved: null, failed: true });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <Input
        label="Your own web address (optional)"
        value={domain}
        onChange={(event) => onDomain(event.target.value)}
        maxLength={253}
        placeholder="www.yourbusiness.com"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        hint="An address you already own, from a company such as GoDaddy or Namecheap. Leave it empty to keep the address above."
        error={error}
      />
      {asked && proof && domain.trim().toLowerCase() === asked && (
        site.domain.connected ? (
          <p className="text-sm text-success">Connected. Your site is at {asked}, and the address above still works too.</p>
        ) : (
          <div className="space-y-2 text-sm text-muted">
            <p className="font-medium text-fg">Three steps are left before {asked} shows your site.</p>
            <p>Sign in to the company you got the address from, find its DNS records, and add these two:</p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                One that points the address at your site. <Mark done={found?.points} />
                <DnsRecord kind="CNAME" name={asked} value={site.domain.target} />
              </li>
              <li>
                One that shows the address is yours. <Mark done={found?.proved} />
                <DnsRecord kind="TXT" name={proof.name} value={proof.value} />
              </li>
              <li>We connect it on our side, usually within a business day. Until then your site stays at the address above.</li>
            </ol>
            <p className="text-xs">
              Many companies add your domain to the name themselves. There, type only the part in front of it: for www.acme.com that is{" "}
              <code>www</code> and <code>{proofLabel(proof.name, asked)}.www</code>.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={check} disabled={checking}>{checking ? "Checking…" : "Check my records"}</Button>
              {found?.failed && <span>They could not be checked just now. Try again in a minute.</span>}
              {found?.points && found?.proved && <span className="text-success">Both are in place. We will connect it shortly.</span>}
              {found && !found.failed && !(found.points && found.proved) && <span>A new record can take a few hours to show.</span>}
            </div>
          </div>
        )
      )}
    </div>
  );
}
