// Maps URLs to controllers and attaches middleware. No logic.
// Swagger metadata lives in gmail.openapi.js.
import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { emptyObject } from '../../common/validation/schemas.js';
import { selectLabelBody, disconnectQuery, callbackQuery } from './gmail.validation.js';
import * as controller from './gmail.controller.js';

export function createGmailRouter() {
  const router = Router();

  // Public: Google redirects here without an Authorization header; the signed
  // state + nonce cookie identify the user instead.
  router.get('/callback', validate({ query: callbackQuery }), controller.callback);

  router.get('/connect', requireAuth, validate({ query: emptyObject }), controller.connect);
  router.get('/status', requireAuth, validate({ query: emptyObject }), controller.status);
  router.get('/labels', requireAuth, validate({ query: emptyObject }), controller.labels);
  router.put('/label', requireAuth, validate({ body: selectLabelBody, query: emptyObject }), controller.selectLabel);
  router.delete('/connection', requireAuth, validate({ query: disconnectQuery }), controller.disconnect);

  return router;
}