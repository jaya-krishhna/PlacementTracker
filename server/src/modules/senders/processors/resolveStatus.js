// Pure sender-rule precedence. No I/O.
//
// Rules: an ADDRESS rule beats a DOMAIN rule; at the same level, EXCLUDED
// beats APPROVED; a domain rule also covers subdomains (stripe.com covers
// mail.stripe.com). A `pending` rule is "no decision yet", so it never
// overrides a decision made at another level.

/** True if `domain` equals `ruleDomain` or is a subdomain of it. */
export function domainCovers(ruleDomain, domain) {
  if (!ruleDomain || !domain) return false;
  return domain === ruleDomain || domain.endsWith(`.${ruleDomain}`);
}

function decide(statuses) {
  if (statuses.includes('excluded')) return 'excluded';
  if (statuses.includes('approved')) return 'approved';
  return null;
}

/**
 * @param {Array<{kind:'address'|'domain', value:string, status:'pending'|'approved'|'excluded'}>} rules
 * @param {{address:string, domain:string}} sender
 * @returns {'approved'|'excluded'|'pending'}
 */
export function resolveSenderStatus(rules, { address, domain }) {
  const addressDecision = decide(
    rules.filter((r) => r.kind === 'address' && r.value === address).map((r) => r.status),
  );
  if (addressDecision) return addressDecision;

  const domainDecision = decide(
    rules.filter((r) => r.kind === 'domain' && domainCovers(r.value, domain)).map((r) => r.status),
  );
  return domainDecision ?? 'pending';
}

/** Email status for a newly seen email given its sender's resolved status. */
export function emailStatusFor(senderStatus) {
  if (senderStatus === 'approved') return 'queued';
  if (senderStatus === 'excluded') return 'ignored';
  return 'pending_sender';
}