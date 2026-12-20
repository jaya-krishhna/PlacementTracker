// Maps URLs to controllers and attaches middleware. No logic.
// Swagger metadata lives in application.openapi.js.
import { Router } from 'express';
import { requireAuth } from '../../common/middleware/auth.js';
import { validate } from '../../common/middleware/validate.js';
import { emptyObject } from '../../common/validation/schemas.js';
import {
  createApplicationBody,
  updateApplicationBody,
  applicationIdParams,
  listApplicationsQuery,
} from './application.validation.js';
import * as controller from './application.controller.js';

export function createApplicationRouter() {
  const router = Router();
  router.use(requireAuth);

  router.post('/', validate({ body: createApplicationBody, query: emptyObject }), controller.create);
  router.get('/', validate({ query: listApplicationsQuery }), controller.list);
  router.get('/:id', validate({ params: applicationIdParams, query: emptyObject }), controller.get);
  router.patch(
    '/:id',
    validate({ params: applicationIdParams, body: updateApplicationBody, query: emptyObject }),
    controller.update,
  );
  router.delete('/:id', validate({ params: applicationIdParams, query: emptyObject }), controller.remove);

  return router;
}