import { emailService } from './email.service.js';
import { syncService } from './sync.service.js';

export async function sync(req, res) {
  res.json(await syncService.syncUser(req.auth.userId));
}

export async function list(req, res) {
  res.json(await emailService.list(req.auth.userId, req.validated.query));
}