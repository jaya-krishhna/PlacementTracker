// Entry point: auth state, session restore on load, routes.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router';
import { api, onSessionLost, refreshSession } from './api.js';
import { AuthContext, Layout, Loading } from './ui.jsx';
import Auth from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Applications from './pages/Applications.jsx';
import Gmail from './pages/Gmail.jsx';
import './styles.css';

function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    // A page reload loses the in-memory token: try the refresh cookie first.
    refreshSession().then((u) => {
      setUser(u);
      setReady(true);
    });
    onSessionLost(() => {
      setUser(null);
      navigate('/login', { replace: true });
    });
  }, [navigate]);

  const logout = async () => {
    await api.logout().catch(() => {});
    setUser(null);
    navigate('/login', { replace: true });
  };

  if (!ready) return <div className="center-screen"><Loading text="Starting…" /></div>;

  const protect = (page) =>
    user ? <Layout user={user} onLogout={logout}>{page}</Layout> : <Navigate to="/login" replace />;

  return (
    <AuthContext.Provider value={{ user, setUser }}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Auth />} />
        <Route path="/" element={protect(<Dashboard />)} />
        <Route path="/applications" element={protect(<Applications />)} />
        <Route path="/settings/gmail" element={protect(<Gmail />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthContext.Provider>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);