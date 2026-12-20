import { z, registry } from '../../common/openapi/registry.js';

const HealthResponse = z
  .object({
    status: z.enum(['ok', 'degraded']),
    db: z.enum(['up', 'down']),
    uptimeSeconds: z.number().int(),
  })
  .openapi('HealthResponse');

registry.registerPath({
  method: 'get',
  path: '/health',
  tags: ['Health'],
  summary: 'Liveness and database status',
  responses: {
    200: { description: 'Healthy', content: { 'application/json': { schema: HealthResponse } } },
    503: { description: 'Database down', content: { 'application/json': { schema: HealthResponse } } },
  },
});
