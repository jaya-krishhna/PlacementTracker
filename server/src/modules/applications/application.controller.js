// Reads the validated request, calls ONE service method, shapes the response.
import { applicationService } from './application.service.js';

export async function create(req, res) {
  const application = await applicationService.create(req.auth.userId, req.validated.body);
  res.status(201).json({ application });
}

export async function list(req, res) {
  res.json(await applicationService.list(req.auth.userId, req.validated.query));
}

export async function get(req, res) {
  const application = await applicationService.get(req.auth.userId, req.validated.params.id);
  res.json({ application });
}

export async function update(req, res) {
  const application = await applicationService.update(
    req.auth.userId,
    req.validated.params.id,
    req.validated.body,
  );
  res.json({ application });
}

export async function remove(req, res) {
  await applicationService.remove(req.auth.userId, req.validated.params.id);
  res.status(204).end();
}