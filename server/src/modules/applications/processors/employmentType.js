// Pure employment-type helpers. No I/O.

/**
 * Best-effort guess from role text. Only explicit words count:
 * "intern"/"internship" -> internship; "full time"/"full-time"/"fulltime" -> full_time.
 * "Trainee" is NOT treated as internship (e.g. "Graduate Engineer Trainee" is full-time).
 */
export function inferEmploymentType(text) {
  const t = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!t) return 'unknown';
  const words = t.split(' ');
  if (words.includes('intern') || words.includes('internship')) return 'internship';
  if (/\bfull time\b/.test(t) || words.includes('fulltime')) return 'full_time';
  return 'unknown';
}

/** True only when both are known and differ. "unknown" never conflicts. */
export function employmentTypesConflict(a, b) {
  const known = (v) => v === 'internship' || v === 'full_time';
  return known(a) && known(b) && a !== b;
}