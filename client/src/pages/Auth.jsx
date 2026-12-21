import { useState } from 'react';
import { api, errorMessage } from '../api.js';
import { Field, useAction, useAuth } from '../ui.jsx';

export default function Auth() {
  const { setUser } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', password: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = useAction(async () => {
    if (mode === 'register') await api.register(form.email, form.password);
    setUser(await api.login(form.email, form.password));
  });

  const err = submit.error;
  const fields = err?.fields ?? {};
  const switchMode = (m) => {
    setMode(m);
    submit.setError(null);
  };

  return (
    <div className="center-screen">
      <div className="auth-card">
        <div className="brand big"><span className="logo">✓</span> Placement Tracker</div>
        <p className="muted center">Your applications, kept up to date from your inbox.</p>

        <div className="tabs full">
          <button className={mode === 'login' ? 'on' : ''} onClick={() => switchMode('login')}>Log in</button>
          <button className={mode === 'register' ? 'on' : ''} onClick={() => switchMode('register')}>Create account</button>
        </div>

        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            submit.run();
          }}
        >
          <Field label="Email" error={fields.email}>
            <input type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
          </Field>
          <Field label="Password" error={fields.password} hint={mode === 'register' ? 'At least 8 characters' : null}>
            <input
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              value={form.password}
              onChange={set('password')}
            />
          </Field>

          {err && !fields.email && !fields.password && (
            <div className={`alert ${err.status === 429 ? 'warn' : 'error'}`}>{errorMessage(err)}</div>
          )}

          <button className="btn primary block" disabled={submit.busy}>
            {submit.busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}