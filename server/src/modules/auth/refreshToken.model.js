import mongoose from 'mongoose';
import { secureToJSON } from '../../common/utils/mongo.js';

const refreshTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    familyId: { type: String, required: true }, // one per login
    tokenHash: { type: String, required: true, unique: true }, // SHA-256 of the token
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    replacedByHash: { type: String, default: null },
  },
  { timestamps: true, toJSON: { transform: secureToJSON } },
);

// TTL: MongoDB deletes the document once expiresAt has passed.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshTokenSchema.index({ userId: 1, familyId: 1 });

export const RefreshToken =
  mongoose.models.RefreshToken ??
  mongoose.model('RefreshToken', refreshTokenSchema, 'refresh_tokens');
