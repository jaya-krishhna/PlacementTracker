import mongoose from 'mongoose';
import { secureToJSON } from '../../common/utils/mongo.js';
import {
  APPLICATION_STATUSES,
  EMPLOYMENT_TYPES,
  APPLICATION_MODES,
  APPLICATION_SOURCES,
} from '../../common/enums.js';

const { ObjectId } = mongoose.Schema.Types;

const applicationSchema = new mongoose.Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true, index: true },

    companyName: { type: String, required: true, trim: true, maxlength: 160 },
    companyKey: { type: String, required: true }, // recomputed on every create/edit
    role: { type: String, trim: true, maxlength: 160, default: null },
    roleKey: { type: String, default: null },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'unknown' },
    location: { type: String, trim: true, maxlength: 160, default: null },
    packageLpa: { type: Number, min: 0, default: null }, // manual only
    appliedDate: { type: Date, required: true },
    mode: { type: String, enum: APPLICATION_MODES, default: 'Unknown' },

    status: { type: String, enum: APPLICATION_STATUSES, required: true },
    stageDetail: { type: String, trim: true, maxlength: 200, default: null },

    nextAt: { type: Date, default: null }, // the single deadline field (UTC)
    nextAtHasTime: { type: Boolean, default: false },
    nextType: { type: String, trim: true, maxlength: 64, default: null },
    actionRequired: { type: Boolean, default: false },
    actionNote: { type: String, trim: true, maxlength: 500, default: null },

    jobLink: { type: String, trim: true, maxlength: 2048, default: null }, // manual only
    notes: { type: String, maxlength: 5000, default: null }, // manual only; AI never overwrites
    rejectionRound: { type: String, trim: true, maxlength: 64, default: null },
    rejectionReason: { type: String, trim: true, maxlength: 500, default: null },

    source: { type: String, enum: APPLICATION_SOURCES, default: 'manual' },
    lastEmailAt: { type: Date, default: null },
    lastEmailSummary: { type: String, maxlength: 300, default: null },
    lastEmailEventId: { type: ObjectId, default: null },
    createdFromEmailEventId: { type: ObjectId, default: null },
  },
  { timestamps: true, toJSON: { transform: secureToJSON } },
);

applicationSchema.index({ userId: 1, companyKey: 1, roleKey: 1 });
applicationSchema.index({ userId: 1, status: 1 });
applicationSchema.index({ userId: 1, nextAt: 1 });
applicationSchema.index({ userId: 1, updatedAt: -1 });
// One application per source email, so retries can never create duplicates.
// Manual applications (null) are excluded by the partial filter.
applicationSchema.index(
  { userId: 1, createdFromEmailEventId: 1 },
  { unique: true, partialFilterExpression: { createdFromEmailEventId: { $type: 'objectId' } } },
);

export const Application =
  mongoose.models.Application ??
  mongoose.model('Application', applicationSchema, 'applications');