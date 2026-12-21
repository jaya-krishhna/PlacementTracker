import { useEffect, useState } from 'react';
import { api } from '../api.js';
import {
  ConfirmDialog, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Pager, STATUSES, StatusBadge,
  fmtDate, fmtDeadline, label, relativeDay, useAction, useAsync,
} from '../ui.jsx';

const SORTS = [
  ['-updatedAt', 'Recently updated'],
  ['-appliedDate', 'Applied: newest'],
  ['appliedDate', 'Applied: oldest'],
  ['nextAt', 'Deadline: soonest'],
  ['companyName', 'Company A–Z'],
];

export default function Applications() {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('-updatedAt');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // null | 'new' | application
  const [deleting, setDeleting] = useState(null);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const list = useAsync(() => api.listApplications({ q, status, sort, page, limit: 20 }), [q, status, sort, page]);
  const del = useAction(async () => {
    await api.deleteApplication(deleting.id);
    setDeleting(null);
    list.reload();
  });

  const data = list.data;
  const filtered = q || status;

  return (
    <>
      <PageHeader
        title="Applications"
        subtitle={data ? `${data.total} total` : ' '}
        actions={<button className="btn primary" onClick={() => setEditing('new')}>+ Add application</button>}
      />

      <div className="toolbar">
        <input
          className="search"
          placeholder="Search company or role…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)}>
          {SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>

      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.loading && !data && <Loading />}

      {data && data.items.length === 0 && (
        filtered
          ? <Empty title="No matches">Try another search or status.</Empty>
          : <Empty title="No applications yet">Add one, or connect Gmail to create them from your emails.</Empty>
      )}

      {data && data.items.length > 0 && (
        <div className={`card flush ${list.loading ? 'dim' : ''}`}>
          <table className="table">
            <thead>
              <tr>
                <th>Company</th>
                <th>Status</th>
                <th>Next</th>
                <th>Applied</th>
                <th>Latest email</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div className="strong">
                      {a.companyName}
                      {a.source === 'email' && <span className="badge tag">From email</span>}
                    </div>
                    <div className="muted small">
                      {a.role ?? 'Role not specified'}
                      {a.employmentType !== 'unknown' && ` · ${label(a.employmentType)}`}
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={a.status} />
                    {a.stageDetail && <div className="muted small">{a.stageDetail}</div>}
                    {a.actionRequired && <div className="small warn-text">● {a.actionNote || 'Action required'}</div>}
                  </td>
                  <td className="nowrap">
                    {a.nextAt ? (
                      <>
                        <div>{fmtDeadline(a.nextAt, a.nextAtHasTime)}</div>
                        <div className="muted small">{relativeDay(a.nextAt)}{a.nextType ? ` · ${a.nextType}` : ''}</div>
                      </>
                    ) : <span className="muted">—</span>}
                  </td>
                  <td className="nowrap">{fmtDate(a.appliedDate)}</td>
                  <td className="summary" title={a.lastEmailSummary ?? ''}>
                    {a.lastEmailSummary ? <span className="clamp">{a.lastEmailSummary}</span> : <span className="muted">—</span>}
                  </td>
                  <td className="actions">
                    <button className="btn ghost sm" onClick={() => setEditing(a)}>Edit</button>
                    <button className="btn ghost sm danger-text" onClick={() => setDeleting(a)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager page={data.page} totalPages={data.totalPages} onPage={setPage} />
        </div>
      )}

      {editing && (
        <ApplicationForm
          application={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); list.reload(); }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete application?"
          message={`${deleting.companyName}${deleting.role ? ` — ${deleting.role}` : ''} will be removed. Linked emails are kept.`}
          confirmLabel="Delete"
          danger
          busy={del.busy}
          onConfirm={del.run}
          onCancel={() => setDeleting(null)}
        >
          <ErrorBox error={del.error} />
        </ConfirmDialog>
      )}
    </>
  );
}

// ---------- add / edit form ----------

const pad = (n) => String(n).padStart(2, '0');
const localDate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const localTime = (iso) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const today = () => localDate(new Date().toISOString());

function toForm(a) {
  return {
    companyName: a?.companyName ?? '',
    role: a?.role ?? '',
    status: a?.status ?? 'APPLIED',
    appliedDate: a?.appliedDate ? localDate(a.appliedDate) : today(),
    employmentType: a?.employmentType ?? 'unknown',
    mode: a?.mode ?? 'Unknown',
    location: a?.location ?? '',
    stageDetail: a?.stageDetail ?? '',
    nextDate: a?.nextAt ? localDate(a.nextAt) : '',
    nextTime: a?.nextAt && a.nextAtHasTime ? localTime(a.nextAt) : '',
    nextType: a?.nextType ?? '',
    actionRequired: Boolean(a?.actionRequired),
    actionNote: a?.actionNote ?? '',
    packageLpa: a?.packageLpa ?? '',
    jobLink: a?.jobLink ?? '',
    rejectionReason: a?.rejectionReason ?? '',
    notes: a?.notes ?? '',
  };
}

