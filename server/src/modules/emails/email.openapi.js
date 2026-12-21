// Request and response schemas for /api/emails and /api/gmail/sync.
import { z } from '../../common/openapi/registry.js';
import { EMAIL_EVENT_STATUSES } from '../../common/enums.js';
import { objectId } from '../../common/validation/schemas.js';
import { extractionSchema } from '../../ai/emailExtraction.service.js';

export const listEmailsQuery = z.strictObject({
  status: z.enum(EMAIL_EVENT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const processBody = z
  .strictObject({
    limit: z.number().int().min(1).max(100).optional().openapi({ description: 'Max emails this run (default 20)', example: 20 }),
  })
  .openapi('ProcessRequest');

export const emailIdParams = z.strictObject({ id: objectId });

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
    ai: extractionSchema.nullable().openapi({ description: 'The validated AI extraction, or null before processing' }),
    aiMeta: z
      .object({ provider: z.string(), model: z.string(), promptVersion: z.string(), extractedAt: isoDateTime.nullable() })
      .nullable(),
    confidence: z.number().nullable(),
    retryCount: z.number().int(),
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

export const ProcessResponse = z
  .object({
    processed: z.number().int(),
    extracted: z.number().int(),
    ignored: z.number().int().openapi({ description: 'The AI judged these not job related' }),
    failed: z.number().int(),
    stoppedReason: z
      .enum(['ai_rate_limited', 'ai_config_error', 'gmail_rate_limited', 'gmail_unavailable'])
      .nullable()
      .openapi({
        description:
          'Why the run stopped early; the rest stay queued for the next run. ' +
          'ai_config_error = API key rejected or model not found: fix .env and restart.',
      }),
    remainingQueued: z.number().int(),
    durationMs: z.number().int(),
  })
  .openapi('ProcessResponse');

export const ReprocessResponse = z
  .object({ summary: ProcessResponse, email: EmailSchema })
  .openapi('ReprocessResponse');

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