import mongoose from 'mongoose';
import { secureToJSON } from '../../common/utils/mongo.js';
import { EMAIL_EVENT_STATUSES } from '../../common/enums.js';

const { ObjectId } = mongoose.Schema.Types;

// Phase 4 fields only: metadata, status and the link to an application.
// Phase 5 adds the AI fields, Phase 6 the matching fields.
// The email BODY is never stored here.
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
    applicationId: { type: ObjectId, default: null },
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