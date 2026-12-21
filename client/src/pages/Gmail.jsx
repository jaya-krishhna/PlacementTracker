// Gmail page, laid out as a checklist: connect -> label -> senders -> run the
// pipeline -> review emails. Everything for this page lives in this file.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, errorMessage } from '../api.js';
import {
  ConfirmDialog, Empty, ErrorBox, Field, Loading, Modal, Notice, PageHeader, Pager, STATUSES, StatusBadge,
  fmtDate, fmtDateTime, label, useAction, useAsync,
} from '../ui.jsx';

const CALLBACK_REASONS = {
  access_denied: 'You cancelled on the Google screen.',
  invalid_state: 'The connect link expired or was opened in another browser. Please try again.',
  missing_scope: 'Read access to Gmail was not granted. Please allow it on the Google screen.',
  no_refresh_token: 'Google did not return a long-term token. Remove the app at myaccount.google.com → Security → Third-party access, then connect again.',
  exchange_failed: 'Google rejected the sign-in. Please try again.',
};

export default function Gmail() {
  const status = useAsync(() => api.gmailStatus());
  const [params, setParams] = useSearchParams();
  const [banner, setBanner] = useState(null);

  // After Google redirects back here: show the result, then clean the URL.
  useEffect(() => {
    const result = params.get('gmail');
    if (!result) return;
    setBanner(
      result === 'connected'
        ? { kind: 'success', text: 'Gmail connected. Now choose your label.' }
        : { kind: 'error', text: CALLBACK_REASONS[params.get('reason')] ?? 'Connecting Gmail failed. Please try again.' },
    );
    setParams({}, { replace: true });
    status.reload();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const s = status.data;
  const connected = s?.connected && s.status === 'active';
  const ready = connected && Boolean(s.labelId);

  return (
    <>
      <PageHeader title="Gmail" subtitle="Read one label, approve who to trust, and let the app keep applications up to date." />
      {banner && <Notice kind={banner.kind} onClose={() => setBanner(null)}>{banner.text}</Notice>}
      <ErrorBox error={status.error} onRetry={status.reload} />
      {status.loading && !s && <Loading />}

      {s && (
        <div className="steps">
          <ConnectStep s={s} onChange={status.reload} />
          <LabelStep s={s} enabled={connected} onChange={status.reload} />
          <SendersStep enabled={ready} />
          <PipelineStep enabled={ready} lastSyncedAt={s.lastSyncedAt} onDone={status.reload} />
          <EmailsStep enabled={ready} />
        </div>
      )}
    </>
  );
}

function Step({ n, title, done, disabled, children, aside }) {
  return (
    <section className={`card step ${disabled ? 'disabled' : ''}`}>
      <div className="card-head">
        <h2><span className={`num ${done ? 'done' : ''}`}>{done ? '✓' : n}</span>{title}</h2>
        {aside}
      </div>
      {disabled ? <p className="muted small">Finish the step above first.</p> : children}
    </section>
  );
}

// ---------- 1. connect ----------
function ConnectStep({ s, onChange }) {
  const [confirm, setConfirm] = useState(false);
  const [deleteData, setDeleteData] = useState(false);
  const connect = useAction(async () => {
    const { url } = await api.gmailConnectUrl();
    window.location.href = url; // same browser: the nonce cookie set by this call travels to the callback
  });
  const disconnect = useAction(async () => {
    await api.disconnect(deleteData);
    setConfirm(false);
    onChange();
  });

  const needsReconnect = s.connected && s.status === 'needs_reconnect';
  return (
    <Step n={1} title="Connect Gmail" done={s.connected && !needsReconnect}>
      {!s.connected && (
        <div className="row between wrap gap">
          <p className="muted">Read-only access. The app never sends, deletes or changes your email.</p>
          <button className="btn primary" onClick={connect.run} disabled={connect.busy}>
            {connect.busy ? 'Opening Google…' : 'Connect Gmail'}
          </button>
        </div>
      )}
      {needsReconnect && (
        <div className="alert warn">
          <span>Access to <strong>{s.googleEmail}</strong> expired or was revoked.</span>
          <button className="btn primary sm" onClick={connect.run} disabled={connect.busy}>Reconnect</button>
        </div>
      )}
      {s.connected && !needsReconnect && (
        <div className="row between wrap gap">
          <span>Connected as <strong>{s.googleEmail}</strong></span>
          <button className="btn ghost sm danger-text" onClick={() => setConfirm(true)}>Disconnect</button>
        </div>
      )}
      <p className="hint">Google may warn that the app is unverified while it is in testing: choose Advanced → Continue.</p>
      <ErrorBox error={connect.error} />

      {confirm && (
        <ConfirmDialog
          title="Disconnect Gmail?"
          message="Access is revoked at Google. Your applications are always kept."
          confirmLabel="Disconnect"
          danger
          busy={disconnect.busy}
          onConfirm={disconnect.run}
          onCancel={() => setConfirm(false)}
        >
          <label className="check">
            <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} />
            Also delete stored email records and sender rules
          </label>
          <ErrorBox error={disconnect.error} />
        </ConfirmDialog>
      )}
    </Step>
  );
}

// ---------- 2. label ----------
function LabelStep({ s, enabled, onChange }) {
  const labels = useAsync(() => (enabled ? api.gmailLabels() : Promise.resolve(null)), [enabled]);
  const [choice, setChoice] = useState(s.labelId ?? '');
  useEffect(() => setChoice(s.labelId ?? ''), [s.labelId]);
  const save = useAction(async () => {
    await api.selectLabel(choice);
    onChange();
  });

  return (
    <Step n={2} title="Choose your label" done={Boolean(s.labelId)} disabled={!enabled}>
      <div className="row gap wrap">
        <select value={choice} onChange={(e) => setChoice(e.target.value)} disabled={labels.loading}>
          <option value="">{labels.loading ? 'Loading labels…' : 'Select a label…'}</option>
          {labels.data?.labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <button className="btn primary" onClick={save.run} disabled={!choice || choice === s.labelId || save.busy}>
          {save.busy ? 'Saving…' : 'Use this label'}
        </button>
        {s.labelName && <span className="muted small">Current: <strong>{s.labelName}</strong></span>}
      </div>
      {labels.data && labels.data.labels.length === 0 && (
        <p className="muted small">You have no labels yet. Create one in Gmail (see below), then refresh this page.</p>
      )}
      <ErrorBox error={labels.error || save.error} />

      <details className="howto">
        <summary>How to send recruiter emails into a label</summary>
        <ol>
          <li>In Gmail, search for a recruiter’s domain, e.g. <code>from:(@greenhouse.io OR @stripe.com)</code>.</li>
          <li>Open the search options (the sliders icon) and click <strong>Create filter</strong>.</li>
          <li>Tick <strong>Apply the label</strong> and pick or create one, e.g. “Placements”.</li>
          <li>Tick <strong>Also apply filter to matching conversations</strong> so past emails are included.</li>
          <li>Click <strong>Create filter</strong>. Add more domains to the filter whenever you apply somewhere new.</li>
        </ol>
        <p className="muted small">The app only ever reads this one label. It never creates labels or filters.</p>
      </details>
    </Step>
  );
}

// ---------- 3. senders ----------
function SendersStep({ enabled }) {
  const [tab, setTab] = useState('pending');
  const [page, setPage] = useState(1);
  const [moved, setMoved] = useState(null);
  const list = useAsync(
    () => (enabled ? api.senders({ status: tab, page, limit: 20 }) : Promise.resolve(null)),
    [enabled, tab, page],
  );
  const change = useAction(async (id, status) => {
    const res = await api.setSenderStatus(id, status);
    setMoved(res.emailsMoved);
    list.reload();
  });

  return (
    <Step n={3} title="Approve senders" disabled={!enabled}>
      <p className="muted small">
        Only emails from approved senders are read by the AI. A domain covers its subdomains; an address rule overrides its domain.
      </p>
      <div className="tabs">
        {['pending', 'approved', 'excluded'].map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); setPage(1); setMoved(null); }}>
            {label(t)}
          </button>
        ))}
      </div>
      {moved && (moved.queued > 0 || moved.ignored > 0) && (
        <Notice kind="success" onClose={() => setMoved(null)}>
          {moved.queued > 0 && `${moved.queued} email(s) queued for processing. `}
          {moved.ignored > 0 && `${moved.ignored} email(s) ignored.`}
        </Notice>
      )}
      <ErrorBox error={list.error || change.error} />
      {list.loading && !list.data && <Loading />}
      {list.data && list.data.items.length === 0 && (
        <Empty title={`No ${tab} senders`}>{tab === 'pending' ? 'Run a sync to detect senders under your label.' : null}</Empty>
      )}
      {list.data && list.data.items.length > 0 && (
        <table className="table compact">
          <thead><tr><th>Sender</th><th>Type</th><th>Emails</th><th /></tr></thead>
          <tbody>
            {list.data.items.map((r) => (
              <tr key={r.id}>
                <td className="strong">{r.value}{r.source === 'manual' && <span className="badge tag">Manual</span>}</td>
                <td className="muted">{r.kind === 'domain' ? 'Domain' : 'Address'}</td>
                <td>{r.messageCount}</td>
                <td className="actions">
                  {r.status !== 'approved' && (
                    <button className="btn sm primary-soft" disabled={change.busy} onClick={() => change.run(r.id, 'approved')}>Approve</button>
                  )}
                  {r.status !== 'excluded' && (
                    <button className="btn sm ghost" disabled={change.busy} onClick={() => change.run(r.id, 'excluded')}>Exclude</button>
                  )}
                  {r.status !== 'pending' && (
                    <button className="btn sm ghost" disabled={change.busy} onClick={() => change.run(r.id, 'pending')}>Reset</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.data && <Pager page={list.data.page} totalPages={list.data.totalPages} onPage={setPage} />}
      <AddSender onAdded={(res) => { setMoved(res.emailsMoved); list.reload(); }} />
    </Step>
  );
}

function AddSender({ onAdded }) {
  const [form, setForm] = useState({ kind: 'domain', value: '', status: 'approved' });
  const add = useAction(async () => {
    const res = await api.addSender(form);
    setForm({ ...form, value: '' });
    onAdded(res);
  });
  return (
    <form className="row gap wrap add-sender" onSubmit={(e) => { e.preventDefault(); add.run(); }}>
      <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
        <option value="domain">Domain</option>
        <option value="address">Address</option>
      </select>
      <input
        placeholder={form.kind === 'domain' ? 'stripe.com' : 'jobs@stripe.com'}
        value={form.value}
        onChange={(e) => setForm({ ...form, value: e.target.value })}
      />
      <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
        <option value="approved">Approve</option>
        <option value="excluded">Exclude</option>
      </select>
      <button className="btn ghost" disabled={!form.value.trim() || add.busy}>{add.busy ? 'Adding…' : 'Add sender'}</button>
      {add.error && <span className="field-error">{add.error.fields.value ?? errorMessage(add.error)}</span>}
    </form>
  );
}

// ---------- 4. pipeline ----------
function PipelineStep({ enabled, lastSyncedAt, onDone }) {
  const [result, setResult] = useState(null);
  const show = (name, text, res) => {
    setResult({ name, text, res });
    onDone();
  };

  const sync = useAction(async () => {
    const r = await api.sync();
    show('Sync', `${r.inserted} new email(s) stored, ${r.alreadyKnown} already known. ${r.byStatus.queued} queued, ${r.byStatus.pending_sender} waiting for sender approval.`, r);
  });
  const process = useAction(async () => {
    const r = await api.process();
    show('Process', `${r.processed} processed: ${r.extracted} extracted, ${r.ignored} not job related, ${r.failed} failed. ${r.remainingQueued} still queued.`, r);
  });
  const apply = useAction(async () => {
    const r = await api.apply();
    show('Apply', `${r.created} application(s) created, ${r.updated} updated${r.filledOnly ? `, ${r.filledOnly} older email(s) only filled gaps` : ''}. ${r.needsReview} need review.`, r);
  });

  const anyBusy = sync.busy || process.busy || apply.busy;
  const error = sync.error || process.error || apply.error;
  const stopped = result?.res?.stoppedReason;

  return (
    <Step
      n={4}
      title="Sync, process, apply"
      disabled={!enabled}
      aside={<span className="muted small">Last sync: {lastSyncedAt ? fmtDateTime(lastSyncedAt) : 'never'}</span>}
    >
      <p className="muted small">Runs automatically every 10 minutes. Use the buttons to run a step now.</p>
      <div className="pipeline">
        <button className="btn primary" onClick={sync.run} disabled={anyBusy}>{sync.busy ? 'Syncing…' : '1 · Sync'}</button>
        <span className="arrow">→</span>
        <button className="btn primary" onClick={process.run} disabled={anyBusy}>{process.busy ? 'Processing…' : '2 · Process'}</button>
        <span className="arrow">→</span>
        <button className="btn primary" onClick={apply.run} disabled={anyBusy}>{apply.busy ? 'Applying…' : '3 · Apply'}</button>
      </div>
      {result && <Notice kind="info" onClose={() => setResult(null)}><strong>{result.name}:</strong> {result.text}</Notice>}
      {stopped === 'ai_rate_limited' && (
        <Notice kind="warn">The AI provider is rate limited. Remaining emails stay queued and will be processed on the next run.</Notice>
      )}
      {stopped === 'ai_config_error' && (
        <Notice kind="error">The AI rejected the API key or model name. Check AI_PRIMARY_API_KEY / AI_PRIMARY_MODEL in the server’s .env. Emails stay queued.</Notice>
      )}
      {(stopped === 'gmail_rate_limited' || stopped === 'gmail_unavailable') && (
        <Notice kind="warn">Gmail is busy right now. Remaining emails stay queued.</Notice>
      )}
      <ErrorBox error={error} />
      <p className="hint">Email text from approved senders is sent to Google’s Gemini API for extraction. It is never stored.</p>
    </Step>
  );
}

// ---------- 5. emails + review ----------
const EMAIL_STATUSES = ['pending_sender', 'queued', 'processing', 'extracted', 'applied', 'needs_review', 'ignored', 'failed'];
const REVIEW_TEXT = {
  missing_status_or_company: 'The AI could not tell the company or the status.',
  multiple_role_matches: 'More than one application matches this company and role.',
  multiple_open_applications: 'The email names no role and there are several open applications at this company.',
  only_closed_applications: 'The email names no role and every application at this company is closed.',
  employment_type_conflict: 'Internship vs full-time does not match the existing application.',
  terminal_application: 'The matching application is already closed.',
};
const canReprocess = (e) => ['extracted', 'failed', 'needs_review'].includes(e.status) || (e.status === 'ignored' && e.ai);

function EmailsStep({ enabled }) {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [reviewing, setReviewing] = useState(null);
  const list = useAsync(
    () => (enabled ? api.emails({ status, page, limit: 20 }) : Promise.resolve(null)),
    [enabled, status, page],
  );
  const reprocess = useAction(async (id) => {
    await api.reprocess(id);
    list.reload();
  });

  return (
    <Step
      n={5}
      title="Emails"
      disabled={!enabled}
      aside={
        <div className="row gap">
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {EMAIL_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          <button className="btn ghost sm" onClick={list.reload} disabled={list.loading}>Refresh</button>
        </div>
      }
    >
      <ErrorBox error={list.error || reprocess.error} />
      {list.loading && !list.data && <Loading />}
      {list.data && list.data.items.length === 0 && <Empty title="No emails here">Sync to load emails from your label.</Empty>}
      {list.data && list.data.items.length > 0 && (
        <div className={`scroll-x ${list.loading ? 'dim' : ''}`}>
          <table className="table">
            <thead>
              <tr><th>Received</th><th>Email</th><th>Status</th><th>AI result</th><th /></tr>
            </thead>
            <tbody>
              {list.data.items.map((e) => (
                <tr key={e.id} className={e.status === 'needs_review' ? 'highlight' : ''}>
                  <td className="nowrap small">{fmtDate(e.receivedAt)}</td>
                  <td>
                    <div className="strong clamp">{e.subject || '(no subject)'}</div>
                    <div className="muted small">{e.fromAddress ?? 'unknown sender'}</div>
                  </td>
                  <td>
                    <StatusBadge status={e.status} />
                    {e.status === 'failed' && e.error && <div className="small danger-text" title={e.error}>{e.retryCount}/3 · {e.error.slice(0, 60)}</div>}
                  </td>
                  <td className="summary">
                    {e.ai && !e.ai.isJobRelated ? (
                      <>
                        <div className="muted small strong">Not job related</div>
                        <div className="small clamp muted" title={e.ai.summary}>{e.ai.summary}</div>
                      </>
                    ) : e.ai ? (
                      <>
                        <div className="row gap wrap">
                          <StatusBadge status={e.ai.suggestedStatus} />
                          {e.ai.company && <span className="small strong">{e.ai.company}</span>}
                          {e.ai.stageDetail && <span className="small muted">· {e.ai.stageDetail}</span>}
                        </div>
                        <div className="small clamp" title={e.ai.summary}>{e.ai.summary}</div>
                      </>
                    ) : <span className="muted small">—</span>}
                  </td>
                  <td className="actions">
                    {e.status === 'needs_review' && (
                      <button className="btn sm primary" onClick={() => setReviewing(e)}>Review</button>
                    )}
                    {canReprocess(e) && (
                      <button className="btn sm ghost" disabled={reprocess.busy} onClick={() => reprocess.run(e.id)}>Reprocess</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && <Pager page={list.data.page} totalPages={list.data.totalPages} onPage={setPage} />}
      {reviewing && (
        <ReviewPanel email={reviewing} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); list.reload(); }} />
      )}
    </Step>
  );
}

function ReviewPanel({ email, onClose, onDone }) {
  const ai = email.ai ?? {};
  const candidates = useAsync(() => Promise.all(email.candidateApplicationIds.map((id) => api.getApplication(id).then((r) => r.application).catch(() => null))), [email.id]);
  const others = useAsync(() => api.listApplications({ q: ai.company || undefined, limit: 50, sort: '-updatedAt' }), [email.id]);
  const [choice, setChoice] = useState(email.candidateApplicationIds[0] ? `link:${email.candidateApplicationIds[0]}` : 'create');
  const [create, setCreate] = useState({ companyName: ai.company ?? '', role: ai.role ?? '', status: ai.suggestedStatus ?? 'APPLIED' });

  const resolve = useAction(async () => {
    if (choice === 'dismiss') await api.resolve(email.id, { action: 'dismiss' });
    else if (choice === 'create') {
      await api.resolve(email.id, {
        action: 'create',
        companyName: create.companyName.trim(),
        role: create.role.trim() || null,
        status: create.status,
      });
    } else await api.resolve(email.id, { action: 'link', applicationId: choice.slice(5) });
    onDone();
  });

  const candidateIds = new Set(email.candidateApplicationIds);
  const otherApps = (others.data?.items ?? []).filter((a) => !candidateIds.has(a.id));
  const appOption = (a) => (
    <label key={a.id} className={`option ${choice === `link:${a.id}` ? 'on' : ''}`}>
      <input type="radio" name="choice" checked={choice === `link:${a.id}`} onChange={() => setChoice(`link:${a.id}`)} />
      <span>
        <strong>{a.companyName}</strong> <span className="muted">{a.role ?? 'Role not specified'}</span>
        <span className="row gap small"><StatusBadge status={a.status} /> applied {fmtDate(a.appliedDate)}{a.employmentType !== 'unknown' ? ` · ${label(a.employmentType)}` : ''}</span>
      </span>
    </label>
  );

  return (
    <Modal
      title="Review email"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={onClose} disabled={resolve.busy}>Cancel</button>
          <button
            className={`btn ${choice === 'dismiss' ? 'danger' : 'primary'}`}
            onClick={resolve.run}
            disabled={resolve.busy || (choice === 'create' && !create.companyName.trim())}
          >
            {resolve.busy ? 'Saving…' : choice === 'dismiss' ? 'Dismiss email' : choice === 'create' ? 'Create application' : 'Link to application'}
          </button>
        </>
      }
    >
      <div className="review-email">
        <div className="muted small">{fmtDateTime(email.receivedAt)} · {email.fromAddress}</div>
        <div className="strong">{email.subject}</div>
        <p>{ai.summary}</p>
        <div className="row gap wrap small">
          <span>Company: <strong>{ai.company ?? '—'}</strong></span>
          <span>Role: <strong>{ai.role ?? '—'}</strong></span>
          <span>Suggested: <StatusBadge status={ai.suggestedStatus} /></span>
        </div>
      </div>
      <Notice kind="warn">{REVIEW_TEXT[email.reviewReason] ?? 'This email needs a decision.'}</Notice>

      <div className="options">
        {candidates.loading && <Loading text="Loading matches…" />}
        {(candidates.data ?? []).filter(Boolean).length > 0 && <h3>Possible matches</h3>}
        {(candidates.data ?? []).filter(Boolean).map(appOption)}
        {otherApps.length > 0 && <h3>{ai.company ? `Other applications at ${ai.company}` : 'Other applications'}</h3>}
        {otherApps.slice(0, 8).map(appOption)}

        <h3>Or</h3>
        <label className={`option ${choice === 'create' ? 'on' : ''}`}>
          <input type="radio" name="choice" checked={choice === 'create'} onChange={() => setChoice('create')} />
          <span className="grow">
            <strong>Create a new application</strong>
            {choice === 'create' && (
              <span className="grid tight">
                <Field label="Company"><input value={create.companyName} onChange={(e) => setCreate({ ...create, companyName: e.target.value })} /></Field>
                <Field label="Role"><input value={create.role} onChange={(e) => setCreate({ ...create, role: e.target.value })} /></Field>
                <Field label="Status">
                  <select value={create.status} onChange={(e) => setCreate({ ...create, status: e.target.value })}>
                    {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                  </select>
                </Field>
              </span>
            )}
          </span>
        </label>
        <label className={`option ${choice === 'dismiss' ? 'on' : ''}`}>
          <input type="radio" name="choice" checked={choice === 'dismiss'} onChange={() => setChoice('dismiss')} />
          <span><strong>Dismiss</strong> <span className="muted">Keep the email, never apply it</span></span>
        </label>
      </div>
      <ErrorBox error={resolve.error} />
    </Modal>
  );
}