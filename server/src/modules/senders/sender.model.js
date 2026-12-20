import mongoose from 'mongoose';
import { secureToJSON } from '../../common/utils/mongo.js';
import { SENDER_RULE_KINDS, SENDER_RULE_STATUSES, SENDER_RULE_SOURCES } from '../../common/enums.js';

const senderRuleSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: SENDER_RULE_KINDS, required: true },
    value: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    status: { type: String, enum: SENDER_RULE_STATUSES, default: 'pending' },
    source: { type: String, enum: SENDER_RULE_SOURCES, default: 'detected' },
    messageCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, toJSON: { transform: secureToJSON } },
);

senderRuleSchema.index({ userId: 1, kind: 1, value: 1 }, { unique: true });
senderRuleSchema.index({ userId: 1, status: 1 });

export const SenderRule =
  mongoose.models.SenderRule ?? mongoose.model('SenderRule', senderRuleSchema, 'sender_rules');