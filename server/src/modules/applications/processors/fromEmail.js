// Pure mappers: validated AI result -> application fields. No I/O.
// Manual-only fields (notes, packageLpa, jobLink, mode) are never written here.
import { companyKey, roleKey } from './normalise.js';
import { emailRoleKey } from './matcher.js';
import { terminalOverrides } from './statusRules.js';

const clip = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const toDate = (iso) => (iso ? new Date(iso) : null);

/** Fields to fill only where the application has nothing yet. */
export function fillEmptyFields(app, x) {
  const set = {};
  if (!app.role && clip(x.role, 160)) {
    set.role = clip(x.role, 160);
    set.roleKey = emailRoleKey(x);
  }
  if (!app.location && clip(x.location, 160)) set.location = clip(x.location, 160);
  if ((!app.employmentType || app.employmentType === 'unknown') && x.employmentType && x.employmentType !== 'unknown') {
    set.employmentType = x.employmentType;
  }
  return set;
}

/**
 * New application from an email. `overrides` (from the review panel) may
 * supply companyName, role and status when the AI left them empty.
 */
export function buildCreateData(email, x, overrides = {}) {
  const companyName = clip(overrides.companyName, 160) ?? clip(x.company, 160);
  const role = overrides.role !== undefined ? clip(overrides.role, 160) : clip(x.role, 160);
  const status = overrides.status ?? x.suggestedStatus;
  const nextAt = toDate(x.nextAt);

  return {
    companyName,
    companyKey: companyKey(companyName),
    role,
    roleKey: overrides.role !== undefined ? roleKey(role) : emailRoleKey(x),
    employmentType: x.employmentType ?? 'unknown',
    location: clip(x.location, 160),
    appliedDate: new Date(email.receivedAt),
    mode: 'Unknown',
    status,
    stageDetail: clip(x.stageDetail, 200),
    nextAt,
    nextAtHasTime: nextAt ? Boolean(x.nextAtHasTime) : false,
    nextType: nextAt ? clip(x.nextType, 64) : null,
    actionRequired: Boolean(x.actionRequired),
    actionNote: clip(x.actionNote, 500),
    rejectionReason: status === 'REJECTED' ? clip(x.rejectionReason, 500) : null,
    source: 'email',
    lastEmailAt: new Date(email.receivedAt),
    lastEmailSummary: clip(x.summary, 300),
    lastEmailEventId: email.id,
    createdFromEmailEventId: email.id,
    ...terminalOverrides(status),
  };
}

/** $set for updating an application from a newer email. */
export function buildUpdateSet(app, email, x) {
  const status = x.suggestedStatus ?? app.status;
  const statusChanged = status !== app.status;
  const set = {
    status,
    actionRequired: Boolean(x.actionRequired),
    actionNote: clip(x.actionNote, 500),
    lastEmailAt: new Date(email.receivedAt),
    lastEmailSummary: clip(x.summary, 300),
    lastEmailEventId: email.id,
  };

  // A new date replaces the old one; a new status without a date clears it.
  if (x.nextAt) {
    set.nextAt = toDate(x.nextAt);
    set.nextAtHasTime = Boolean(x.nextAtHasTime);
    set.nextType = clip(x.nextType, 64);
  } else if (statusChanged) {
    set.nextAt = null;
    set.nextAtHasTime = false;
    set.nextType = null;
  }

  if (clip(x.stageDetail, 200)) set.stageDetail = clip(x.stageDetail, 200);
  else if (statusChanged) set.stageDetail = null;

  if (status === 'REJECTED' && clip(x.rejectionReason, 500)) set.rejectionReason = clip(x.rejectionReason, 500);

  Object.assign(set, fillEmptyFields(app, x));
  Object.assign(set, terminalOverrides(status)); // closed: no dates, no pending action
  return set;
}