import { senderService } from './sender.service.js';

export async function list(req, res) {
  res.json(await senderService.list(req.auth.userId, req.validated.query));
}

export async function add(req, res) {
  res.status(201).json(await senderService.addManual(req.auth.userId, req.validated.body));
}

export async function update(req, res) {
  res.json(await senderService.setStatus(req.auth.userId, req.validated.params.id, req.validated.body.status));
}