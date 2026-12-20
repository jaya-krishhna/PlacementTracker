// Shared MongoDB setup for integration tests.
// Default: in-memory MongoDB. Set MONGO_TEST_URI to use a dedicated TEST database
// instead (it is DROPPED at the end, so never point it at real data).
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../../src/config/db.js';

let memoryServer;

export async function startTestDb() {
  let uri = process.env.MONGO_TEST_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri('placement_tracker_test');
  }
  await connectDb(uri);
}

export async function stopTestDb() {
  await mongoose.connection.dropDatabase().catch(() => {});
  await disconnectDb();
  await memoryServer?.stop();
  memoryServer = undefined;
}

export async function clearCollections() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({})));
}