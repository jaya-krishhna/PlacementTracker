import mongoose from 'mongoose';
import { secureToJSON } from '../../common/utils/mongo.js';
import { EMAIL_EVENT_STATUSES } from '../../common/enums.js';

// thread | company_role | single_open | create (automatic) | manual (review panel)
export const MATCH_METHODS = Object.freeze(['thread', 'company_role', 'single_open', 'create', 'manual']);
// created | updated | filled_only (an older email that only filled empty fields)
export const APPLY_OUTCOMES = Object.freeze(['created', 'updated', 'filled_only']);

const { ObjectId } = mongoose.Schema.Types;

// Metadata, status, the AI result (Phase 5), matching (Phase 6) and the link
// to an application. The email BODY is never stored here.
const emailEventSchema = new mongoose.Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    gmailMessageId: { type: String, required: true },
    threadId: { type: String, default: null },
    fromAddress: { type: String, default: null, lowercase: true },
    fromDomain: { type: String, default: null, lowercase: true },
    subject: { type: String, default: '', maxlength: 998 },
    receivedAt: { type: Date, required: true }, // the email's own date
    status: { type: String, enum: EMAIL_EVENT_STATUSES, default: 'pending_sender' },
    retryCount: { type: Number, default: 0, min: 0 },
    // Phase 5: validated with Zod BEFORE saving (see emailExtraction.service).
    // Left undefined (absent) until the AI has run, so "never extracted" is queryable.
    aiResult: { type: mongoose.Schema.Types.Mixed, default: undefined },
    aiMeta: {
      type: new mongoose.Schema(
        { provider: String, model: String, promptVersion: String, extractedAt: Date },
        { _id: false },
      ),
      default: undefined,
    },
    confidence: { type: Number, min: 0, max: 1, default: null },
    applicationId: { type: ObjectId, default: null },
    // Phase 6: matching
    matchMethod: { type: String, enum: [...MATCH_METHODS, null], default: null },
    applyOutcome: { type: String, enum: [...APPLY_OUTCOMES, null], default: null },
    reviewReason: { type: String, default: null, maxlength: 64 },
    candidateApplicationIds: { type: [ObjectId], default: [] },
    applyClaimedAt: { type: Date, default: null }, // atomic claim while applying
    error: { type: String, default: null, maxlength: 500 },
  },
  { timestamps: true, toJSON: { transform: secureToJSON } },
);

// Message IDs are unique per user, not globally.
emailEventSchema.index({ userId: 1, gmailMessageId: 1 }, { unique: true });
emailEventSchema.index({ userId: 1, status: 1, receivedAt: 1 });
emailEventSchema.index({ userId: 1, threadId: 1 });

export const EmailEvent =
  mongoose.models.EmailEvent ?? mongoose.model('EmailEvent', emailEventSchema, 'email_events');