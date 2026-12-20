// Pure mapper: repository plain object -> API response object.
// Internal fields (userId, companyKey, roleKey) are not exposed.

const iso = (d) => (d instanceof Date ? d.toISOString() : d ? new Date(d).toISOString() : null);
const idOrNull = (v) => (v ? String(v) : null);

export function toApplicationResponse(app) {
  return {
    id: app.id,
    companyName: app.companyName,
    role: app.role ?? null,
    employmentType: app.employmentType,
    location: app.location ?? null,
    packageLpa: app.packageLpa ?? null,
    appliedDate: iso(app.appliedDate),
    mode: app.mode,
    status: app.status,
    stageDetail: app.stageDetail ?? null,
    nextAt: iso(app.nextAt),
    nextAtHasTime: Boolean(app.nextAtHasTime),
    nextType: app.nextType ?? null,
    actionRequired: Boolean(app.actionRequired),
    actionNote: app.actionNote ?? null,
    jobLink: app.jobLink ?? null,
    notes: app.notes ?? null,
    rejectionRound: app.rejectionRound ?? null,
    rejectionReason: app.rejectionReason ?? null,
    source: app.source,
    lastEmailAt: iso(app.lastEmailAt),
    lastEmailSummary: app.lastEmailSummary ?? null,
    lastEmailEventId: idOrNull(app.lastEmailEventId),
    createdFromEmailEventId: idOrNull(app.createdFromEmailEventId),
    createdAt: iso(app.createdAt),
    updatedAt: iso(app.updatedAt),
  };
}