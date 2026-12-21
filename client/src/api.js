// The only file that talks to the API.
// - Access token lives in memory only (never localStorage).
// - Every request sends credentials so the HttpOnly refresh cookie travels.
// - On a 401, ONE shared refresh runs; concurrent requests wait for it, then
//   retry once. If the refresh fails, the app is told to log out.
const BASE = (import.meta.env.VITE_API_URL ?? 'http://localhost:8080').replace(/\/$/, '');

let accessToken = null;
let refreshing = null;
let onAuthLost = () => {};

export class ApiError extends Error {
  constructor(status, error = {}, retryAfter = null) {
    super(error.message || `Request failed (${status})`);
    this.status = status;
    this.code = error.code || 'ERROR';
    this.details = error.details || [];
    this.retryAfter = retryAfter;
  }
  /** Field errors keyed by field name, from details like { path: 'body.email' }. */
  get fields() {
    const out = {};
    for (const d of this.details) {
      const key = String(d.path || '').replace(/^(body|query|params)\.?/, '') || '_';
      out[key] ??= d.message;
    }
    return out;
  }
}

/** Human-friendly message for any error. */
export function errorMessage(err) {
  if (!err) return '';
  if (err.status === 429) {
    return err.retryAfter ? `Too many requests. Try again in ${err.retryAfter}s.` : err.message;
  }
  if (err instanceof ApiError) return err.message;
  return 'Cannot reach the server. Is the API running?';
}

export function onSessionLost(fn) {
  onAuthLost = fn;
}

function buildUrl(path, query) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  return url;
}

async function send(path, { method = 'GET', body, query } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return fetch(buildUrl(path, query), {
    method,
    headers,
    credentials: 'include',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function parse(res) {
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error, res.headers.get('Retry-After'));
  return data;
}

/** Uses the refresh cookie to get a new access token. Returns the user or null. */
export function refreshSession() {
  refreshing ??= (async () => {
    try {
      const res = await send('/api/auth/refresh', { method: 'POST' });
      if (!res.ok) {
        accessToken = null;
        return null;
      }
      const data = await res.json();
      accessToken = data.accessToken;
      return data.user;
    } catch {
      return null;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

async function request(path, options = {}, canRetry = true) {
  const res = await send(path, options);
  if (res.status === 401 && canRetry && !path.startsWith('/api/auth/')) {
    const user = await refreshSession();
    if (user) return request(path, options, false);
    onAuthLost();
  }
  return parse(res);
}

const post = (path, body = {}) => request(path, { method: 'POST', body });
const patch = (path, body) => request(path, { method: 'PATCH', body });

export const api = {
  // auth
  register: (email, password) => post('/api/auth/register', { email, password }),
  async login(email, password) {
    const data = await post('/api/auth/login', { email, password });
    accessToken = data.accessToken;
    return data.user;
  },
  async logout() {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } finally {
      accessToken = null;
    }
  },

  // dashboard + applications
  dashboard: () => request('/api/dashboard/summary'),
  listApplications: (query) => request('/api/applications', { query }),
  getApplication: (id) => request(`/api/applications/${id}`),
  createApplication: (body) => post('/api/applications', body),
  updateApplication: (id, body) => patch(`/api/applications/${id}`, body),
  deleteApplication: (id) => request(`/api/applications/${id}`, { method: 'DELETE' }),

  // gmail
  gmailStatus: () => request('/api/gmail/status'),
  gmailConnectUrl: () => request('/api/gmail/connect'),
  gmailLabels: () => request('/api/gmail/labels'),
  selectLabel: (labelId) => request('/api/gmail/label', { method: 'PUT', body: { labelId } }),
  disconnect: (deleteEmailData) =>
    request('/api/gmail/connection', { method: 'DELETE', query: { deleteEmailData: String(deleteEmailData) } }),

  // senders
  senders: (query) => request('/api/gmail/senders', { query }),
  addSender: (body) => post('/api/gmail/senders', body),
  setSenderStatus: (id, status) => patch(`/api/gmail/senders/${id}`, { status }),

  // pipeline + emails
  sync: () => post('/api/gmail/sync'),
  process: () => post('/api/emails/process'),
  apply: () => post('/api/emails/apply'),
  emails: (query) => request('/api/emails', { query }),
  reprocess: (id) => post(`/api/emails/${id}/reprocess`),
  resolve: (id, body) => patch(`/api/emails/${id}/resolve`, body),
};