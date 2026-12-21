// Every shared piece of UI in one file: layout, badges, states, dialogs,
// a data-loading hook and formatters. Pages import what they need from here.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router';
import { errorMessage } from './api.js';

// ---------- auth context (provided by main.jsx) ----------
export const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export const STATUSES = ['APPLIED', 'SCREENING', 'TEST', 'INTERVIEW', 'ACCEPTED', 'REJECTED', 'WITHDRAWN'];
export const TERMINAL = ['ACCEPTED', 'REJECTED', 'WITHDRAWN'];

// ---------- formatting ----------
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
});
export const fmtDate = (iso) => (iso ? dateFmt.format(new Date(iso)) : '—');
export const fmtDateTime = (iso) => (iso ? dateTimeFmt.format(new Date(iso)) : '—');
export const fmtDeadline = (iso, hasTime) => (iso ? (hasTime ? fmtDateTime(iso) : fmtDate(iso)) : '—');
export const label = (s) => String(s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** "in 3 days", "today", "2 days ago" */
export function relativeDay(iso) {
  if (!iso) return '';
  const day = (d) => Math.floor(new Date(d).setHours(0, 0, 0, 0) / 86_400_000);
  const diff = day(iso) - day(new Date());
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}

// ---------- data hook ----------
/** Runs `fn` on mount and when deps change. Returns { data, error, loading, reload }. */
export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ data: await fnRef.current(), error: null, loading: false });
    } catch (error) {
      setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void reload(), deps);
  return { ...state, reload };
}

/** Wraps an async action: { run, busy, error }. `busy` disables buttons so double clicks do nothing. */
export function useAction(fn) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (...args) => {
    if (busy) return undefined;
    setBusy(true);
    setError(null);
    try {
      return await fn(...args);
    } catch (err) {
      setError(err);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, setError };
}

// ---------- layout ----------
export function Layout({ user, onLogout, children }) {
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">✓</span> Placement Tracker
        </div>
        <nav>
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/applications">Applications</NavLink>
          <NavLink to="/settings/gmail">Gmail</NavLink>
        </nav>
        <div className="who">
          <span className="muted small">{user?.email}</span>
          <button className="btn ghost sm" onClick={onLogout}>Log out</button>
        </div>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="row gap">{actions}</div>}
    </div>
  );
}

// ---------- badges ----------
export function StatusBadge({ status }) {
  if (!status) return <span className="muted">—</span>;
  return <span className={`badge s-${String(status).toLowerCase()}`}>{label(status)}</span>;
}

// ---------- states ----------
export function Loading({ text = 'Loading…' }) {
  return <div className="state"><span className="spinner" /> {text}</div>;
}

export function Empty({ title, children }) {
  return (
    <div className="state empty">
      <strong>{title}</strong>
      {children && <div className="muted small">{children}</div>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="alert error">
      <span>{errorMessage(error)}</span>
      {onRetry && <button className="btn ghost sm" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Notice({ kind = 'info', children, onClose }) {
  return (
    <div className={`alert ${kind}`}>
      <span>{children}</span>
      {onClose && <button className="x" onClick={onClose} aria-label="Close">×</button>}
    </div>
  );
}

// ---------- dialogs ----------
export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Themed confirm dialog (no browser alert). */
export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger, busy, onConfirm, onCancel, children }) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="btn ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <p>{message}</p>
      {children}
    </Modal>
  );
}

/** Labelled form field with its API error underneath. */
export function Field({ label: text, error, hint, children, full }) {
  return (
    <label className={`field ${full ? 'full' : ''}`}>
      <span className="field-label">{text}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}

export function Pager({ page, totalPages, onPage }) {
  if (!totalPages || totalPages <= 1) return null;
  return (
    <div className="pager">
      <button className="btn ghost sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Prev</button>
      <span className="muted small">Page {page} of {totalPages}</span>
      <button className="btn ghost sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next →</button>
    </div>
  );
}