/** Form values -> API body. Empty text becomes null; a date with a time is sent with its offset. */
function toBody(f) {
  const text = (v) => (String(v).trim() ? String(v).trim() : null);
  let nextAt = null;
  if (f.nextDate) nextAt = f.nextTime ? new Date(`${f.nextDate}T${f.nextTime}`).toISOString() : f.nextDate;
  return {
    companyName: f.companyName.trim(),
    role: text(f.role),
    status: f.status,
    appliedDate: f.appliedDate,
    employmentType: f.employmentType,
    mode: f.mode,
    location: text(f.location),
    stageDetail: text(f.stageDetail),
    nextAt,
    nextType: text(f.nextType),
    actionRequired: f.actionRequired,
    actionNote: text(f.actionNote),
    packageLpa: f.packageLpa === '' ? null : Number(f.packageLpa),
    jobLink: text(f.jobLink),
    rejectionReason: text(f.rejectionReason),
    notes: text(f.notes),
  };
}

function ApplicationForm({ application, onClose, onSaved }) {
  const isEdit = Boolean(application);
  const [form, setForm] = useState(() => toForm(application));
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = useAction(async () => {
    const body = toBody(form);
    if (isEdit) {
      // Send only what changed, so untouched fields (e.g. an email's exact date) stay as they are.
      const before = toBody(toForm(application));
      const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k])));
      if (Object.keys(changed).length) await api.updateApplication(application.id, changed);
    } else {
      if (body.employmentType === 'unknown') delete body.employmentType; // let the API infer it from the role
      await api.createApplication(body);
    }
    onSaved();
  });
  const fe = save.error?.fields ?? {};
  const closed = ['ACCEPTED', 'REJECTED', 'WITHDRAWN'].includes(form.status);

  return (
    <Modal
      title={isEdit ? `Edit ${application.companyName}` : 'Add application'}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={onClose} disabled={save.busy}>Cancel</button>
          <button className="btn primary" onClick={save.run} disabled={save.busy || !form.companyName.trim()}>
            {save.busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      {save.error && Object.keys(fe).length === 0 && <ErrorBox error={save.error} />}
      <form className="grid" onSubmit={(e) => { e.preventDefault(); save.run(); }}>
        <Field label="Company *" error={fe.companyName}>
          <input value={form.companyName} onChange={set('companyName')} autoFocus />
        </Field>
        <Field label="Role" error={fe.role}><input value={form.role} onChange={set('role')} /></Field>

        <Field label="Status *" error={fe.status}>
          <select value={form.status} onChange={set('status')}>
            {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </Field>
        <Field label="Applied on *" error={fe.appliedDate}>
          <input type="date" value={form.appliedDate} onChange={set('appliedDate')} />
        </Field>

        <Field label="Type" error={fe.employmentType}>
          <select value={form.employmentType} onChange={set('employmentType')}>
            <option value="unknown">Not specified</option>
            <option value="internship">Internship</option>
            <option value="full_time">Full time</option>
          </select>
        </Field>
        <Field label="Mode" error={fe.mode}>
          <select value={form.mode} onChange={set('mode')}>
            {['Unknown', 'OnCampus', 'OffCampus', 'Referral', 'JobPortal'].map((m) => (
              <option key={m} value={m}>{m === 'Unknown' ? 'Not specified' : m.replace(/([a-z])([A-Z])/g, '$1 $2')}</option>
            ))}
          </select>
        </Field>

        <Field label="Location" error={fe.location}><input value={form.location} onChange={set('location')} /></Field>
        <Field label="Stage detail" error={fe.stageDetail}>
          <input value={form.stageDetail} onChange={set('stageDetail')} placeholder="e.g. Round 2 - Technical" />
        </Field>

        {!closed && (
          <>
            <Field label="Next deadline / event" error={fe.nextAt} hint="Leave the time empty for a whole-day deadline">
              <div className="row gap">
                <input type="date" value={form.nextDate} onChange={set('nextDate')} />
                <input type="time" value={form.nextTime} onChange={set('nextTime')} disabled={!form.nextDate} />
              </div>
            </Field>
            <Field label="What is it?" error={fe.nextType}>
              <input value={form.nextType} onChange={set('nextType')} placeholder="interview, assessment deadline…" />
            </Field>
            <label className="check full">
              <input type="checkbox" checked={form.actionRequired} onChange={set('actionRequired')} /> I need to do something
            </label>
            {form.actionRequired && (
              <Field label="What to do" error={fe.actionNote} full>
                <input value={form.actionNote} onChange={set('actionNote')} placeholder="Book a slot, finish the test…" />
              </Field>
            )}
          </>
        )}
        {closed && <p className="muted small full">Closed applications have no deadline or pending action.</p>}

        {form.status === 'REJECTED' && (
          <Field label="Rejection reason" error={fe.rejectionReason} full>
            <input value={form.rejectionReason} onChange={set('rejectionReason')} />
          </Field>
        )}

        <Field label="Package (LPA)" error={fe.packageLpa}>
          <input type="number" min="0" step="0.1" value={form.packageLpa} onChange={set('packageLpa')} />
        </Field>
        <Field label="Job link" error={fe.jobLink}>
          <input type="url" value={form.jobLink} onChange={set('jobLink')} placeholder="https://…" />
        </Field>
        <Field label="Notes" error={fe.notes} full>
          <textarea rows={3} value={form.notes} onChange={set('notes')} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}