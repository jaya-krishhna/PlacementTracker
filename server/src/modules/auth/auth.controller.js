// Reads the validated request, calls ONE service method, shapes the response.
import { authService } from './auth.service.js';
import { readRefreshCookie, setRefreshCookie, clearRefreshCookie } from './auth.cookies.js';

function sendSession(res, session, status = 200) {
  setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
  res.set('Cache-Control', 'no-store');
  res.status(status).json({
    accessToken: session.accessToken,
    tokenType: 'Bearer',
    expiresIn: session.expiresIn,
    user: session.user,
  });
}

export async function register(req, res) {
  const user = await authService.register(req.validated.body);
  res.status(201).json({ user });
}

export async function login(req, res) {
  const session = await authService.login(req.validated.body);
  sendSession(res, session);
}

export async function refresh(req, res) {
  try {
    const session = await authService.refresh(readRefreshCookie(req));
    sendSession(res, session);
  } catch (err) {
    clearRefreshCookie(res); // a failed refresh always drops the cookie
    throw err;
  }
}

export async function logout(req, res) {
  await authService.logout(readRefreshCookie(req));
  clearRefreshCookie(res);
  res.status(204).end();
}

export async function logoutAll(req, res) {
  await authService.logoutAll(req.auth.userId);
  clearRefreshCookie(res);
  res.status(204).end();
}

export async function me(req, res) {
  const user = await authService.getMe(req.auth.userId);
  res.json({ user });
}
