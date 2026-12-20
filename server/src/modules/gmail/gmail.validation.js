// Request and response schemas for /api/gmail.
import { z } from '../../common/openapi/registry.js';

export const selectLabelBody = z
  .strictObject({
    labelId: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid label id')
      .openapi({ example: 'Label_1234567890123456789' }),
  })
  .openapi('SelectLabelRequest');

export const disconnectQuery = z.strictObject({
  deleteEmailData: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true')
    .openapi({ description: 'Also delete stored email records and sender rules. Applications are always kept.' }),
});

// Google adds extra parameters (scope, authuser, prompt, hd...), so this one
// schema strips unknown keys instead of rejecting them. Missing code/state is
// handled by the service, which always redirects to the frontend.
export const callbackQuery = z.object({
  code: z.string().max(4096).optional(),
  state: z.string().max(4096).optional(),
  error: z.string().max(200).optional(),
});

// ---- Responses ----

export const ConnectUrlResponse = z
  .object({ url: z.string().openapi({ description: "Open this in the browser to reach Google's consent screen" }) })
  .openapi('GmailConnectUrlResponse');

export const GmailStatusResponse = z
  .object({
    connected: z.boolean(),
    googleEmail: z.string().nullable(),
    status: z.enum(['active', 'needs_reconnect']).nullable(),
    labelId: z.string().nullable(),
    labelName: z.string().nullable(),
    lastSyncedAt: z.string().openapi({ format: 'date-time' }).nullable(),
  })
  .openapi('GmailStatus');

export const LabelsResponse = z
  .object({ labels: z.array(z.object({ id: z.string(), name: z.string() })) })
  .openapi('GmailLabelsResponse');

export const DisconnectResponse = z
  .object({ revoked: z.boolean(), emailDataDeleted: z.boolean() })
  .openapi('GmailDisconnectResponse');