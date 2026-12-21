// MongoDB connection lifecycle. Models register themselves on import; this
// file only connects, builds indexes and reports status.
import mongoose from 'mongoose';
import { logger } from '../common/logger.js';

// Reject unknown filter fields and wrap any `$`-prefixed values in filters
// with $eq, as a second line of defence against operator injection.
mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', true);

/** `auth` ({ username, password }) is optional; when given it is sent as-is, no URL-encoding needed. */
export async function connectDb(uri, { auth } = {}) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, ...(auth ? { auth } : {}) });
  // Make sure unique / TTL indexes exist before we serve traffic.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  logger.info({ db: mongoose.connection.name }, 'MongoDB connected');
}

export async function disconnectDb() {
  await mongoose.disconnect();
}

export function getDbStatus() {
  // 0 = disconnected, 1 = connected, 2 = connecting, 3 = disconnecting
  return mongoose.connection.readyState === 1 ? 'up' : 'down';
}