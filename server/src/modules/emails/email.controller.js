import { emailService } from './email.service.js';
import { syncService } from './sync.service.js';
import { processingService } from './processing.service.js';
import { toEmailResponse } from './email.service.js';
import { applyService } from './apply.service.js';

export async function sync(req, res) {
  res.json(await syncService.syncUser(req.auth.userId));
}

export async function list(req, res) {
  res.json(await emailService.list(req.auth.userId, req.validated.query));
}

export async function process(req, res) {
  res.json(await processingService.processQueued(req.auth.userId, req.validated.body));
}

export async function reprocess(req, res) {
  const { summary, email } = await processingService.reprocess(req.auth.userId, req.validated.params.id);
  res.json({ summary, email: toEmailResponse(email) });
}

export async function apply(req, res) {
  res.json(await applyService.applyExtracted(req.auth.userId, req.validated.body));
}

export async function resolve(req, res) {
  res.json(await applyService.resolveReview(req.auth.userId, req.validated.params.id, req.validated.body));
}