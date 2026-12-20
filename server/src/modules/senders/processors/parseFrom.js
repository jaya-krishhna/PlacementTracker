// Pure parser for an email From header. No I/O.
//   '"Stripe Recruiting" <jobs@mail.stripe.com>' -> { address: 'jobs@mail.stripe.com', domain: 'mail.stripe.com', name: 'Stripe Recruiting' }
//   'jobs@stripe.com'                              -> { address: 'jobs@stripe.com', domain: 'stripe.com', name: null }
// Returns null when no usable address is found.

const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)$/;

export function normaliseAddress(value) {
  const address = String(value ?? '').trim().toLowerCase();
  if (address.length > 254) return null;
  const m = ADDRESS.exec(address);
  return m ? { address, domain: m[1] } : null;
}

export function parseFrom(header) {
  const raw = String(header ?? '').trim();
  if (!raw) return null;

  // Prefer the address inside angle brackets: Name <addr>
  const angle = /<([^<>]+)>/.exec(raw);
  if (angle) {
    const parsed = normaliseAddress(angle[1]);
    if (!parsed) return null;
    let name = raw.slice(0, angle.index).trim().replace(/^"(.*)"$/, '$1').trim();
    name = name.replace(/\\(["\\])/g, '$1');
    return { ...parsed, name: name || null };
  }

  // Bare address, possibly followed by a comment: addr (Name)
  const first = raw.split(/[\s,;]+/)[0];
  const parsed = normaliseAddress(first);
  if (!parsed) return null;
  const comment = /\(([^)]*)\)/.exec(raw);
  return { ...parsed, name: comment ? comment[1].trim() || null : null };
}