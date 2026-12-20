// Pure date helpers. Inputs are either a date-only string ("2026-03-14"),
// stored as midnight in the given IANA time zone, or an ISO 8601 date-time
// WITH an offset ("2026-03-14T15:00:00+05:30" or "...Z"). Output is UTC Date.

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function partsInZone(date, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

/** Offset (ms) of the zone at a given instant: local wall time minus UTC. */
function zoneOffsetMs(instant, timeZone) {
  const p = partsInZone(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Midnight of a calendar date in `timeZone`, as a UTC Date. Handles DST. */
export function zonedMidnightToUtc(year, month, day, timeZone) {
  const wall = Date.UTC(year, month - 1, day, 0, 0, 0);
  let guess = wall - zoneOffsetMs(new Date(wall), timeZone);
  // Re-check once: the offset can differ at the corrected instant around DST changes.
  const second = wall - zoneOffsetMs(new Date(guess), timeZone);
  if (second !== guess) guess = second;
  return new Date(guess);
}

export function isRealCalendarDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * Converts an API date input to { date: Date (UTC), hasTime: boolean }.
 * Returns null for null/undefined. Throws RangeError for impossible dates.
 */
export function parseDateInput(input, timeZone) {
  if (input === null || input === undefined) return null;
  const m = DATE_ONLY.exec(input);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isRealCalendarDate(y, mo, d)) throw new RangeError(`Invalid calendar date: ${input}`);
    return { date: zonedMidnightToUtc(y, mo, d, timeZone), hasTime: false };
  }
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Invalid date-time: ${input}`);
  return { date, hasTime: true };
}

/** Start of "today" in `timeZone` for a given instant, as a UTC Date. */
export function startOfDayInZone(now, timeZone) {
  const p = partsInZone(now, timeZone);
  return zonedMidnightToUtc(p.year, p.month, p.day, timeZone);
}