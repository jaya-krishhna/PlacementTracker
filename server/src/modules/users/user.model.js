import mongoose from 'mongoose';
import { secureToJSON } from '../../common/utils/mongo.js';

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      unique: true,
    },
    passwordHash: { type: String, required: true, select: false }, // Argon2id
    tokenVersion: { type: Number, default: 0 }, // bumped by logout-all
  },
  { timestamps: true, toJSON: { transform: secureToJSON }, toObject: { transform: secureToJSON } },
);

export const User = mongoose.models.User ?? mongoose.model('User', userSchema, 'users');
