import { z, registry, bearerAuth, errorResponses } from '../../common/openapi/registry.js';
import { APPLICATION_STATUSES } from '../../common/enums.js';

const UpcomingDeadline = z
  .object({
    id: z.string(),
    companyName: z.string(),
    role: z.string().nullable(),
    status: z.enum(APPLICATION_STATUSES),
    stageDetail: z.string().nullable(),
    nextAt: z.string().openapi({ format: 'date-time' }),
    nextAtHasTime: z.boolean(),
    nextType: z.string().nullable(),
    actionRequired: z.boolean(),
  })
  .openapi('UpcomingDeadline');

export const DashboardSummary = z
  .object({
    total: z.number().int(),
    byStatus: z
      .object(Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, z.number().int()])))
      .openapi({ description: 'Count per status; every status is always present' }),
    actionRequired: z.number().int().openapi({ description: 'Non-terminal applications with actionRequired=true' }),
    upcomingWindowDays: z.number().int().openapi({ example: 14 }),
    upcomingDeadlines: z.array(UpcomingDeadline).openapi({
      description: 'Non-terminal applications with nextAt from the start of today to 14 days from now, soonest first',
    }),
  })
  .openapi('DashboardSummary');

registry.registerPath({
  method: 'get',
  path: '/api/dashboard/summary',
  tags: ['Dashboard'],
  security: [{ [bearerAuth.name]: [] }],
  summary: 'Counts per status, action-required count and upcoming deadlines',
  responses: {
    200: { description: 'Summary', content: { 'application/json': { schema: DashboardSummary } } },
    ...errorResponses(401, 429),
  },
});