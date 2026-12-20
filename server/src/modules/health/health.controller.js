import { getDbStatus } from '../../config/db.js';

export function health(_req, res) {
  const db = getDbStatus();
  res.status(db === 'up' ? 200 : 503).json({
    status: db === 'up' ? 'ok' : 'degraded',
    db,
    uptimeSeconds: Math.round(process.uptime()),
  });
}
