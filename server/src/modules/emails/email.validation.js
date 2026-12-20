// Request and response schemas for /api/emails and /api/gmail/sync.
import { z } from '../../common/openapi/registry.js';
import { EMAIL_EVENT_STATUSES } from '../../common/enums.js';

export const listEmailsQuery = z.strictObject({
  status: z.enum(EMAIL_EVENT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ---- Responses ----

const isoDateTime = z.string().openapi({ format: 'date-time' });

export const EmailSchema = z
  .object({
    id: z.string(),
    gmailMessageId: z.string(),
    threadId: z.string().nullable(),
    fromAddress: z.string().nullable(),
    fromDomain: z.string().nullable(),
    subject: z.string(),
    receivedAt: isoDateTime,
    status: z.enum(EMAIL_EVENT_STATUSES),
    applicationId: z.string().nullable(),
    error: z.string().nullable(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
  })
  .openapi('Email');

export const EmailListResponse = z
  .object({
    items: z.array(EmailSchema),
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  })
  .openapi('EmailListResponse');

export const SyncResponse = z
  .object({
    firstRun: z.boolean(),
    pagesScanned: z.number().int(),
    newMessages: z.number().int(),
    inserted: z.number().int(),
    alreadyKnown: z.number().int(),
    byStatus: z.object({
      pending_sender: z.number().int(),
      queued: z.number().int(),
      ignored: z.number().int(),
    }),
    sendersDetected: z.number().int(),
    durationMs: z.number().int(),
  })
  .openapi('SyncResponse');