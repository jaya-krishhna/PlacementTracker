// Pure normalisers for matching (plan section 9). No I/O.

const COMPANY_SUFFIXES = new Set([
  'inc',
  'llc',
  'ltd',
  'pvt',
  'private',
  'limited',
  'corp',
  'technologies',
  'the',
]);

// Words that describe type, level or season rather than the job itself.
const ROLE_NOISE_WORDS = new Set([
  'intern',
  'internship',
  'trainee',
  'fresher',
  'graduate',
  'summer',
  'winter',
  'spring',
  'fall',
  'req',
  'requisition',
]);

// Two-word noise phrases, removed as consecutive tokens.
const ROLE_NOISE_PAIRS = [
  ['new', 'grad'],
  ['entry', 'level'],
];

// Pure digit runs of 3+ (covers four-digit years and requisition numbers),
// and prefixed requisition IDs such as R123456, JR0042, REQ12345.
const REQUISITION_TOKEN = /^(?:\d{3,}|(?:req|jr|r|job|jid|id)\d{2,})$/;

function tokens(value, keepChars = '') {
  const allowed = new RegExp(`[^a-z0-9${keepChars}]+`, 'g');
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .replace(allowed, ' ')
    .split(' ')
    .filter(Boolean);
}

/**
 * "Stripe, Inc." -> "stripe"; "Tata Consultancy Services Pvt. Ltd." -> "tata consultancy services".
 * Returns null for empty input.
 */
export function companyKey(name) {
  const all = tokens(name);
  if (all.length === 0) return null;
  const kept = all.filter((t) => !COMPANY_SUFFIXES.has(t));
  // If only suffix words were given (e.g. "The Limited"), keep them rather than return nothing.
  return (kept.length > 0 ? kept : all).join(' ');
}

/**
 * "Software Engineer", "Software Engineer, Intern" and
 * "Summer 2027 Intern - Software Engineer" all -> "engineer software".
 * Keeps + and # so "C++" and "C#" survive. Returns null when nothing is left.
 */
export function roleKey(role) {
  let list = tokens(role, '+#').map((t) => t.replace(/^#+/, '')).filter(Boolean);

  for (const [a, b] of ROLE_NOISE_PAIRS) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] === a && list[i + 1] === b) {
        i++; // skip both words
        continue;
      }
      out.push(list[i]);
    }
    list = out;
  }

  const kept = list.filter((t) => !ROLE_NOISE_WORDS.has(t) && !REQUISITION_TOKEN.test(t));
  if (kept.length === 0) return null;
  return [...new Set(kept)].sort().join(' ');
}