// Request and response schemas for /api/emails and /api/gmail/sync.
import { z } from '../../common/openapi/registry.js';
import { EMAIL_EVENT_STATUSES } from '../../common/enums.js';
import { objectId } from '../../common/validation/schemas.js';
import { extractionSchema } from '../../ai/emailExtraction.service.js';
import { APPLICATION_STATUSES } from '../../common/enums.js';
import { ApplicationSchema } from '../applications/application.validation.js';
import { MATCH_METHODS, APPLY_OUTCOMES } from './emailEvent.model.js';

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

export const applyBody = z
  .strictObject({
    limit: z.number().int().min(1).max(200).optional().openapi({ description: 'Max emails this run (default 50)', example: 50 }),
  })
  .openapi('ApplyRequest');

export const resolveBody = z
  .discriminatedUnion('action', [
    z.strictObject({
      action: z.literal('link'),
      applicationId: objectId.openapi({ description: 'Apply this email to that application' }),
    }),
    z.strictObject({
      action: z.literal('create'),
      companyName: z.string().trim().min(1).max(160).optional().openapi({ description: 'Required if the AI found no company' }),
      role: z.string().trim().max(160).nullable().optional(),
      status: z.enum(APPLICATION_STATUSES).optional().openapi({ description: 'Required if the AI found no status' }),
    }),
    z.strictObject({ action: z.literal('dismiss') }),
  ])
  .openapi('ResolveRequest', {
    description: 'link: apply to an existing application. create: new application from this email. dismiss: keep, never apply.',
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
    matchMethod: z.enum(MATCH_METHODS).nullable(),
    applyOutcome: z.enum(APPLY_OUTCOMES).nullable(),
    reviewReason: z.string().nullable().openapi({
      description:
        'Why it needs review: missing_status_or_company, multiple_role_matches, multiple_open_applications, ' +
        'only_closed_applications, employment_type_conflict, terminal_application (or dismissed)',
    }),
    candidateApplicationIds: z.array(z.string()),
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

export const ApplyResponse = z
  .object({
    applied: z.number().int(),
    created: z.number().int(),
    updated: z.number().int(),
    filledOnly: z.number().int().openapi({ description: 'Older emails that only filled empty fields' }),
    needsReview: z.number().int(),
    remainingExtracted: z.number().int(),
    durationMs: z.number().int(),
  })
  .openapi('ApplyResponse');

export const ResolveResponse = z
  .object({ email: EmailSchema, application: ApplicationSchema.nullable() })
  .openapi('ResolveResponse');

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