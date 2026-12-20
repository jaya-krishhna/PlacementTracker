import mongoose from 'mongoose';
import { secureToJSON } from '../../common/utils/mongo.js';

export const CONNECTED_ACCOUNT_STATUSES = Object.freeze(['active', 'needs_reconnect']);

const connectedAccountSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: ['google'], default: 'google' },
    googleEmail: { type: String, required: true, lowercase: true, trim: true },
    encryptedRefreshToken: { type: String, required: true, select: false }, // AES-256-GCM
    labelId: { type: String, default: null }, // the Gmail label ID, not its name
    labelName: { type: String, default: null }, // display only
    status: { type: String, enum: CONNECTED_ACCOUNT_STATUSES, default: 'active' },
    lastSyncedAt: { type: Date, default: null },
  },
  { timestamps: true, toJSON: { transform: secureToJSON } },
);

// One Gmail account per user.
connectedAccountSchema.index({ userId: 1 }, { unique: true });

export const ConnectedAccount =
  mongoose.models.ConnectedAccount ??
  mongoose.model('ConnectedAccount', connectedAccountSchema, 'connected_accounts');