// Mounted at /api/gmail/senders. No logic.
import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { emptyObject } from '../../common/validation/schemas.js';
import { listSendersQuery, addSenderBody, updateSenderBody, senderIdParams } from './sender.validation.js';
import * as controller from './sender.controller.js';

export function createSenderRouter() {
  const router = Router();
  router.use(requireAuth);
  router.get('/', validate({ query: listSendersQuery }), controller.list);
  router.post('/', validate({ body: addSenderBody, query: emptyObject }), controller.add);
  router.patch('/:id', validate({ params: senderIdParams, body: updateSenderBody, query: emptyObject }), controller.update);
  return router;
}