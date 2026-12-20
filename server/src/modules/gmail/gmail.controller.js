// Reads the validated request, calls ONE service method, shapes the response.
import { env } from '../../config/env.js';
import { gmailService } from './gmail.service.js';
import { setNonceCookie, readNonceCookie, clearNonceCookie } from './gmail.cookies.js';

export async function connect(req, res) {
  const { url, nonce } = gmailService.startConnect(req.auth.userId);
  setNonceCookie(res, nonce);
  res.set('Cache-Control', 'no-store');
  res.json({ url });
}

/** Google redirects the browser here. Always ends with a redirect to the frontend. */
export async function callback(req, res) {
  const result = await gmailService.completeConnect({
    ...req.validated.query,
    nonce: readNonceCookie(req),
  });
  clearNonceCookie(res);
  const target = new URL('/settings/gmail', env.APP_BASE_URL);
  target.searchParams.set('gmail', result.ok ? 'connected' : 'error');
  if (!result.ok) target.searchParams.set('reason', result.reason);
  res.redirect(302, target.toString());
}

export async function status(req, res) {
  res.json(await gmailService.getStatus(req.auth.userId));
}

export async function labels(req, res) {
  res.json({ labels: await gmailService.listLabels(req.auth.userId) });
}

export async function selectLabel(req, res) {
  res.json(await gmailService.selectLabel(req.auth.userId, req.validated.body.labelId));
}

export async function disconnect(req, res) {
  res.json(await gmailService.disconnect(req.auth.userId, req.validated.query));
}