// Pure status rules. No I/O.
import { TERMINAL_STATUSES } from '../../../common/enums.js';

export function isTerminal(status) {
  return TERMINAL_STATUSES.includes(status);
}

/**
 * When an application is in a terminal status, it has no upcoming deadline
 * and no pending action. Returns the fields to force, or {} if not terminal.
 */
export function terminalOverrides(status) {
  if (!isTerminal(status)) return {};
  return {
    nextAt: null,
    nextAtHasTime: false,
    nextType: null,
    actionRequired: false,
    actionNote: null,
  };
}