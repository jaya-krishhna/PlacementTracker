// Test-only environment. Runs before any test file imports src/config/env.js.
// MONGODB_URI here is a placeholder; integration tests connect to their own DB.
process.env.NODE_ENV = 'test';
process.env.PORT = '8080';
process.env.APP_BASE_URL = 'http://localhost:3000';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/placement_tracker_test_placeholder';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789-abcdefghijklmnop';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-9876543210-qrstuvwxyzabcd';
process.env.LOG_LEVEL = 'silent';
process.env.DEFAULT_TIMEZONE = 'Asia/Kolkata';
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.GOOGLE_REDIRECT_URI = 'http://localhost:8080/api/gmail/callback';
// 32 zero-ish bytes for tests only (base64).
process.env.SCHEDULER_ENABLED = 'false';
process.env.AI_PROVIDER = 'fake';
process.env.AI_PRIMARY_MODEL = '';
process.env.AI_PRIMARY_API_KEY = '';
process.env.AI_FALLBACK_MODEL = '';
process.env.AI_FALLBACK_API_KEY = '';
process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');