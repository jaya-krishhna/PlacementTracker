// Request and response schemas for /api/gmail/senders.
import { z } from '../../common/openapi/registry.js';
import { objectId } from '../../common/validation/schemas.js';
import { SENDER_RULE_KINDS, SENDER_RULE_STATUSES, SENDER_RULE_SOURCES } from '../../common/enums.js';
import { normaliseAddress } from './processors/parseFrom.js';

const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export const senderIdParams = z.strictObject({ id: objectId });

export const listSendersQuery = z.strictObject({
  status: z.enum(SENDER_RULE_STATUSES).optional(),
  kind: z.enum(SENDER_RULE_KINDS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const updateSenderBody = z
  .strictObject({ status: z.enum(SENDER_RULE_STATUSES) })
  .openapi('UpdateSenderRequest');

export const addSenderBody = z
  .strictObject({
    kind: z.enum(SENDER_RULE_KINDS),
    value: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .openapi({ example: 'stripe.com', description: 'An email address, or a domain (covers its subdomains)' }),
    status: z.enum(['approved', 'excluded']).default('approved'),
  })
  .transform((v) => (v.kind === 'domain' ? { ...v, value: v.value.replace(/^@/, '').replace(/^\*\./, '') } : v))
  .superRefine((v, ctx) => {
    const ok = v.kind === 'address' ? Boolean(normaliseAddress(v.value)) : HOSTNAME.test(v.value);
    if (!ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: v.kind === 'address' ? 'Must be a valid email address' : 'Must be a valid domain, e.g. stripe.com',
      });
    }
  })
  .openapi('AddSenderRequest');

// ---- Responses ----

const SenderSchema = z
  .object({
    id: z.string(),
    kind: z.enum(SENDER_RULE_KINDS),
    value: z.string(),
    status: z.enum(SENDER_RULE_STATUSES),
    source: z.enum(SENDER_RULE_SOURCES),
    messageCount: z.number().int(),
    createdAt: z.string().openapi({ format: 'date-time' }).nullable(),
    updatedAt: z.string().openapi({ format: 'date-time' }).nullable(),
  })
  .openapi('Sender');

export const SenderListResponse = z
  .object({
    items: z.array(SenderSchema),
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  })
  .openapi('SenderListResponse');

export const SenderChangeResponse = z
  .object({
    sender: SenderSchema,
    emailsMoved: z
      .object({ queued: z.number().int(), ignored: z.number().int(), pending_sender: z.number().int() })
      .openapi({ description: 'How many emails changed to each status because of this change' }),
  })
  .openapi('SenderChangeResponse');