// In-process, per-user locks (e.g. "sync:<userId>"), so one user's slow run
// never overlaps another run of the same job. Single-process only, which is
// what this app runs as. Use with try/finally.
const held = new Set();

/** Returns true if the lock was acquired, false if it is already held. */
export function tryAcquire(key) {
  if (held.has(key)) return false;
  held.add(key);
  return true;
}

export function release(key) {
  held.delete(key);
}

export function isHeld(key) {
  return held.has(key);
}